import {
  logReminderDelivered,
  logReminderResponse,
  computeRecentAdherenceRate,
  ReminderEvent,
} from "../services/firebase";
import type { ReminderResponseAction } from "./pushService";

/**
 * Confirmation Logging Module (Ch.III Section G.6). Records every
 * delivered reminder -- timestamp, context state at delivery, delivery
 * type -- and later the user's acknowledged/dismissed response with
 * computed response time, all persisted via firebase.ts's reminderEvents
 * store (Firebase Realtime Database, or in-memory mock when unconfigured).
 */

export interface DeliveryLogInput {
  medicationId: string;
  medicationName: string;
  scheduledFor: number;
  deliveredAt: number;
  deliveryType: "context-appropriate" | "fallback";
  contextAtDelivery: ReminderEvent["contextAtDelivery"];
}

export async function logDelivery(input: DeliveryLogInput): Promise<string> {
  return logReminderDelivered(input);
}

export async function logResponse(eventId: string, action: ReminderResponseAction, respondedAt = Date.now()): Promise<void> {
  await logReminderResponse(eventId, action, respondedAt);
}

/** Ratio of acknowledged / resolved reminders in the trailing 24h, feeding back into the next context evaluation's recentAdherenceRate feature. */
export async function getRecentAdherenceRate(): Promise<number> {
  return computeRecentAdherenceRate();
}
