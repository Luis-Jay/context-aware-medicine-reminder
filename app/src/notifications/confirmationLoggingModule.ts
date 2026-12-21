import {
  logReminderDelivered,
  logReminderResponse,
  getReminderEvent,
  readRecentReminderEvents,
  readScheduledDosesBetween,
  readDailyAdherence,
  writeDailyAdherence,
  reminderEventId,
  ReminderEvent,
  DeliveryType,
} from "../services/firebase";
import type { MedicineGroup } from "../study/medicineCatalog";
import type { ReminderResponseAction, ReminderNotificationPayload } from "./pushService";

/**
 * Confirmation Logging Module (Ch.III Section G.6). Used by BOTH versions.
 * Records every delivered reminder -- delivery timestamp, context state at
 * delivery, delivery type -- and the participant's acknowledged/dismissed
 * response with the computed response time (delivery -> acknowledgment).
 */

export interface DeliveryLogInput {
  medicationId: string;
  medicationName: string;
  medicineGroup: MedicineGroup;
  scheduledFor: number;
  deliveredAt: number;
  deliveryType: DeliveryType;
  contextAtDelivery: ReminderEvent["contextAtDelivery"];
}

export async function logDelivery(input: DeliveryLogInput): Promise<string> {
  return logReminderDelivered(input);
}

/**
 * Logs a delivery the OS made on the engine's behalf (backup notification
 * fired while the app was closed). Context at delivery is unknown.
 */
export async function logBackupDelivery(payload: ReminderNotificationPayload): Promise<string> {
  const existing = await getReminderEvent(payload.eventId);
  if (existing) return existing.id;
  return logReminderDelivered({
    medicationId: payload.medicationId,
    medicationName: payload.medicationName,
    medicineGroup: payload.group,
    scheduledFor: payload.scheduledFor,
    deliveredAt: payload.triggerAt,
    deliveryType: payload.deliveryType,
    contextAtDelivery: null,
  });
}

export async function logResponse(eventId: string, action: ReminderResponseAction, respondedAt = Date.now()): Promise<void> {
  await logReminderResponse(eventId, action, respondedAt);
}

/**
 * In-app "I took it" (Ch.III H): confirms the dose with one tap. If a
 * reminder was already delivered this is a normal acknowledgment; if the
 * participant confirms before any reminder, the event is recorded as
 * "confirmed-before-reminder" (no response time) so the dose still counts
 * as taken and no reminder is sent afterwards.
 */
export async function confirmDoseInApp(dose: {
  medicationId: string;
  medicationName: string;
  medicineGroup: MedicineGroup;
  scheduledFor: number;
}, respondedAt = Date.now()): Promise<void> {
  const id = reminderEventId(dose.medicationId, dose.scheduledFor);
  const existing = await getReminderEvent(id);
  if (!existing) {
    await logReminderDelivered({
      medicationId: dose.medicationId,
      medicationName: dose.medicationName,
      medicineGroup: dose.medicineGroup,
      scheduledFor: dose.scheduledFor,
      deliveredAt: null,
      deliveryType: "confirmed-before-reminder",
      contextAtDelivery: null,
    });
  }
  await logReminderResponse(id, "acknowledged", respondedAt);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Adherence rate (Ch.III B.1 step 5 / F.A): acknowledged reminders divided
 * by scheduled doses, over doses scheduled in [from, to). Returns null when
 * nothing was scheduled.
 */
export async function adherenceBetween(from: number, to: number): Promise<{ scheduled: number; acknowledged: number; rate: number | null }> {
  const [doses, events] = await Promise.all([
    readScheduledDosesBetween(from, to),
    readRecentReminderEvents(Date.now() - from + 1),
  ]);
  const scheduledIds = new Set(doses.map((d) => d.id));
  const acknowledged = events.filter(
    (e) => e.status === "acknowledged" && e.scheduledFor >= from && e.scheduledFor < to && scheduledIds.has(e.id)
  ).length;
  return { scheduled: doses.length, acknowledged, rate: doses.length ? acknowledged / doses.length : null };
}

/**
 * The trailing-24h adherence rate fed to the classifier's recent_adherence_rate
 * feature. Falls back to an optimistic 0.8 prior when nothing was scheduled
 * yet, so a fresh install's first predictions aren't starved by a hard 0.
 */
export async function getRecentAdherenceRate(now = Date.now()): Promise<number> {
  const { rate } = await adherenceBetween(now - DAY_MS, now);
  return rate ?? 0.8;
}

export function localDateKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * End-of-day adherence (Ch.III B.1 step 5): once a calendar day is over,
 * computes and stores that day's rate. Idempotent -- skips days already written.
 */
export async function recordDailyAdherenceIfDue(now = new Date(), daysBack = 2): Promise<void> {
  for (let i = 1; i <= daysBack; i++) {
    const day = new Date(now);
    day.setDate(day.getDate() - i);
    day.setHours(0, 0, 0, 0);
    const key = localDateKey(day);
    if (await readDailyAdherence(key)) continue;
    const end = new Date(day);
    end.setDate(end.getDate() + 1);
    const { scheduled, acknowledged, rate } = await adherenceBetween(day.getTime(), end.getTime());
    if (scheduled === 0) continue;
    await writeDailyAdherence({ date: key, scheduled, acknowledged, adherenceRate: rate, computedAt: Date.now() });
  }
}
