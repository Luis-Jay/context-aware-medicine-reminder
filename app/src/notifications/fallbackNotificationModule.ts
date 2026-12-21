import { hasExceededDelayWindow } from "./adaptiveDelayModule";

/**
 * Fallback Notification Module (Ch.III Section G.5). Overrides context
 * evaluation once the Adaptive Delay Module's maximum window has expired,
 * forcing delivery so a scheduled dose is never silently dropped. Fallback
 * deliveries are flagged in the adherence log (deliveryType: "fallback").
 * The decision itself is made in adaptiveDelayModule.planDelivery; when the
 * app is not running, the OS-level backup notification scheduled by
 * pushService fires at the end of the window instead.
 */
export function shouldForceFallbackDelivery(scheduledFor: number, now: number): boolean {
  return hasExceededDelayWindow(scheduledFor, now);
}
