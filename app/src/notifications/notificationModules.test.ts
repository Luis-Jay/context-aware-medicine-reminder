import { computeTodaysOccurrences, computeOccurrencesForDay, computeOccurrencesBetween, reconcileJobs } from "./scheduledReminderModule";
import {
  shouldReEvaluate,
  hasExceededDelayWindow,
  isDelayEligible,
  planDelivery,
  backupTriggerTime,
  RE_EVALUATION_INTERVAL_MS,
  MAX_DELAY_WINDOW_MS,
} from "./adaptiveDelayModule";
import { shouldForceFallbackDelivery } from "./fallbackNotificationModule";
import { detectContext } from "./contextDetectionModule";
import { MEDICINE_CATALOG, SELECTABLE_MEDICINES, findCatalogEntry, resolveGroup, strictestGroup } from "../study/medicineCatalog";
import type { Medication } from "../services/medications";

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

// A held (pending) dose must disappear when its medicine is removed or its time changes,
// so a deleted medicine is never reminded later (field-test defect, 27 Nov 2026).
assert(reconcileJobs([], jobs1, now).size === 0, "removing the medicine drops its pending job");
assert(
  reconcileJobs([{ id: "m1", name: "Metformin", times: ["09:00", "20:00"] }], jobs1, now).size === 0,
  "changing the dose time drops the old time's pending job"
);
const delivered = new Map(Array.from(jobs1.entries()).map(([k, j]) => [k, { ...j, status: "delivered" as const }]));
assert(reconcileJobs([], delivered, now).size === 1, "an already-delivered job is kept so its response can still be logged");
const lateNight = new Date(2026, 0, 15, 23, 50, 0);
const heldOverMidnight = reconcileJobs([{ id: "m3", name: "Losartan", times: ["23:50"], group: "C" }], new Map(), lateNight);
assert(
  reconcileJobs([{ id: "m3", name: "Losartan", times: ["23:50"], group: "C" }], heldOverMidnight, new Date(2026, 0, 16, 0, 5, 0)).size === 1,
  "a dose held across midnight is not dropped"
);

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

// --- Table 2 medicine catalog (Ch.III E) ---

assert(SELECTABLE_MEDICINES.every((m) => m.group !== "A"), "no Group A medicine is selectable");
assert(findCatalogEntry("losartan")?.group === "C", "losartan is Group C");
assert(findCatalogEntry("metformin-ir")?.group === "B", "metformin (IR) is Group B");
assert(findCatalogEntry("levothyroxine")?.group === "B", "levothyroxine is Group B");
assert(findCatalogEntry("spironolactone")?.group === "B", "spironolactone moved to Group B by the reviewer");
assert(findCatalogEntry("propylthiouracil")?.group === "A", "PTU provisionally moved to Group A (excluded)");
assert(findCatalogEntry("liothyronine")?.group === "A", "liothyronine provisionally moved to Group A (excluded)");
assert(findCatalogEntry("nifedipine-er")?.group === "B_OR_C", "nifedipine (ER) depends on the dispensed product");
assert(new Set(MEDICINE_CATALOG.map((m) => m.id)).size === MEDICINE_CATALOG.length, "catalog ids are unique");

const nifedipine = findCatalogEntry("nifedipine-er")!;
assert(resolveGroup(nifedipine, true) === "B", "B-or-C with a meal/empty-stomach/separation label -> Group B");
assert(resolveGroup(nifedipine, false) === "C", "B-or-C without a label requirement -> Group C");
assert(resolveGroup(nifedipine, null) === null, "B-or-C is unresolved until the label question is answered");
assert(resolveGroup(findCatalogEntry("clonidine")!, false) === null, "Group A can never be resolved");
assert(strictestGroup(["C", "B"]) === "B", "mixed B + C -> stricter Group B");
assert(strictestGroup(["C", "C"]) === "C", "all Group C -> Group C");
assert(strictestGroup([undefined]) === "B", "unknown group is treated as the stricter Group B");

// --- stricter rule per reminder time slot ---

const grouped: Medication[] = [
  { id: "c1", name: "Losartan", times: ["08:00", "20:00"], group: "C" },
  { id: "b1", name: "Metformin", times: ["08:00"], group: "B" },
  { id: "legacy", name: "Old record", times: ["12:00"] },
];
const day = computeOccurrencesForDay(grouped, now);
const at = (id: string, hour: number) => day.find((o) => o.medicationId === id && new Date(o.scheduledFor).getHours() === hour);
assert(at("c1", 8)?.group === "B", "Group C dose sharing 08:00 with a Group B dose takes the stricter Group B rule");
assert(at("c1", 20)?.group === "C", "Group C dose alone at 20:00 stays Group C");
assert(at("legacy", 12)?.group === "B", "medicine saved without a group is treated as Group B (never delayed)");

const twoDays = computeOccurrencesBetween(grouped, new Date(2026, 0, 15, 0, 0).getTime(), new Date(2026, 0, 17, 0, 0).getTime());
assert(twoDays.length === 8, "computeOccurrencesBetween spans calendar days (4 doses/day x 2 days)");

// --- delivery decision per version and group (Ch.III B.1, G.4, G.5) ---

const t0 = now.getTime();
let consulted = false;
const favorable = () => { consulted = true; return true; };
const unfavorable = () => { consulted = true; return false; };

assert(!isDelayEligible("fixed-time", "C"), "fixed-time version never delays, even Group C");
assert(!isDelayEligible("context-aware", "B"), "Group B is never delayed in the context-aware version");
assert(isDelayEligible("context-aware", "C"), "only context-aware Group C is delay-eligible");

consulted = false;
let plan = planDelivery({ arm: "fixed-time", group: "C", scheduledFor: t0, now: t0, contextFavorable: unfavorable });
assert(plan.action === "deliver" && plan.deliveryType === "scheduled" && !consulted, "fixed-time: deliver at scheduled time without consulting context");

consulted = false;
plan = planDelivery({ arm: "context-aware", group: "B", scheduledFor: t0, now: t0, contextFavorable: unfavorable });
assert(plan.action === "deliver" && plan.deliveryType === "scheduled" && !consulted, "Group B: deliver at scheduled time without consulting context (0-minute deferral)");

plan = planDelivery({ arm: "context-aware", group: "C", scheduledFor: t0, now: t0, contextFavorable: favorable });
assert(plan.action === "deliver" && plan.deliveryType === "context-appropriate", "Group C + favorable context -> context-appropriate delivery");

plan = planDelivery({ arm: "context-aware", group: "C", scheduledFor: t0, now: t0 + 10 * 60 * 1000, contextFavorable: unfavorable });
assert(plan.action === "wait", "Group C + unfavorable context inside the 30-minute window -> wait");

plan = planDelivery({ arm: "context-aware", group: "C", scheduledFor: t0, now: t0 + MAX_DELAY_WINDOW_MS, contextFavorable: unfavorable });
assert(plan.action === "deliver" && plan.deliveryType === "fallback", "Group C + unfavorable at 30 minutes -> forced fallback delivery");

assert(backupTriggerTime("fixed-time", "C", t0).at === t0, "fixed-time backup fires at the scheduled time");
assert(backupTriggerTime("context-aware", "B", t0).at === t0, "Group B backup fires at the scheduled time");
const cBackup = backupTriggerTime("context-aware", "C", t0);
assert(cBackup.at === t0 + MAX_DELAY_WINDOW_MS && cBackup.deliveryType === "fallback", "Group C backup is the fallback at scheduled + 30 minutes");

if (failures > 0) {
  console.error(`\n${failures} assertion(s) failed.`);
  process.exit(1);
} else {
  console.log("All notification module tests passed.");
}
