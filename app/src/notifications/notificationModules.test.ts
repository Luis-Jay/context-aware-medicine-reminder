import { computeTodaysOccurrences, reconcileJobs } from "./scheduledReminderModule";
import { shouldReEvaluate, hasExceededDelayWindow, RE_EVALUATION_INTERVAL_MS, MAX_DELAY_WINDOW_MS } from "./adaptiveDelayModule";
import { shouldForceFallbackDelivery } from "./fallbackNotificationModule";
import { detectContext } from "./contextDetectionModule";
import { shouldSendDepartureFollowUp } from "./departureFollowUpModule";
import type { Medication } from "../services/medications";
import type { ReminderJob } from "./types";

let failures = 0;

function assert(condition: boolean, message: string) {
  if (!condition) {
    failures++;
    console.error(`FAIL: ${message}`);
  }
}

// --- scheduledReminderModule ---

const now = new Date(2026, 0, 15, 8, 30, 0); // Jan 15 2026, 08:30 local

const meds: Medication[] = [
  { id: "m1", name: "Metformin", times: ["08:00", "20:00"] },
  { id: "m2", name: "Lisinopril", times: ["invalid-time"] },
];

const occurrences = computeTodaysOccurrences(meds, now);
assert(occurrences.length === 2, "malformed time strings are skipped, valid ones kept (2 total)");
assert(
  occurrences.some((o) => o.medicationId === "m1" && new Date(o.scheduledFor).getHours() === 8),
  "08:00 occurrence computed for m1"
);
assert(
  occurrences.some((o) => o.medicationId === "m1" && new Date(o.scheduledFor).getHours() === 20),
  "20:00 occurrence computed for m1"
);

const jobs1 = reconcileJobs(meds, new Map(), now);
assert(jobs1.size === 1, "only the 08:00 dose is due at 08:30; 20:00 is still in the future -> 1 job");
const job1 = Array.from(jobs1.values())[0];
assert(job1.status === "pending", "newly reconciled job starts pending");

const jobs2 = reconcileJobs(meds, jobs1, now);
assert(jobs2.size === 1, "re-reconciling at the same instant doesn't duplicate the existing job");

const farFuture = new Date(2026, 0, 15, 22, 0, 0); // 22:00 same day
const jobs3 = reconcileJobs(meds, jobs1, farFuture);
assert(jobs3.size === 2, "by 22:00 both today's doses (08:00, 20:00) are due -> 2 jobs");

const staleOnly = reconcileJobs(
  meds,
  new Map(),
  new Date(2026, 0, 16, 3, 0, 0), // next calendar day, 3am
  1000 // 1s stale window, well under how far in the past "today's 08:00/20:00" project relative to Jan 16 3am
);
assert(staleOnly.size === 0, "occurrences older than staleAfterMs are dropped rather than resurrected");

// --- adaptiveDelayModule ---

assert(shouldReEvaluate(null, now.getTime()) === true, "never-evaluated job should re-evaluate immediately");
assert(
  shouldReEvaluate(now.getTime(), now.getTime() + RE_EVALUATION_INTERVAL_MS - 1) === false,
  "just under 5 minutes since last evaluation -> not yet"
);
assert(
  shouldReEvaluate(now.getTime(), now.getTime() + RE_EVALUATION_INTERVAL_MS) === true,
  "exactly 5 minutes since last evaluation -> re-evaluate"
);

assert(
  hasExceededDelayWindow(now.getTime(), now.getTime() + MAX_DELAY_WINDOW_MS - 1) === false,
  "just under 30 minutes since scheduled -> delay window not yet exceeded"
);
assert(
  hasExceededDelayWindow(now.getTime(), now.getTime() + MAX_DELAY_WINDOW_MS) === true,
  "at 30 minutes since scheduled -> delay window exceeded"
);
assert(
  shouldForceFallbackDelivery(now.getTime(), now.getTime() + MAX_DELAY_WINDOW_MS) === true,
  "fallback module mirrors the adaptive delay module's window check"
);

// --- contextDetectionModule ---

const home = { latitude: 14.6, longitude: 121.0 };
const atHomeSnapshot = { coords: { latitude: 14.6, longitude: 121.0 }, accelFeatures: null };
const detected = detectContext(atHomeSnapshot, home, 0.75, now);
assert(detected.context.locationHome === true, "coords matching home -> locationHome true");
assert(detected.context.activity === "stationary", "no accel window yet -> defaults to stationary");
assert(detected.context.recentAdherenceRate === 0.75, "recentAdherenceRate passed through unchanged");
assert(detected.activityProbability === null, "no accel features -> no activity probability");

const noCoordsDetected = detectContext({ coords: null, accelFeatures: null }, home, 0.5, now);
assert(noCoordsDetected.context.locationHome === false, "no GPS fix -> locationHome defaults to false, not home");

// --- departureFollowUpModule ---

function deliveredJob(overrides: Partial<ReminderJob> = {}): ReminderJob {
  return {
    medicationId: "m1",
    medicationName: "Metformin",
    scheduledFor: now.getTime(),
    status: "delivered",
    lastEvaluatedAt: now.getTime(),
    deliveredEventId: "evt1",
    confirmedAt: null,
    departureFollowUpSentAt: null,
    ...overrides,
  };
}

assert(
  shouldSendDepartureFollowUp(deliveredJob(), true, false) === true,
  "delivered, unconfirmed, home->away transition -> follow-up fires"
);
assert(
  shouldSendDepartureFollowUp(deliveredJob(), false, false) === false,
  "already away last tick (no transition) -> no follow-up"
);
assert(
  shouldSendDepartureFollowUp(deliveredJob(), null, false) === false,
  "no prior home reading yet -> no follow-up (can't detect a transition)"
);
assert(
  shouldSendDepartureFollowUp(deliveredJob({ confirmedAt: now.getTime() }), true, false) === false,
  "already confirmed -> no follow-up"
);
assert(
  shouldSendDepartureFollowUp(deliveredJob({ departureFollowUpSentAt: now.getTime() }), true, false) === false,
  "follow-up already sent once -> doesn't repeat"
);
assert(
  shouldSendDepartureFollowUp(deliveredJob({ status: "pending", deliveredEventId: null }), true, false) === false,
  "never delivered -> no follow-up"
);

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed.`);
  process.exit(1);
} else {
  console.log("All notification module tests passed.");
}
