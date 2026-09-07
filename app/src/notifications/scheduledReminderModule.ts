import type { Medication } from "../services/medications";
import { parseTimeOfDay } from "../services/medications";
import { ReminderJob, reminderJobKey } from "./types";

/**
 * Scheduled Reminder Module (Ch.III Section G.1). Maintains the user's
 * medication schedule and, on each engine tick, determines which
 * occurrences are due -- i.e. their scheduled time today has passed --
 * and haven't already been turned into a job. Stale occurrences (due more
 * than `staleAfterMs` ago and never delivered) are dropped rather than
 * fallback-delivered late, since by then the dose window has passed.
 */

const DEFAULT_STALE_AFTER_MS = 12 * 60 * 60 * 1000; // 12h

function todaysOccurrence(now: Date, hour: number, minute: number): number {
  const occurrence = new Date(now);
  occurrence.setHours(hour, minute, 0, 0);
  return occurrence.getTime();
}

/** All of today's scheduled dose times, one per (medication, time-of-day). */
export function computeTodaysOccurrences(medications: Medication[], now: Date): { medicationId: string; medicationName: string; scheduledFor: number }[] {
  const occurrences: { medicationId: string; medicationName: string; scheduledFor: number }[] = [];
  for (const med of medications) {
    for (const time of med.times) {
      const parsed = parseTimeOfDay(time);
      if (!parsed) continue;
      occurrences.push({
        medicationId: med.id,
        medicationName: med.name,
        scheduledFor: todaysOccurrence(now, parsed.hour, parsed.minute),
      });
    }
  }
  return occurrences;
}

/**
 * Merges today's due occurrences into the existing job map: adds newly-due
 * jobs, keeps in-flight ones untouched, and drops stale/unstarted ones
 * past `staleAfterMs`. Delivered jobs are left for the caller to retire
 * once resolved (see notificationEngine's daily cleanup).
 */
export function reconcileJobs(
  medications: Medication[],
  jobs: Map<string, ReminderJob>,
  now: Date,
  staleAfterMs = DEFAULT_STALE_AFTER_MS
): Map<string, ReminderJob> {
  const nowMs = now.getTime();
  const next = new Map(jobs);

  for (const occurrence of computeTodaysOccurrences(medications, now)) {
    if (occurrence.scheduledFor > nowMs) continue; // not due yet
    const key = reminderJobKey(occurrence.medicationId, occurrence.scheduledFor);
    if (next.has(key)) continue;
    if (nowMs - occurrence.scheduledFor > staleAfterMs) continue; // too late, skip silently
    next.set(key, {
      medicationId: occurrence.medicationId,
      medicationName: occurrence.medicationName,
      scheduledFor: occurrence.scheduledFor,
      status: "pending",
      lastEvaluatedAt: null,
      deliveredEventId: null,
      confirmedAt: null,
      departureFollowUpSentAt: null,
    });
  }

  return next;
}
