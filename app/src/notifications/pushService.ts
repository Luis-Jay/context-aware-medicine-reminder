import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { DeliveryType } from "../services/firebase";
import type { MedicineGroup } from "../study/medicineCatalog";

/**
 * Wrapper around expo-notifications for LOCAL notification delivery. Thesis
 * Ch.III describes Firebase Cloud Messaging; because the delivery decision is
 * made on-device, local notifications are the transport here (see the paper
 * changes noted in the README).
 *
 * Two delivery paths:
 *   1. In-app: the notification engine presents a reminder immediately once
 *      its decision logic says so (presentReminderNotification).
 *   2. OS backup: every upcoming dose also has an OS-scheduled notification
 *      (syncBackupNotifications) so a reminder still fires when the app is
 *      closed or suspended -- at the scheduled time for never-delayed
 *      reminders, and at the end of the 30-minute window (fallback) for
 *      delay-eligible ones. The engine cancels the backup when it delivers
 *      in-app, so a dose is never reminded twice.
 *
 * Every reminder plays the default sound (Ch.III H "Audio Reminders").
 */

export const TAKEN_ACTION = "TAKEN";
export const DISMISS_ACTION = "DISMISS";
const REMINDER_CATEGORY = "medication-reminder";
const ANDROID_CHANNEL = "medication-reminders";
const BACKUP_PREFIX = "backup-";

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

  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL, {
      name: "Medication reminders",
      importance: Notifications.AndroidImportance.HIGH,
      sound: "default",
      vibrationPattern: [0, 400, 200, 400],
    });
  }

  const existing = await Notifications.getPermissionsAsync();
  let granted = existing.granted;
  if (!granted) {
    const requested = await Notifications.requestPermissionsAsync();
    granted = requested.granted;
  }

  // Plain-language action labels (Ch.III H "Clear Text Labels"); confirming
  // from the notification is a single tap (<= 2 interactions).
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

export async function getNotificationPermissionGranted(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).granted;
}

export interface ReminderNotificationPayload extends Record<string, unknown> {
  eventId: string;
  medicationId: string;
  medicationName: string;
  scheduledFor: number;
  group: MedicineGroup;
  deliveryType: DeliveryType;
  /** True for OS-scheduled backups (delivery is logged retroactively by the engine). */
  backup: boolean;
  /** Epoch ms the backup was scheduled to fire. */
  triggerAt: number;
}

function reminderContent(payload: ReminderNotificationPayload): Notifications.NotificationContentInput {
  return {
    title: "Medication reminder",
    body: `Time to take ${payload.medicationName}.`,
    sound: "default",
    categoryIdentifier: REMINDER_CATEGORY,
    data: payload,
  };
}

/** Presents a reminder notification immediately (audio + visual). */
export async function presentReminderNotification(payload: ReminderNotificationPayload): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: reminderContent(payload),
    trigger: Platform.OS === "android" ? { channelId: ANDROID_CHANNEL } : null,
  });
}

export function backupIdentifier(jobKey: string): string {
  return `${BACKUP_PREFIX}${jobKey}`;
}

// Which backups were handed to the OS (jobKey -> trigger time), persisted so
// the engine can tell after a restart whether a passed backup actually fired.
const BACKUP_LEDGER_KEY = "medreminder.backupLedger";
let backupLedger: Record<string, number> | null = null;

async function loadLedger(): Promise<Record<string, number>> {
  if (backupLedger) return backupLedger;
  try {
    const raw = await AsyncStorage.getItem(BACKUP_LEDGER_KEY);
    backupLedger = raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    backupLedger = {};
  }
  return backupLedger;
}

async function saveLedger(ledger: Record<string, number>): Promise<void> {
  backupLedger = ledger;
  await AsyncStorage.setItem(BACKUP_LEDGER_KEY, JSON.stringify(ledger)).catch(() => {});
}

/** Whether the OS was given a backup for this dose that is due to have fired by `now`. */
export async function backupHasFired(jobKey: string, now = Date.now()): Promise<boolean> {
  const at = (await loadLedger())[jobKey];
  return at !== undefined && at <= now;
}

/**
 * Replaces all OS-scheduled backup reminders with `backups`. Entries whose
 * trigger time has already passed are skipped (and keep their ledger entry
 * if they were scheduled earlier, so their delivery can still be logged).
 */
export async function syncBackupNotifications(backups: { jobKey: string; payload: ReminderNotificationPayload }[]): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((n) => n.identifier.startsWith(BACKUP_PREFIX))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier))
  );
  const now = Date.now();
  const previous = await loadLedger();
  const ledger: Record<string, number> = {};
  // Keep entries for backups that already fired within the last 2 days.
  for (const [key, at] of Object.entries(previous)) {
    if (at <= now && now - at < 2 * 24 * 60 * 60 * 1000) ledger[key] = at;
  }
  for (const { jobKey, payload } of backups) {
    if (payload.triggerAt <= now) continue;
    ledger[jobKey] = payload.triggerAt;
    await Notifications.scheduleNotificationAsync({
      identifier: backupIdentifier(jobKey),
      content: reminderContent(payload),
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(payload.triggerAt),
        ...(Platform.OS === "android" ? { channelId: ANDROID_CHANNEL } : {}),
      },
    });
  }
  await saveLedger(ledger);
}

export async function cancelBackupNotification(jobKey: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(backupIdentifier(jobKey)).catch(() => {});
  const ledger = { ...(await loadLedger()) };
  delete ledger[jobKey];
  await saveLedger(ledger);
}

/** Withdrawal (Ch.III J): cancel every scheduled reminder and clear shown ones. */
export async function cancelAllReminderNotifications(): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  await Notifications.dismissAllNotificationsAsync().catch(() => {});
  await saveLedger({});
}

export type ReminderResponseAction = "acknowledged" | "dismissed";

/** Maps an expo-notifications response to acknowledged/dismissed. Tapping the notification body counts as acknowledgment. */
export function classifyResponse(response: Notifications.NotificationResponse): ReminderResponseAction {
  return response.actionIdentifier === DISMISS_ACTION ? "dismissed" : "acknowledged";
}

export function addReminderResponseListener(
  handler: (payload: ReminderNotificationPayload, action: ReminderResponseAction, respondedAt: number) => void
): () => void {
  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data as unknown as ReminderNotificationPayload;
    if (!data?.eventId) return;
    handler(data, classifyResponse(response), Date.now());
  });
  // A response that launched the app from a killed state arrives before the
  // listener exists; pick it up once.
  // Cleared after handling so the same response isn't logged again on the next launch.
  try {
    const last = Notifications.getLastNotificationResponse();
    if (last) {
      const data = last.notification.request.content.data as unknown as ReminderNotificationPayload;
      if (data?.eventId) handler(data, classifyResponse(last), Date.now());
      Notifications.clearLastNotificationResponse();
    }
  } catch {
    // Not available on this platform/runtime; live responses still arrive via the listener.
  }
  return () => sub.remove();
}
