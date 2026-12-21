import type { ActivityState, ReminderContext } from "../rules/adherenceRules";
import type { MedicineGroup } from "../study/medicineCatalog";

export type { ActivityState, ReminderContext };

export type ReminderJobStatus = "pending" | "delivered";

/**
 * One occurrence of one medication's scheduled dose, tracked from the
 * moment it becomes due until a notification has been delivered for it.
 * Corresponds to the unit of work the Scheduled Reminder Module hands to
 * the rest of the notification pipeline (Ch.III Section G.1).
 */
export interface ReminderJob {
  medicationId: string;
  medicationName: string;
  /** Epoch ms this occurrence was due. */
  scheduledFor: number;
  /** Table 2 delay group after the stricter-rule merge for its time slot. */
  group: MedicineGroup;
  status: ReminderJobStatus;
  /** Epoch ms of the most recent context re-evaluation, for the Adaptive Delay Module's 5-minute cadence. */
  lastEvaluatedAt: number | null;
  /** Set once a notification has actually been shown for this job. */
  deliveredEventId: string | null;
  /** Epoch ms the participant confirmed the dose ("I took it"), or null while still unconfirmed. */
  confirmedAt: number | null;
}

export function reminderJobKey(medicationId: string, scheduledFor: number): string {
  return `${medicationId}-${scheduledFor}`;
}
