/**
 * Adaptive Delay Module (Ch.III Section G.4). When the current context is
 * unfavorable, re-evaluation is deferred to a 5-minute cadence (rather
 * than every engine tick) up to a 30-minute maximum delay window, matching
 * the thesis's notification subsystem architecture.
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
