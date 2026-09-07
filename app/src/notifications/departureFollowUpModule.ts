import { ReminderJob } from "./types";

/**
 * Departure Follow-Up Module. Not one of the original six Ch.III pipeline
 * modules -- a targeted extension: if a dose was delivered but never
 * confirmed (no acknowledged/dismissed response), and the user then
 * leaves the home geofence, send one follow-up reminder so a forgotten
 * dose doesn't get left behind. Fires on the home -> away transition
 * specifically (via wasHome/isHome), not merely "is currently away", so
 * it doesn't repeat every tick while out, and at most once per job.
 */
export function shouldSendDepartureFollowUp(
  job: ReminderJob,
  wasHome: boolean | null,
  isHome: boolean
): boolean {
  if (job.status !== "delivered") return false;
  if (job.deliveredEventId === null) return false;
  if (job.confirmedAt !== null) return false;
  if (job.departureFollowUpSentAt !== null) return false;
  return wasHome === true && isHome === false;
}
