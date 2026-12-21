import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getMedications, Medication } from "../services/medications";
import { getHomeCoordinate, Coordinate } from "../services/home";
import {
  logScheduledDose,
  logSensorSample,
  readRecentReminderEvents,
  readScheduledDosesBetween,
  removeScheduledDose,
  reminderEventId,
  ReminderEvent,
  logContextDecision,
  flushOutbox,
} from "../services/firebase";
import type { StudyArm } from "../study/types";
import { ReminderJob, reminderJobKey } from "./types";
import { reconcileJobs, computeOccurrencesBetween } from "./scheduledReminderModule";
import { detectContext, SensorSnapshot } from "./contextDetectionModule";
import { evaluateContext, ContextEvaluation } from "./contextEvaluationModule";
import { shouldReEvaluate, planDelivery, backupTriggerTime, isDelayEligible } from "./adaptiveDelayModule";
import {
  logDelivery,
  logBackupDelivery,
  logResponse,
  confirmDoseInApp,
  getRecentAdherenceRate,
  recordDailyAdherenceIfDue,
} from "./confirmationLoggingModule";
import {
  configurePushService,
  presentReminderNotification,
  addReminderResponseListener,
  syncBackupNotifications,
  cancelBackupNotification,
  backupHasFired,
  ReminderNotificationPayload,
} from "./pushService";

/**
 * notificationEngine.ts -- orchestrates the six modules of Thesis Ch.III
 * Section G. Exactly ONE engine runs per app (mounted by StudyProvider).
 *
 * Context-aware version:
 *   Scheduled Reminder -> Context Detection -> Context Evaluation ->
 *   Adaptive Delay (Group C only) / Fallback -> delivery -> Confirmation Logging.
 * Fixed-time version (control):
 *   Scheduled Reminder -> delivery at the scheduled time -> Confirmation Logging.
 *   No sensing, no context evaluation, no adaptive delay, no fallback.
 *
 * Delivery transport:
 *   - Reminders that are never delayed (fixed-time version, Group B) are
 *     delivered by an OS-scheduled notification at the exact scheduled time,
 *     so they fire whether or not the app is running.
 *   - Group C in the context-aware version: while the app runs, the engine
 *     re-evaluates context every 5 minutes and delivers in-app as soon as it
 *     is favorable (cancelling the backup). If the window expires, the OS
 *     backup at scheduled+30 min is the Fallback Notification Module's forced
 *     delivery. Context evaluation needs live sensors, so it only happens
 *     while the app is in the foreground or recently backgrounded (Ch.I
 *     limitation 7 -- platform background-execution limits).
 *   - The engine logs OS-delivered reminders when it next runs.
 */

const POLL_INTERVAL_MS = 15_000;
const SENSOR_LOG_INTERVAL_MS = 5 * 60 * 1000; // ~288 samples/day (Ch.III D.2)
const ADHERENCE_RATE_CACHE_TTL_MS = 5 * 60 * 1000;
const DAILY_ADHERENCE_CHECK_MS = 60 * 60 * 1000;
const STALE_JOB_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** If the engine notices an OS delivery within this long, it was running at delivery time and can record the live context. */
const LIVE_CONTEXT_GRACE_MS = 60_000;

export interface EngineJobView extends ReminderJob {
  key: string;
}

export interface NotificationEngineState {
  ready: boolean;
  pushGranted: boolean;
  jobs: EngineJobView[];
  lastTickAt: number | null;
}

export interface NotificationEngine extends NotificationEngineState {
  /** One-tap in-app confirmation of a due dose (Ch.III H). */
  confirmDose: (jobKey: string) => Promise<void>;
  /** Re-plan reminders now (call after medicines change). */
  refreshSchedule: () => void;
}

export interface EngineInputs {
  enabled: boolean;
  arm: StudyArm;
  snapshot: SensorSnapshot;
}

function roundCoord(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function payloadFor(job: Pick<ReminderJob, "medicationId" | "medicationName" | "scheduledFor" | "group">, arm: StudyArm, backup: boolean): ReminderNotificationPayload {
  const trigger = backupTriggerTime(arm, job.group, job.scheduledFor);
  return {
    eventId: reminderEventId(job.medicationId, job.scheduledFor),
    medicationId: job.medicationId,
    medicationName: job.medicationName,
    scheduledFor: job.scheduledFor,
    group: job.group,
    deliveryType: trigger.deliveryType,
    backup,
    triggerAt: trigger.at,
  };
}

export function useNotificationEngine({ enabled, arm, snapshot }: EngineInputs): NotificationEngine {
  const [state, setState] = useState<NotificationEngineState>({ ready: false, pushGranted: false, jobs: [], lastTickAt: null });

  const jobsRef = useRef<Map<string, ReminderJob>>(new Map());
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const armRef = useRef(arm);
  armRef.current = arm;
  const adherenceCacheRef = useRef<{ value: number; fetchedAt: number } | null>(null);
  const lastSensorLogRef = useRef(0);
  const lastDailyCheckRef = useRef(0);
  const scheduleSignatureRef = useRef<string>("");
  const tickRef = useRef<() => Promise<void>>(async () => {});

  const publish = useCallback((nowMs: number) => {
    setState((s) => ({
      ...s,
      jobs: Array.from(jobsRef.current.entries()).map(([key, job]) => ({ key, ...job })),
      lastTickAt: nowMs,
    }));
  }, []);

  // Push setup + response listener ("I took it" / "Not now" on the notification).
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    configurePushService().then((granted) => {
      if (!cancelled) setState((s) => ({ ...s, ready: true, pushGranted: granted }));
    });

    const unsubscribe = addReminderResponseListener(async (payload, action, respondedAt) => {
      try {
        if (payload.backup) await logBackupDelivery(payload); // delivered by the OS while the app wasn't logging
        await logResponse(payload.eventId, action, respondedAt);
      } catch {
        // Logging is best-effort; the next tick re-syncs state from the event log.
      }
      const key = reminderJobKey(payload.medicationId, payload.scheduledFor);
      const job = jobsRef.current.get(key);
      if (job) {
        jobsRef.current.set(key, {
          ...job,
          status: "delivered",
          deliveredEventId: payload.eventId,
          confirmedAt: action === "acknowledged" ? respondedAt : job.confirmedAt,
        });
        publish(Date.now());
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [enabled, publish]);

  /** Plans OS backups and logs planned doses for today + tomorrow (both idempotent). */
  const syncSchedule = useCallback(async (medications: Medication[], events: ReminderEvent[], now: number) => {
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const horizonEnd = startOfToday.getTime() + 2 * DAY_MS;
    const occurrences = computeOccurrencesBetween(medications, startOfToday.getTime(), horizonEnd);
    const resolvedIds = new Set(events.map((e) => e.id));
    const currentArm = armRef.current;

    await syncBackupNotifications(
      occurrences
        .filter((occ) => !resolvedIds.has(reminderEventId(occ.medicationId, occ.scheduledFor)))
        .map((occ) => ({
          jobKey: reminderJobKey(occ.medicationId, occ.scheduledFor),
          payload: payloadFor(occ, currentArm, true),
        }))
    );

    // Scheduled-dose log: the adherence denominator (acknowledged / scheduled).
    // Runs detached so a slow or absent connection never delays reminder delivery;
    // the writes stay queued in the Firebase SDK until the connection returns.
    void (async () => {
      const plannedIds = new Set<string>();
      for (const occ of occurrences) {
        const id = reminderEventId(occ.medicationId, occ.scheduledFor);
        plannedIds.add(id);
        await logScheduledDose({ id, medicationId: occ.medicationId, medicationName: occ.medicationName, medicineGroup: occ.group, scheduledFor: occ.scheduledFor });
      }
      // Drop future planned doses whose medicine was removed or whose time changed.
      const future = await readScheduledDosesBetween(now, horizonEnd);
      for (const dose of future) {
        if (!plannedIds.has(dose.id)) await removeScheduledDose(dose.id);
      }
    })().catch(() => {});
  }, []);

  useEffect(() => {
    if (!enabled) {
      jobsRef.current = new Map();
      scheduleSignatureRef.current = "";
      return;
    }
    let cancelled = false;
    let running = false;

    async function tick() {
      if (running) return;
      running = true;
      try {
        await runTick();
      } catch {
        // A failed tick (e.g. offline Firebase) is retried on the next interval.
      } finally {
        running = false;
      }
    }

    async function runTick() {
      const now = new Date();
      const nowMs = now.getTime();
      const currentArm = armRef.current;
      // One line per tick in logcat: scripts/measure-device.sh counts these to show
      // whether the engine keeps running after the app goes to the background.
      console.log(`ENGINE_TICK ${nowMs}`);
      void flushOutbox(); // upload any records saved while offline (never blocks the tick)

      // Medicines and home are on the device; the event log is in Firebase. If Firebase is
      // unreachable the tick carries on with the in-memory job state instead of stalling,
      // so reminders never depend on the network (Ch.III J: local notifications).
      const [medications, home, events] = await Promise.all([
        getMedications(),
        getHomeCoordinate(),
        readRecentReminderEvents(2 * DAY_MS).catch((): ReminderEvent[] => []),
      ]);
      if (cancelled) return;
      const eventsById = new Map(events.map((e) => [e.id, e]));

      // Re-plan backups + planned doses when medicines, version, or the day changes.
      const signature = `${currentArm}|${new Date(nowMs).toDateString()}|${JSON.stringify(medications)}`;
      if (signature !== scheduleSignatureRef.current) {
        try {
          await syncSchedule(medications, events, nowMs);
          scheduleSignatureRef.current = signature;
        } catch {
          // Offline: retried on the next tick; delivery below does not depend on it.
        }
      }

      jobsRef.current = reconcileJobs(medications, jobsRef.current, now);
      for (const [key, job] of jobsRef.current) {
        if (nowMs - job.scheduledFor > STALE_JOB_MS) {
          jobsRef.current.delete(key);
          continue;
        }
        // Restore state from the event log (e.g. after an app restart).
        const event = eventsById.get(reminderEventId(job.medicationId, job.scheduledFor));
        if (event) {
          job.status = "delivered";
          job.deliveredEventId = event.id;
          if (event.status === "acknowledged") job.confirmedAt = event.respondedAt ?? nowMs;
        }
      }

      const cache = adherenceCacheRef.current;
      let recentAdherenceRate: number;
      if (cache && nowMs - cache.fetchedAt < ADHERENCE_RATE_CACHE_TTL_MS) {
        recentAdherenceRate = cache.value;
      } else {
        // Offline: keep the last known rate (or the 0.8 prior) rather than stalling the tick.
        recentAdherenceRate = await getRecentAdherenceRate(nowMs).catch(() => cache?.value ?? 0.8);
        adherenceCacheRef.current = { value: recentAdherenceRate, fetchedAt: nowMs };
      }
      if (cancelled) return;

      const sensing = currentArm === "context-aware";
      const detect = () => detectContext(snapshotRef.current, home, recentAdherenceRate, now);

      for (const [key, job] of jobsRef.current) {
        if (job.status !== "pending" || job.confirmedAt !== null) continue;

        const trigger = backupTriggerTime(currentArm, job.group, job.scheduledFor);

        // 1. The delivery time has passed: the OS backup delivered it (log it),
        //    or -- if no backup was ever scheduled -- deliver it now.
        if (nowMs >= trigger.at) {
          const osDelivered = await backupHasFired(key, nowMs);
          let context: ReminderEvent["contextAtDelivery"] = null;
          if (sensing && nowMs - trigger.at < LIVE_CONTEXT_GRACE_MS) {
            const detected = detect();
            const evaluation = evaluateContext(detected.context);
            context = toLoggedContext(detected.context, evaluation);
          }
          const eventId = await logDelivery({
            medicationId: job.medicationId,
            medicationName: job.medicationName,
            medicineGroup: job.group,
            scheduledFor: job.scheduledFor,
            deliveredAt: osDelivered ? trigger.at : nowMs,
            deliveryType: trigger.deliveryType,
            contextAtDelivery: context,
          });
          if (isDelayEligible(currentArm, job.group)) {
            await logContextDecision({
              timestamp: osDelivered ? trigger.at : nowMs,
              eventId: reminderEventId(job.medicationId, job.scheduledFor),
              medicationId: job.medicationId,
              medicineGroup: job.group,
              scheduledFor: job.scheduledFor,
              minutesSinceScheduled: Math.round(((osDelivered ? trigger.at : nowMs) - job.scheduledFor) / 60000),
              locationHome: context?.locationHome ?? null,
              activity: context?.activity ?? null,
              activityProbability: null,
              classifierProbability: context?.classifierProbability ?? null,
              classifierFavorable: context ? context.classifierProbability >= 0.7 : null,
              ruleFavorable: context?.ruleFavorable ?? null,
              decision: "fallback",
            }).catch(() => {});
          }
          if (!osDelivered) await presentReminderNotification(payloadFor(job, currentArm, false));
          job.status = "delivered";
          job.deliveredEventId = eventId;
          continue;
        }

        // 2. Still inside the Group C delay window (context-aware only): re-evaluate every 5 minutes.
        if (!isDelayEligible(currentArm, job.group) || !shouldReEvaluate(job.lastEvaluatedAt, nowMs)) continue;
        job.lastEvaluatedAt = nowMs;
        const detected = detect();
        const evaluated: { value: ContextEvaluation | null } = { value: null };
        const plan = planDelivery({
          arm: currentArm,
          group: job.group,
          scheduledFor: job.scheduledFor,
          now: nowMs,
          contextFavorable: () => {
            evaluated.value = evaluateContext(detected.context);
            return evaluated.value.favorable;
          },
        });
        const evaluation = evaluated.value;
        // Every Group C check is logged, delivered or not: the RF-vs-rule comparison in real use (RQ2).
        // The fallback itself is logged by the delivery branch above when the window expires.
        if (evaluation && !(plan.action === "deliver" && plan.deliveryType === "fallback")) {
          await logContextDecision({
            timestamp: nowMs,
            eventId: reminderEventId(job.medicationId, job.scheduledFor),
            medicationId: job.medicationId,
            medicineGroup: job.group,
            scheduledFor: job.scheduledFor,
            minutesSinceScheduled: Math.round((nowMs - job.scheduledFor) / 60000),
            locationHome: detected.context.locationHome,
            activity: detected.context.activity,
            activityProbability: detected.activityProbability,
            classifierProbability: evaluation.classifierProbability,
            classifierFavorable: evaluation.classifierProbability >= 0.7,
            ruleFavorable: evaluation.ruleFavorable,
            decision: plan.action === "deliver" ? "deliver" : "delay",
          }).catch(() => {});
        }
        if (plan.action !== "deliver" || plan.deliveryType !== "context-appropriate" || !evaluation) continue;

        await cancelBackupNotification(key);
        const eventId = await logDelivery({
          medicationId: job.medicationId,
          medicationName: job.medicationName,
          medicineGroup: job.group,
          scheduledFor: job.scheduledFor,
          deliveredAt: nowMs,
          deliveryType: "context-appropriate",
          contextAtDelivery: toLoggedContext(detected.context, evaluation),
        });
        if (cancelled) return;
        await presentReminderNotification(payloadFor(job, currentArm, false));
        job.status = "delivered";
        job.deliveredEventId = eventId;
      }

      // Sensor log every ~5 minutes -- context-aware version only (Ch.III D.2).
      if (sensing && nowMs - lastSensorLogRef.current >= SENSOR_LOG_INTERVAL_MS) {
        const detected = detect();
        const coords = snapshotRef.current.coords;
        await logSensorSample({
          timestamp: nowMs,
          latitude: coords ? roundCoord(coords.latitude) : null,
          longitude: coords ? roundCoord(coords.longitude) : null,
          locationHome: detected.context.locationHome,
          activity: detected.context.activity,
          activityProbability: detected.activityProbability,
          hourOfDay: now.getHours(),
          dayOfWeek: now.getDay(),
        });
        lastSensorLogRef.current = nowMs;
      }

      // End-of-day adherence (Ch.III B.1 step 5).
      if (nowMs - lastDailyCheckRef.current >= DAILY_ADHERENCE_CHECK_MS) {
        await recordDailyAdherenceIfDue(now).catch(() => {});
        lastDailyCheckRef.current = nowMs;
      }

      if (!cancelled) publish(nowMs);
    }

    tickRef.current = tick;
    tick();
    const interval = setInterval(tick, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [enabled, arm, publish, syncSchedule]);

  const confirmDose = useCallback(async (jobKey: string) => {
    const job = jobsRef.current.get(jobKey);
    if (!job || job.confirmedAt !== null) return;
    const confirmedAt = Date.now();
    jobsRef.current.set(jobKey, { ...job, confirmedAt, status: "delivered", deliveredEventId: reminderEventId(job.medicationId, job.scheduledFor) });
    publish(confirmedAt);
    await cancelBackupNotification(jobKey);
    await confirmDoseInApp({ medicationId: job.medicationId, medicationName: job.medicationName, medicineGroup: job.group, scheduledFor: job.scheduledFor }, confirmedAt);
    adherenceCacheRef.current = null;
  }, [publish]);

  const refreshSchedule = useCallback(() => {
    scheduleSignatureRef.current = "";
    tickRef.current();
  }, []);

  return useMemo(() => ({ ...state, confirmDose, refreshSchedule }), [state, confirmDose, refreshSchedule]);
}

function toLoggedContext(context: { locationHome: boolean; activity: string }, evaluation: ContextEvaluation): NonNullable<ReminderEvent["contextAtDelivery"]> {
  return {
    locationHome: context.locationHome,
    activity: context.activity,
    ruleFavorable: evaluation.ruleFavorable,
    classifierProbability: evaluation.classifierProbability,
  };
}

export type { Coordinate };
// Re-exported so callers/tests can key job lookups the same way the engine does.
export { reminderJobKey };
