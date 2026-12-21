/**
 * On-device inference latency benchmark (Table 7, "Inference latency").
 *
 * Same method as scripts/trace-and-benchmark.ts (the laptop run): the same
 * 1,000 generated contexts, a 20,000-call warm-up, then 30 timed batches per
 * algorithm; the per-evaluation latency of a batch is its time divided by its
 * size. The rule is ~1,000x faster than the forest, so its batches are 100,000
 * calls (instead of 10,000) to stay well above the timer resolution; the
 * result is still reported per evaluation.
 */
import { Platform } from "react-native";
import { predictAdherence, predictActivity } from "../ml/models";
import { evaluateRule, ReminderContext } from "../rules/adherenceRules";
import { ACTIVITY_BENCH_VECTORS } from "./benchmarkVectors";

export interface AlgoResult {
  meanMs: number;
  sdMs: number;
  batchSize: number;
  batchesMs: number[]; // per-evaluation ms, one value per batch
}

export interface BenchmarkResult {
  startedAt: number;
  durationMs: number;
  device: { brand: string; manufacturer: string; model: string; androidRelease: string; sdk: number; platform: string };
  engine: string;
  timerResolutionMs: number;
  batches: number;
  randomForest: AlgoResult;
  rule: AlgoResult;
  activityModel: AlgoResult;
}

const CONTEXTS: ReminderContext[] = Array.from({ length: 1000 }, (_, i) => ({
  locationHome: i % 2 === 0,
  activity: (["stationary", "walking"] as const)[i % 3 === 0 ? 1 : 0],
  hour: (i * 7) % 24,
  dayOfWeek: i % 7,
  recentAdherenceRate: (i % 10) / 10,
}));

const now = () => (globalThis.performance?.now ? globalThis.performance.now() : Date.now());
const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));

// Keeps the JS engine from optimising the calls away.
let sink = 0;

function timerResolution(): number {
  let smallest = Infinity;
  for (let i = 0; i < 50; i++) {
    const a = now();
    let b = now();
    while (b === a) b = now();
    smallest = Math.min(smallest, b - a);
  }
  return smallest;
}

async function bench(
  fn: (i: number) => number,
  batchSize: number,
  batches: number,
  onBatch: () => void
): Promise<AlgoResult> {
  for (let i = 0; i < 20000; i++) sink += fn(i);
  const per: number[] = [];
  for (let b = 0; b < batches; b++) {
    const t0 = now();
    for (let i = 0; i < batchSize; i++) sink += fn(i);
    per.push((now() - t0) / batchSize);
    onBatch();
    await yieldToUi();
  }
  const mean = per.reduce((a, c) => a + c, 0) / per.length;
  const sd = Math.sqrt(per.reduce((a, c) => a + (c - mean) ** 2, 0) / (per.length - 1));
  return { meanMs: mean, sdMs: sd, batchSize, batchesMs: per };
}

export async function runLatencyBenchmark(onProgress: (fraction: number, label: string) => void): Promise<BenchmarkResult> {
  const BATCHES = 30;
  const total = BATCHES * 3;
  let done = 0;
  const tick = (label: string) => () => onProgress(++done / total, label);
  const startedAt = Date.now();
  const t0 = now();

  const resolution = timerResolution();
  await yieldToUi();
  const randomForest = await bench((i) => predictAdherence(CONTEXTS[i % 1000]), 10000, BATCHES, tick("Random Forest"));
  const rule = await bench((i) => (evaluateRule(CONTEXTS[i % 1000]).favorable ? 1 : 0), 100000, BATCHES, tick("Rule-based system"));
  const activityModel = await bench(
    (i) => predictActivity(ACTIVITY_BENCH_VECTORS[i % ACTIVITY_BENCH_VECTORS.length]),
    10000,
    BATCHES,
    tick("Activity model")
  );

  const c = (Platform.constants ?? {}) as Record<string, unknown>;
  const hermes = typeof (globalThis as { HermesInternal?: unknown }).HermesInternal !== "undefined";
  return {
    startedAt,
    durationMs: now() - t0,
    device: {
      brand: String(c.Brand ?? ""),
      manufacturer: String(c.Manufacturer ?? ""),
      model: String(c.Model ?? ""),
      androidRelease: String(c.Release ?? ""),
      sdk: Number(Platform.Version) || 0,
      platform: Platform.OS,
    },
    engine: hermes ? "Hermes" : "JSC",
    timerResolutionMs: resolution,
    batches: BATCHES,
    randomForest,
    rule,
    activityModel,
  };
}

export function _sinkValue() {
  return sink;
}
