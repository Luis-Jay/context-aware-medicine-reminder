import { hasExceededDelayWindow } from "./adaptiveDelayModule";

/**
 * Fallback Notification Module (Ch.III Section G.5). Overrides context
 * evaluation once the Adaptive Delay Module's maximum window has expired,
 * forcing delivery so a scheduled dose is never silently dropped. The
 * caller flags fallback deliveries distinctly in the adherence log
 * (deliveryType: "fallback") to separate them from context-appropriate
 * ones during RQ2/RQ3 analysis.
 */
export function shouldForceFallbackDelivery(scheduledFor: number, now: number): boolean {
  return hasExceededDelayWindow(scheduledFor, now);
}
