import { initializeApp, FirebaseApp } from "firebase/app";
import { getDatabase, ref, push, set, query, limitToLast, get, Database } from "firebase/database";

/**
 * Realtime Database only -- no messaging/push code here. firebase/messaging
 * (the JS SDK's push module) does not work in React Native at all (it
 * depends on browser Notification/service-worker APIs); the notification
 * subsystem phase will pick between expo-notifications and
 * @react-native-firebase/messaging instead. See plan doc for details.
 */

const REQUIRED_KEYS = [
  "EXPO_PUBLIC_FIREBASE_API_KEY",
  "EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN",
  "EXPO_PUBLIC_FIREBASE_DATABASE_URL",
  "EXPO_PUBLIC_FIREBASE_PROJECT_ID",
  "EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET",
  "EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID",
  "EXPO_PUBLIC_FIREBASE_APP_ID",
] as const;

function getEnv(key: string): string | undefined {
  return process.env[key];
}

export function isFirebaseConfigured(): boolean {
  return REQUIRED_KEYS.every((k) => !!getEnv(k));
}

export function getMaskedEnvStatus(): { key: string; set: boolean; hint: string }[] {
  return REQUIRED_KEYS.map((key) => {
    const value = getEnv(key);
    return { key, set: !!value, hint: value ? `...${value.slice(-4)}` : "(not set)" };
  });
}

let cachedApp: FirebaseApp | null = null;
let cachedDb: Database | null = null;

function getFirebase(): { app: FirebaseApp; db: Database } | null {
  if (!isFirebaseConfigured()) return null;
  if (!cachedApp || !cachedDb) {
    cachedApp = initializeApp({
      apiKey: getEnv("EXPO_PUBLIC_FIREBASE_API_KEY"),
      authDomain: getEnv("EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN"),
      databaseURL: getEnv("EXPO_PUBLIC_FIREBASE_DATABASE_URL"),
      projectId: getEnv("EXPO_PUBLIC_FIREBASE_PROJECT_ID"),
      storageBucket: getEnv("EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET"),
      messagingSenderId: getEnv("EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID"),
      appId: getEnv("EXPO_PUBLIC_FIREBASE_APP_ID"),
    });
    cachedDb = getDatabase(cachedApp);
  }
  return { app: cachedApp, db: cachedDb };
}

export interface DebugEvent {
  timestamp: number;
  locationHome: boolean;
  activity: string;
  activityProbability: number;
  ruleFavorable: boolean;
  classifierProbability: number;
  sendReminder: boolean;
}

// Used only when Firebase isn't configured yet, so the rest of the shell
// stays fully testable before the user creates a Firebase project.
const mockEvents: DebugEvent[] = [];

export async function writeDebugEvent(event: DebugEvent): Promise<void> {
  const fb = getFirebase();
  if (!fb) {
    mockEvents.unshift(event);
    mockEvents.splice(20);
    return;
  }
  await push(ref(fb.db, "debugEvents"), event);
}

export async function readRecentDebugEvents(count = 10): Promise<DebugEvent[]> {
  const fb = getFirebase();
  if (!fb) {
    return mockEvents.slice(0, count);
  }
  const snapshot = await get(query(ref(fb.db, "debugEvents"), limitToLast(count)));
  if (!snapshot.exists()) return [];
  const value = snapshot.val() as Record<string, DebugEvent>;
  return Object.values(value).reverse();
}

/**
 * One row per delivered reminder, matching the Confirmation Logging Module
 * in Thesis Ch.III Section G: delivery timestamp, context state at
 * delivery, delivery type (context-appropriate vs. fallback), and the
 * user's eventual response with computed response time.
 */
export interface ReminderEvent {
  id: string;
  medicationId: string;
  medicationName: string;
  scheduledFor: number; // epoch ms the dose was due
  deliveredAt: number; // epoch ms the notification was actually shown
  deliveryType: "context-appropriate" | "fallback";
  contextAtDelivery: {
    locationHome: boolean;
    activity: string;
    ruleFavorable: boolean;
    classifierProbability: number;
  };
  status: "delivered" | "acknowledged" | "dismissed";
  respondedAt: number | null;
  responseTimeMs: number | null;
}

const mockReminderEvents = new Map<string, ReminderEvent>();

function reminderEventRef(fb: { db: Database }, id: string) {
  return ref(fb.db, `reminderEvents/${id}`);
}

/** Records a reminder as delivered. Returns the event id used for later response logging. */
export async function logReminderDelivered(
  event: Omit<ReminderEvent, "id" | "status" | "respondedAt" | "responseTimeMs">
): Promise<string> {
  const id = `${event.medicationId}-${event.scheduledFor}`;
  const full: ReminderEvent = { ...event, id, status: "delivered", respondedAt: null, responseTimeMs: null };
  const fb = getFirebase();
  if (!fb) {
    mockReminderEvents.set(id, full);
    return id;
  }
  await set(reminderEventRef(fb, id), full);
  return id;
}

/** Records the user's acknowledgment or dismissal of a previously delivered reminder. */
export async function logReminderResponse(
  id: string,
  status: "acknowledged" | "dismissed",
  respondedAt: number
): Promise<void> {
  const fb = getFirebase();
  if (!fb) {
    const existing = mockReminderEvents.get(id);
    if (!existing) return;
    mockReminderEvents.set(id, {
      ...existing,
      status,
      respondedAt,
      responseTimeMs: respondedAt - existing.deliveredAt,
    });
    return;
  }
  const snapshot = await get(reminderEventRef(fb, id));
  if (!snapshot.exists()) return;
  const existing = snapshot.val() as ReminderEvent;
  await set(reminderEventRef(fb, id), {
    ...existing,
    status,
    respondedAt,
    responseTimeMs: respondedAt - existing.deliveredAt,
  });
}

/** Reminder events delivered within the last `windowMs` (default 24h), newest first. */
export async function readRecentReminderEvents(windowMs = 24 * 60 * 60 * 1000): Promise<ReminderEvent[]> {
  const cutoff = Date.now() - windowMs;
  const fb = getFirebase();
  let events: ReminderEvent[];
  if (!fb) {
    events = Array.from(mockReminderEvents.values());
  } else {
    const snapshot = await get(ref(fb.db, "reminderEvents"));
    events = snapshot.exists() ? Object.values(snapshot.val() as Record<string, ReminderEvent>) : [];
  }
  return events.filter((e) => e.deliveredAt >= cutoff).sort((a, b) => b.deliveredAt - a.deliveredAt);
}

/**
 * Daily adherence rate per Ch.III Section F.A: acknowledged / delivered,
 * restricted to reminders delivered in the past `windowMs`. Falls back to
 * an optimistic 0.8 prior when there is no history yet, so the very first
 * predictions of a fresh install aren't starved by a hard 0.
 */
export async function computeRecentAdherenceRate(windowMs = 24 * 60 * 60 * 1000): Promise<number> {
  const events = await readRecentReminderEvents(windowMs);
  const resolved = events.filter((e) => e.status !== "delivered");
  if (resolved.length === 0) return 0.8;
  const acknowledged = resolved.filter((e) => e.status === "acknowledged").length;
  return acknowledged / resolved.length;
}
