import type { StudyArm } from "../study/types";
import type { MedicineGroup } from "../study/medicineCatalog";
import type { DeliveryType } from "../services/firebase";

/**
 * Adaptive Delay Module (Ch.III Section G.4). Applies ONLY to reminders for
 * Group C (timing-flexible) medicines in the context-aware version. When the
 * current context is unfavorable, re-evaluation is deferred to a 5-minute
 * cadence up to a 30-minute maximum delay window. Group B reminders (and
 * reminders covering a Group B together with a Group C medicine) bypass this
 * module, and the fixed-time version never uses it.
 */

export const RE_EVALUATION_INTERVAL_MS = 5 * 60 * 1000;
export const MAX_DELAY_WINDOW_MS = 30 * 60 * 1000;

/** Whether enough time has passed since scheduling/last evaluation to re-check context. */
export function shouldReEvaluate(lastEvaluatedAt: number | null, now: number): boolean {
  if (lastEvaluatedAt === null) return true;
  return now - lastEvaluatedAt >= RE_EVALUATION_INTERVAL_MS;
}

/** Whether the job has exhausted its delay window and must fall back to forced delivery. */
export function hasExceededDelayWindow(scheduledFor: number, now: number): boolean {
  return now - scheduledFor >= MAX_DELAY_WINDOW_MS;
}

/** Only Group C reminders in the context-aware version may ever be delayed. */
export function isDelayEligible(arm: StudyArm, group: MedicineGroup): boolean {
  return arm === "context-aware" && group === "C";
}

export type DeliveryPlan = { action: "deliver"; deliveryType: DeliveryType } | { action: "wait" };

/**
 * The notification decision for one due reminder:
 *   - fixed-time version, or Group B: deliver now ("scheduled"), no context check
 *   - context-aware Group C: deliver if context is favorable ("context-appropriate"),
 *     force delivery once the 30-minute window expires ("fallback"), else wait.
 * `contextFavorable` is only consulted for delay-eligible reminders.
 */
export function planDelivery(args: {
  arm: StudyArm;
  group: MedicineGroup;
  scheduledFor: number;
  now: number;
  contextFavorable: () => boolean;
}): DeliveryPlan {
  if (!isDelayEligible(args.arm, args.group)) return { action: "deliver", deliveryType: "scheduled" };
  if (args.contextFavorable()) return { action: "deliver", deliveryType: "context-appropriate" };
  if (hasExceededDelayWindow(args.scheduledFor, args.now)) return { action: "deliver", deliveryType: "fallback" };
  return { action: "wait" };
}

/**
 * When the OS-level backup notification for a dose should fire if the app
 * isn't running to deliver it itself: at the scheduled time for reminders
 * that are never delayed, and at the end of the 30-minute window (as the
 * Fallback Notification Module's forced delivery) for delay-eligible ones.
 */
export function backupTriggerTime(arm: StudyArm, group: MedicineGroup, scheduledFor: number): { at: number; deliveryType: DeliveryType } {
  return isDelayEligible(arm, group)
    ? { at: scheduledFor + MAX_DELAY_WINDOW_MS, deliveryType: "fallback" }
    : { at: scheduledFor, deliveryType: "scheduled" };
}
