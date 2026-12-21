import type { Medication } from "../services/medications";
import { parseTimeOfDay, effectiveGroup } from "../services/medications";
import { strictestGroup, MedicineGroup } from "../study/medicineCatalog";
import { ReminderJob, reminderJobKey } from "./types";

/**
 * Scheduled Reminder Module (Ch.III Section G.1). Maintains the user's
 * medication schedule and, on each engine tick, determines which
 * occurrences are due -- i.e. their scheduled time today has passed --
 * and haven't already been turned into a job. Stale occurrences (due more
 * than `staleAfterMs` ago and never delivered) are dropped rather than
 * delivered late, since by then the dose window has passed.
 *
 * Each occurrence carries its Table 2 delay group. When several medicines
 * are scheduled at the same time they are reminded together, so the
 * stricter rule applies to all of them (Ch.III E: "When one reminder covers
 * medicines from different groups ... the stricter rule applies").
 */

const DEFAULT_STALE_AFTER_MS = 12 * 60 * 60 * 1000; // 12h

export interface DoseOccurrence {
  medicationId: string;
  medicationName: string;
  scheduledFor: number;
  group: MedicineGroup;
}

function occurrenceOn(day: Date, hour: number, minute: number): number {
  const occurrence = new Date(day);
  occurrence.setHours(hour, minute, 0, 0);
  return occurrence.getTime();
}

/** Every scheduled dose on the calendar day containing `day`, with the stricter-group rule applied per time slot. */
export function computeOccurrencesForDay(medications: Medication[], day: Date): DoseOccurrence[] {
  const raw: DoseOccurrence[] = [];
  for (const med of medications) {
    for (const time of med.times) {
      const parsed = parseTimeOfDay(time);
      if (!parsed) continue;
      raw.push({
        medicationId: med.id,
        medicationName: med.name,
        scheduledFor: occurrenceOn(day, parsed.hour, parsed.minute),
        group: effectiveGroup(med),
      });
    }
  }
  const slotGroup = new Map<number, MedicineGroup>();
  for (const occ of raw) {
    slotGroup.set(occ.scheduledFor, strictestGroup([slotGroup.get(occ.scheduledFor) ?? "C", occ.group]));
  }
  return raw.map((occ) => ({ ...occ, group: slotGroup.get(occ.scheduledFor) as MedicineGroup }));
}

/** All of today's scheduled dose times, one per (medication, time-of-day). */
export function computeTodaysOccurrences(medications: Medication[], now: Date): DoseOccurrence[] {
  return computeOccurrencesForDay(medications, now);
}

/** Doses scheduled in [from, to), across calendar days. */
export function computeOccurrencesBetween(medications: Medication[], from: number, to: number): DoseOccurrence[] {
  const out: DoseOccurrence[] = [];
  const day = new Date(from);
  day.setHours(0, 0, 0, 0);
  while (day.getTime() < to) {
    for (const occ of computeOccurrencesForDay(medications, day)) {
      if (occ.scheduledFor >= from && occ.scheduledFor < to) out.push(occ);
    }
    day.setDate(day.getDate() + 1);
  }
  return out;
}

/**
 * Merges today's due occurrences into the existing job map: adds newly-due
 * jobs, keeps in-flight ones untouched, and skips stale/unstarted ones
 * past `staleAfterMs`.
 */
export function reconcileJobs(
  medications: Medication[],
  jobs: Map<string, ReminderJob>,
  now: Date,
  staleAfterMs = DEFAULT_STALE_AFTER_MS
): Map<string, ReminderJob> {
  const nowMs = now.getTime();
  const next = new Map(jobs);
  // Drop waiting jobs whose medicine (or dose time) was removed or changed, so a
  // deleted medicine's held Group C reminder is never delivered later. Yesterday's
  // occurrences stay valid so a dose held across midnight is not lost.
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const validKeys = new Set(
    [...computeOccurrencesForDay(medications, yesterday), ...computeOccurrencesForDay(medications, now)].map((o) =>
      reminderJobKey(o.medicationId, o.scheduledFor)
    )
  );
  for (const [key, job] of next) {
    if (job.status === "pending" && job.confirmedAt === null && !validKeys.has(key)) next.delete(key);
  }

  for (const occurrence of computeTodaysOccurrences(medications, now)) {
    if (occurrence.scheduledFor > nowMs) continue; // not due yet
    const key = reminderJobKey(occurrence.medicationId, occurrence.scheduledFor);
    if (next.has(key)) continue;
    if (nowMs - occurrence.scheduledFor > staleAfterMs) continue; // too late, skip silently
    next.set(key, {
      medicationId: occurrence.medicationId,
      medicationName: occurrence.medicationName,
      scheduledFor: occurrence.scheduledFor,
      group: occurrence.group,
      status: "pending",
      lastEvaluatedAt: null,
      deliveredEventId: null,
      confirmedAt: null,
    });
  }

  return next;
}
