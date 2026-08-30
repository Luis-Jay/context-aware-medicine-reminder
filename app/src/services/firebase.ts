import { initializeApp, FirebaseApp } from "firebase/app";
import { getDatabase, ref, push, query, limitToLast, get, Database } from "firebase/database";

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
