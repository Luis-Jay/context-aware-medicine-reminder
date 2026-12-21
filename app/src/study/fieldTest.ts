/**
 * On-device field test for Table 15 (resource use and real-world performance).
 * Measures what only the running app can see, on a physical phone:
 *   1. Sensor sampling: requested vs. achieved accelerometer rate and jitter.
 *   2. Activity detection accuracy: % of 2 s windows classified correctly while
 *      the tester holds the phone still, then walks with it.
 *   3. GPS: horizontal accuracy and time to fix, and whether the home/away
 *      decision is correct at a place the tester names.
 *   4. End-to-end processing time: from a full 2 s accelerometer window to the
 *      reminder notification being handed to Android, timed per stage.
 * Uses the same settings as the live app (StudyContext: accelerometer every
 * 20 ms, GPS Balanced) and the same modules the engine calls.
 * CPU, battery and memory are measured from outside by scripts/measure-device.sh.
 * Every result is also printed to logcat as `FIELD_TEST_RESULT {json}`.
 */
import { Platform } from "react-native";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import { Accelerometer } from "expo-sensors";
import { AccelSample, windowFeatures } from "../ml/features";
import { classifyActivity } from "../ml/models";
import { detectContext } from "../notifications/contextDetectionModule";
import { evaluateContext } from "../notifications/contextEvaluationModule";
import { getHomeCoordinate, haversineMeters, isAtHome, HOME_RADIUS_METERS } from "../services/home";

export const ACCEL_INTERVAL_MS = 20; // same as StudyContext
const WINDOW_MS = 2000;
const STEP_MS = 500; // the app classifies a window every 500 ms
const ANDROID_CHANNEL = "medication-reminders";

const now = () => (globalThis.performance?.now ? globalThis.performance.now() : Date.now());
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface Stats { n: number; mean: number; sd: number; median: number; min: number; max: number }

export function stats(values: number[]): Stats {
  const n = values.length;
  if (!n) return { n: 0, mean: NaN, sd: NaN, median: NaN, min: NaN, max: NaN };
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((a, c) => a + c, 0) / n;
  const sd = n > 1 ? Math.sqrt(values.reduce((a, c) => a + (c - mean) ** 2, 0) / (n - 1)) : 0;
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  return { n, mean, sd, median, min: sorted[0], max: sorted[n - 1] };
}

function device() {
  const c = (Platform.constants ?? {}) as Record<string, unknown>;
  return { manufacturer: String(c.Manufacturer ?? ""), model: String(c.Model ?? ""), androidRelease: String(c.Release ?? ""), sdk: Number(Platform.Version) || 0 };
}

function report<T extends object>(test: string, result: T): T & { test: string; at: number; device: ReturnType<typeof device> } {
  const full = { test, at: Date.now(), device: device(), ...result };
  console.log(`FIELD_TEST_RESULT ${JSON.stringify(full)}`);
  return full;
}

/** Streams accelerometer samples (with arrival times) until stopped. */
function recordAccel(onSample?: (s: AccelSample, t: number) => void) {
  const samples: { s: AccelSample; t: number }[] = [];
  Accelerometer.setUpdateInterval(ACCEL_INTERVAL_MS);
  const sub = Accelerometer.addListener(({ x, y, z }) => {
    const t = now();
    samples.push({ s: { x, y, z }, t });
    onSample?.({ x, y, z }, t);
  });
  return { samples, stop: () => sub.remove() };
}

// 1. Sensor sampling -----------------------------------------------------------

export async function testSampling(durationMs = 60_000, onProgress?: (f: number) => void) {
  const rec = recordAccel();
  const t0 = now();
  while (now() - t0 < durationMs) {
    await wait(500);
    onProgress?.(Math.min(1, (now() - t0) / durationMs));
  }
  rec.stop();
  const t = rec.samples.map((x) => x.t);
  const intervals = t.slice(1).map((v, i) => v - t[i]);
  const elapsedS = (t[t.length - 1] - t[0]) / 1000;
  const achievedHz = (t.length - 1) / elapsedS;
  const requestedHz = 1000 / ACCEL_INTERVAL_MS;
  return report("sampling", {
    requestedHz,
    achievedHz,
    samples: t.length,
    intervalMs: stats(intervals),
    // Gaps longer than twice the requested interval count as missed samples.
    gapsOver2x: intervals.filter((d) => d > 2 * ACCEL_INTERVAL_MS).length,
    samplesPerWindow: achievedHz * (WINDOW_MS / 1000),
    pctOfRequested: (achievedHz / requestedHz) * 100,
  });
}

// 2. Activity detection accuracy ----------------------------------------------

export async function testActivity(expected: "stationary" | "walking", durationMs = 60_000, onProgress?: (f: number) => void) {
  const buffer: { s: AccelSample; t: number }[] = [];
  const rec = recordAccel((s, t) => {
    buffer.push({ s, t });
    while (buffer.length && t - buffer[0].t > WINDOW_MS) buffer.shift();
  });
  const predictions: { activity: string; probability: number }[] = [];
  const t0 = now();
  await wait(WINDOW_MS); // fill the first window
  while (now() - t0 < durationMs + WINDOW_MS) {
    if (buffer.length >= 20) {
      const r = classifyActivity(windowFeatures(buffer.map((b) => b.s)));
      predictions.push(r);
    }
    onProgress?.(Math.min(1, (now() - t0) / (durationMs + WINDOW_MS)));
    await wait(STEP_MS);
  }
  rec.stop();
  const correct = predictions.filter((p) => p.activity === expected).length;
  return report("activity", {
    expected,
    windows: predictions.length,
    correct,
    accuracyPct: predictions.length ? (correct / predictions.length) * 100 : NaN,
    meanProbabilityWalking: stats(predictions.map((p) => p.probability)).mean,
  });
}

// 3. GPS ------------------------------------------------------------------------

export async function testGps(expectedHome: boolean, fixes = 10, onProgress?: (f: number) => void) {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== "granted") throw new Error("Location permission is needed for the GPS test.");
  const home = await getHomeCoordinate();
  const rows: { accuracyM: number | null; timeToFixMs: number; distanceFromHomeM: number | null; atHome: boolean }[] = [];
  for (let i = 0; i < fixes; i++) {
    const t0 = now();
    const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced, mayShowUserSettingsDialog: false });
    const coords = { latitude: loc.coords.latitude, longitude: loc.coords.longitude };
    rows.push({
      accuracyM: loc.coords.accuracy,
      timeToFixMs: now() - t0,
      distanceFromHomeM: home ? haversineMeters(coords, home) : null,
      atHome: isAtHome(coords, home),
    });
    onProgress?.((i + 1) / fixes);
    await wait(3000);
  }
  const correct = rows.filter((r) => r.atHome === expectedHome).length;
  return report("gps", {
    expectedHome,
    homeSet: !!home,
    homeRadiusM: HOME_RADIUS_METERS,
    fixes: rows.length,
    accuracyM: stats(rows.map((r) => r.accuracyM).filter((v): v is number => v != null)),
    timeToFixMs: stats(rows.map((r) => r.timeToFixMs)),
    distanceFromHomeM: stats(rows.map((r) => r.distanceFromHomeM).filter((v): v is number => v != null)),
    homeDecisionCorrectPct: (correct / rows.length) * 100,
  });
}

// 4. End-to-end processing time ---------------------------------------------------

export async function testEndToEnd(trials = 30, onProgress?: (f: number) => void) {
  const { status } = await Location.requestForegroundPermissionsAsync();
  const home = await getHomeCoordinate();
  let coords: { latitude: number; longitude: number } | null = null;
  if (status === "granted") {
    const loc = await Location.getLastKnownPositionAsync();
    if (loc) coords = { latitude: loc.coords.latitude, longitude: loc.coords.longitude };
  }

  const buffer: { s: AccelSample; t: number }[] = [];
  const rec = recordAccel((s, t) => {
    buffer.push({ s, t });
    while (buffer.length && t - buffer[0].t > WINDOW_MS) buffer.shift();
  });
  const windowFillStart = now();
  while (now() - windowFillStart < WINDOW_MS) await wait(50);
  const windowFillMs = now() - windowFillStart;

  const rows: { featuresMs: number; detectMs: number; evaluateMs: number; notifyMs: number; totalMs: number }[] = [];
  for (let i = 0; i < trials; i++) {
    const t0 = now();
    const features = windowFeatures(buffer.map((b) => b.s));
    const t1 = now();
    // Context Detection runs the activity model and the home check.
    const detected = detectContext({ coords, accelFeatures: features }, home, 0.8);
    const t2 = now();
    // Context Evaluation runs the Random Forest and the rule (hybrid decision).
    evaluateContext(detected.context);
    const t3 = now();
    const id = await Notifications.scheduleNotificationAsync({
      content: { title: "Field test", body: `End-to-end trial ${i + 1} of ${trials}`, sound: false },
      trigger: Platform.OS === "android" ? { channelId: ANDROID_CHANNEL } : null,
    });
    const t4 = now();
    rows.push({ featuresMs: t1 - t0, detectMs: t2 - t1, evaluateMs: t3 - t2, notifyMs: t4 - t3, totalMs: t4 - t0 });
    await Notifications.dismissNotificationAsync(id).catch(() => {});
    onProgress?.((i + 1) / trials);
    await wait(1000); // let the window refill with new samples
  }
  rec.stop();
  const s = (k: keyof (typeof rows)[number]) => stats(rows.map((r) => r[k]));
  return report("endToEnd", {
    trials: rows.length,
    windowFillMs,
    featuresMs: s("featuresMs"),
    detectMs: s("detectMs"),
    evaluateMs: s("evaluateMs"),
    notifyMs: s("notifyMs"),
    totalMs: s("totalMs"),
    // From the moment a 2 s window starts filling to the notification being posted.
    totalIncludingWindowMs: stats(rows.map((r) => r.totalMs + WINDOW_MS)),
  });
}
