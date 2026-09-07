import * as Notifications from "expo-notifications";

/**
 * Thin wrapper around expo-notifications, used for LOCAL notification
 * delivery only. Thesis Ch.III describes delivery via Firebase Cloud
 * Messaging, but the JS Firebase SDK's messaging module does not run in
 * React Native (see firebase.ts) and remote push additionally requires a
 * custom dev client, not Expo Go. Reminder timing and context evaluation
 * happen entirely on-device in notificationEngine.ts regardless of
 * transport, so local notifications are a faithful stand-in for the
 * "deliver a push notification" step of the Reminder Delivery module --
 * only the transport differs from the thesis's target architecture.
 */

export const TAKEN_ACTION = "TAKEN";
export const DISMISS_ACTION = "DISMISS";
const REMINDER_CATEGORY = "medication-reminder";

let configured = false;

export async function configurePushService(): Promise<boolean> {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });

  const existing = await Notifications.getPermissionsAsync();
  let granted = existing.granted;
  if (!granted) {
    const requested = await Notifications.requestPermissionsAsync();
    granted = requested.granted;
  }

  await Notifications.setNotificationCategoryAsync(REMINDER_CATEGORY, [
    { identifier: TAKEN_ACTION, buttonTitle: "I took it", options: { opensAppToForeground: false } },
    { identifier: DISMISS_ACTION, buttonTitle: "Not now", options: { opensAppToForeground: false, isDestructive: true } },
  ]);

  configured = true;
  return granted;
}

export function isPushServiceConfigured(): boolean {
  return configured;
}

export interface ReminderNotificationPayload extends Record<string, unknown> {
  eventId: string;
  medicationId: string;
  medicationName: string;
}

/** Presents a reminder notification immediately (audio + visual, per Ch.III Section H). */
export async function presentReminderNotification(payload: ReminderNotificationPayload): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "Medication reminder",
      body: `Time to take ${payload.medicationName}.`,
      sound: true,
      categoryIdentifier: REMINDER_CATEGORY,
      data: payload,
    },
    trigger: null,
  });
}

/** Presents a departure follow-up: fires when a delivered-but-unconfirmed dose's user leaves home. Reuses the same eventId/category as the original reminder so "I took it"/"Not now" still resolve the same logged event. */
export async function presentDepartureFollowUpNotification(payload: ReminderNotificationPayload): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "Don't forget your medicine",
      body: `You're leaving home — take ${payload.medicationName} with you if you haven't taken it yet.`,
      sound: true,
      categoryIdentifier: REMINDER_CATEGORY,
      data: payload,
    },
    trigger: null,
  });
}

export type ReminderResponseAction = "acknowledged" | "dismissed";

/** Maps an expo-notifications response to the engine's acknowledged/dismissed vocabulary. Tapping the notification body counts as acknowledgment. */
export function classifyResponse(response: Notifications.NotificationResponse): ReminderResponseAction {
  return response.actionIdentifier === DISMISS_ACTION ? "dismissed" : "acknowledged";
}

export function addReminderResponseListener(
  handler: (payload: ReminderNotificationPayload, action: ReminderResponseAction) => void
): () => void {
  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data as unknown as ReminderNotificationPayload;
    if (!data?.eventId) return;
    handler(data, classifyResponse(response));
  });
  return () => sub.remove();
}
