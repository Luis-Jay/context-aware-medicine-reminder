import { useEffect, useRef, useState } from "react";
import { getMedications } from "../services/medications";
import { getHomeCoordinate } from "../services/home";
import { useLocation, useAccelerometerWindow } from "../services/sensors";
import { ReminderJob, reminderJobKey } from "./types";
import { reconcileJobs } from "./scheduledReminderModule";
import { detectContext } from "./contextDetectionModule";
import { evaluateContext } from "./contextEvaluationModule";
import { shouldReEvaluate } from "./adaptiveDelayModule";
import { shouldForceFallbackDelivery } from "./fallbackNotificationModule";
import { shouldSendDepartureFollowUp } from "./departureFollowUpModule";
import { logDelivery, logResponse, getRecentAdherenceRate } from "./confirmationLoggingModule";
import {
  configurePushService,
  presentReminderNotification,
  presentDepartureFollowUpNotification,
  addReminderResponseListener,
  ReminderNotificationPayload,
} from "./pushService";

/**
 * notificationEngine.ts -- orchestrates the six modules described in
 * Thesis Ch.III Section G into a single running pipeline: Scheduled
 * Reminder -> Context Detection -> Context Evaluation -> Adaptive
 * Delay / Fallback -> (push delivery) -> Confirmation Logging.
 *
 * This is a FOREGROUND, in-app poller (setInterval while the engine hook
 * is mounted), not a native background task. Expo Go / the managed
 * workflow used for this prototype doesn't support the persistent
 * background execution a production deployment would need for
 * out-of-app reminder delivery -- this mirrors the platform-API
 * limitation already noted in Ch.I Scope and Limitations (item 3). For
 * the controlled testing environment in Ch.III Section J, where
 * participants are asked to keep the phone on them, a foreground/recently
 * backgrounded engine is sufficient to exercise the full decision
 * pipeline and produce real adherence/response-time data.
 */

const POLL_INTERVAL_MS = 15_000;
const ADHERENCE_RATE_CACHE_TTL_MS = 5 * 60 * 1000;
const STALE_JOB_MS = 24 * 60 * 60 * 1000;

export interface EngineJobView extends ReminderJob {
  key: string;
}

export interface NotificationEngineState {
  ready: boolean;
  pushGranted: boolean;
  jobs: EngineJobView[];
  lastTickAt: number | null;
}

export function useNotificationEngine(): NotificationEngineState {
  const location = useLocation();
  const accel = useAccelerometerWindow();

  const [state, setState] = useState<NotificationEngineState>({
    ready: false,
    pushGranted: false,
    jobs: [],
    lastTickAt: null,
  });

  const jobsRef = useRef<Map<string, ReminderJob>>(new Map());
  const adherenceCacheRef = useRef<{ value: number; fetchedAt: number } | null>(null);
  const wasHomeRef = useRef<boolean | null>(null);
  const snapshotRef = useRef({ coords: location.coords, accelFeatures: accel.features });
  snapshotRef.current = { coords: location.coords, accelFeatures: accel.features };

  // One-time setup: push permissions + response listener.
  useEffect(() => {
    let cancelled = false;
    configurePushService().then((granted) => {
      if (!cancelled) setState((s) => ({ ...s, ready: true, pushGranted: granted }));
    });

    const unsubscribe = addReminderResponseListener((payload: ReminderNotificationPayload, action) => {
      logResponse(payload.eventId, action).catch(() => {});
      for (const [key, job] of jobsRef.current) {
        if (job.deliveredEventId === payload.eventId) {
          jobsRef.current.set(key, { ...job, confirmedAt: Date.now() });
          break;
        }
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // Recurring pipeline tick.
  useEffect(() => {
    let cancelled = false;

    async function tick() {
      const now = new Date();
      const nowMs = now.getTime();

      const [medications, home] = await Promise.all([getMedications(), getHomeCoordinate()]);
      if (cancelled) return;

      jobsRef.current = reconcileJobs(medications, jobsRef.current, now);

      // Drop stale delivered jobs so the map doesn't grow unbounded across days.
      for (const [key, job] of jobsRef.current) {
        if (nowMs - job.scheduledFor > STALE_JOB_MS) jobsRef.current.delete(key);
      }

      const cache = adherenceCacheRef.current;
      let recentAdherenceRate: number;
      if (cache && nowMs - cache.fetchedAt < ADHERENCE_RATE_CACHE_TTL_MS) {
        recentAdherenceRate = cache.value;
      } else {
        recentAdherenceRate = await getRecentAdherenceRate();
        adherenceCacheRef.current = { value: recentAdherenceRate, fetchedAt: nowMs };
      }
      if (cancelled) return;

      for (const [key, job] of jobsRef.current) {
        if (job.status !== "pending") continue;
        if (!shouldReEvaluate(job.lastEvaluatedAt, nowMs)) continue;

        const { context } = detectContext(snapshotRef.current, home, recentAdherenceRate, now);
        const evaluation = evaluateContext(context);
        const forceFallback = shouldForceFallbackDelivery(job.scheduledFor, nowMs);

        job.lastEvaluatedAt = nowMs;

        if (!evaluation.favorable && !forceFallback) {
          continue; // wait for the next 5-minute re-evaluation window
        }

        const deliveryType: "context-appropriate" | "fallback" = evaluation.favorable ? "context-appropriate" : "fallback";
        const eventId = await logDelivery({
          medicationId: job.medicationId,
          medicationName: job.medicationName,
          scheduledFor: job.scheduledFor,
          deliveredAt: nowMs,
          deliveryType,
          contextAtDelivery: {
            locationHome: context.locationHome,
            activity: context.activity,
            ruleFavorable: evaluation.ruleFavorable,
            classifierProbability: evaluation.classifierProbability,
          },
        });
        if (cancelled) return;

        await presentReminderNotification({ eventId, medicationId: job.medicationId, medicationName: job.medicationName });

        job.status = "delivered";
        job.deliveredEventId = eventId;
        jobsRef.current.set(key, job);
      }

      // Departure follow-up: catch doses delivered but never confirmed before the user leaves home.
      const { context: currentContext } = detectContext(snapshotRef.current, home, recentAdherenceRate, now);
      const isHome = currentContext.locationHome;
      for (const [key, job] of jobsRef.current) {
        if (!shouldSendDepartureFollowUp(job, wasHomeRef.current, isHome)) continue;
        await presentDepartureFollowUpNotification({
          eventId: job.deliveredEventId as string,
          medicationId: job.medicationId,
          medicationName: job.medicationName,
        });
        jobsRef.current.set(key, { ...job, departureFollowUpSentAt: nowMs });
        if (cancelled) return;
      }
      wasHomeRef.current = isHome;

      if (!cancelled) {
        setState((s) => ({
          ...s,
          jobs: Array.from(jobsRef.current.entries()).map(([key, job]) => ({ key, ...job })),
          lastTickAt: nowMs,
        }));
      }
    }

    tick();
    const interval = setInterval(tick, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  return state;
}

// Re-exported so callers/tests can key job lookups the same way the engine does.
export { reminderJobKey };
