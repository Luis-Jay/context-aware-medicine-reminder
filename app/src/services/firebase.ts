import { initializeApp, getApps, getApp, FirebaseApp } from "firebase/app";
import { getDatabase, ref, push, set, update, query, limitToLast, get, Database } from "firebase/database";
import * as firebaseAuth from "firebase/auth";
import type { Auth, Persistence } from "firebase/auth";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { StudyArm } from "../study/types";
import type { MedicineGroup } from "../study/medicineCatalog";

/**
 * Firebase Realtime Database access for the study (Ch.III D.2, G.6, J).
 *
 * Layout (all participant data is keyed by the anonymous participant code,
 * never by name -- the typed name exists only inside the consent record):
 *
 *   allocations/{code}                         "context-aware" | "fixed-time"  (written by researchers)
 *   owners/{code}                              Firebase anonymous-auth uid of the phone that enrolled with this code
 *   consents/{code}                            e-consent record (Ch.III E)
 *   participants/{code}/profile                arm, enrolledAt, platform
 *   participants/{code}/reminderEvents/{id}    Confirmation Logging Module (both groups)
 *   participants/{code}/scheduledDoses/{id}    every due dose, for adherence = acknowledged / scheduled
 *   participants/{code}/dailyAdherence/{date}  end-of-day adherence rate (Ch.III B.1 step 5)
 *   participants/{code}/sensorLogs/{push}      ~5-min context samples (experimental group only)
 *   participants/{code}/withdrawal             withdrawal record + optional reason (Ch.III J)
 *   participants/{code}/medications/{id}       the participant's medicine list (added/removed times kept)
 *   participants/{code}/contextDecisions/{push} every Group C context check: RF + rule outputs, decision (RQ2)
 *
 * Access control: each phone signs in with Firebase Anonymous Auth (no
 * account or password for the participant; the uid is kept on the device).
 * At enrollment the phone claims its code by writing owners/{code} = uid, and
 * the security rules (app/database.rules.json) then let only that uid read or
 * write participants/{code}. Consent records are write-only for the app.
 *
 * When Firebase isn't configured (.env empty) everything falls back to an
 * in-memory store so the app stays fully testable during development.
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

// Expo inlines EXPO_PUBLIC_* values at build time ONLY for literal
// `process.env.EXPO_PUBLIC_…` reads; a computed `process.env[key]` stays empty
// in the bundle, so every value is read here by name.
const ENV: Record<string, string | undefined> = {
  EXPO_PUBLIC_FIREBASE_API_KEY: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  EXPO_PUBLIC_FIREBASE_DATABASE_URL: process.env.EXPO_PUBLIC_FIREBASE_DATABASE_URL,
  EXPO_PUBLIC_FIREBASE_PROJECT_ID: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  EXPO_PUBLIC_FIREBASE_APP_ID: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
  EXPO_PUBLIC_STUDY_ARM: process.env.EXPO_PUBLIC_STUDY_ARM,
};

function getEnv(key: string): string | undefined {
  return ENV[key];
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
let cachedAuth: Auth | null = null;
let signInPromise: Promise<string> | null = null;

// The React Native build of firebase/auth exports getReactNativePersistence,
// but TypeScript resolves the web typings, which omit it.
const getReactNativePersistence = (firebaseAuth as unknown as {
  getReactNativePersistence: (storage: typeof AsyncStorage) => Persistence;
}).getReactNativePersistence;

function init(): { db: Database; auth: Auth } | null {
  if (!isFirebaseConfigured()) return null;
  if (!cachedApp || !cachedDb || !cachedAuth) {
    // Reuse the existing app/auth after a development hot reload re-runs this module.
    cachedApp = getApps().length ? getApp() : initializeApp({
      apiKey: getEnv("EXPO_PUBLIC_FIREBASE_API_KEY"),
      authDomain: getEnv("EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN"),
      databaseURL: getEnv("EXPO_PUBLIC_FIREBASE_DATABASE_URL"),
      projectId: getEnv("EXPO_PUBLIC_FIREBASE_PROJECT_ID"),
      storageBucket: getEnv("EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET"),
      messagingSenderId: getEnv("EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID"),
      appId: getEnv("EXPO_PUBLIC_FIREBASE_APP_ID"),
    });
    // Persisted in AsyncStorage so the phone keeps the same uid (and thus
    // ownership of its participant code) across app restarts.
    try {
      cachedAuth = firebaseAuth.initializeAuth(cachedApp, { persistence: getReactNativePersistence(AsyncStorage) });
    } catch {
      cachedAuth = firebaseAuth.getAuth(cachedApp);
    }
    cachedDb = getDatabase(cachedApp);
  }
  return { db: cachedDb, auth: cachedAuth };
}

/** Signs this phone in anonymously (once) and resolves to its uid. */
async function ensureSignedIn(auth: Auth): Promise<string> {
  if (!signInPromise) {
    signInPromise = (async () => {
      await auth.authStateReady();
      if (auth.currentUser) return auth.currentUser.uid;
      const credential = await firebaseAuth.signInAnonymously(auth);
      return credential.user.uid;
    })().catch((error) => {
      signInPromise = null; // allow a retry, e.g. after the phone comes back online
      throw error;
    });
  }
  return signInPromise;
}

/**
 * Network calls must never block the reminder engine: without a working connection
 * (e.g. a hotspot with broken DNS) a Realtime Database read or write promise can stay
 * pending indefinitely, and the engine's tick would wait on it and skip every later
 * tick. Writes are bounded but stay queued in the SDK and sync when the connection
 * returns; reads that time out reject with FIREBASE_TIMEOUT so callers can fall back.
 */
const NETWORK_TIMEOUT_MS = 4000;

class FirebaseTimeoutError extends Error {
  constructor(what: string) {
    super(`FIREBASE_TIMEOUT: ${what}`);
  }
}

function withTimeout<T>(promise: Promise<T>, what: string, ms = NETWORK_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new FirebaseTimeoutError(what)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}


/** The database handle once this phone is signed in, or null in mock mode. */
async function getDb(): Promise<Database | null> {
  const handles = init();
  if (!handles) return null;
  await withTimeout(ensureSignedIn(handles.auth), "sign-in", 8000);
  return handles.db;
}

/** Firebase uid of this phone, or null in mock mode. Shown on the developer screens. */
export async function getAuthUid(): Promise<string | null> {
  const handles = init();
  return handles ? ensureSignedIn(handles.auth) : null;
}

// ---------------------------------------------------------------------------
// Active participant -- every study record is scoped to this code.
// ---------------------------------------------------------------------------

let activeCode = "UNENROLLED";
let activeArm: StudyArm = "context-aware";

export function setActiveParticipant(code: string, arm: StudyArm): void {
  activeCode = code;
  activeArm = arm;
}

function participantPath(sub: string): string {
  return `participants/${activeCode}/${sub}`;
}

/** In-memory stand-in for the Realtime Database, keyed by full path. */
const mockStore = new Map<string, unknown>();

// ---------------------------------------------------------------------------
// Offline outbox (Ch.III G.6: records "are queued on the device and
// synchronized when the connection returns").
//
// Every study write is first saved to the phone's own storage, then sent to
// Firebase, and removed from the outbox only once Firebase confirms it. The
// outbox survives the app being closed or the phone restarting, and is
// flushed in order on the next write, on each engine tick, and at start-up.
// The Firebase SDK's own offline queue lives only in memory, so without this a
// record made offline was lost if the app was closed before reconnecting.
// ---------------------------------------------------------------------------

const OUTBOX_KEY = "medreminder.outbox.v1";

interface OutboxItem {
  id: string;
  kind: "set" | "update";
  path: string;
  value: unknown;
  queuedAt: number;
}

let outbox: OutboxItem[] | null = null;
let outboxLock: Promise<unknown> = Promise.resolve();
let flushing: Promise<void> | null = null;

/** Runs `fn` after every earlier outbox mutation, so concurrent writes never lose items. */
function withOutboxLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = outboxLock.then(fn, fn);
  outboxLock = run.catch(() => {});
  return run;
}

async function loadOutbox(): Promise<OutboxItem[]> {
  if (outbox) return outbox;
  try {
    const raw = await AsyncStorage.getItem(OUTBOX_KEY);
    outbox = raw ? (JSON.parse(raw) as OutboxItem[]) : [];
  } catch {
    outbox = [];
  }
  return outbox;
}

async function saveOutbox(): Promise<void> {
  await AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox ?? [])).catch(() => {});
}

function enqueue(kind: OutboxItem["kind"], path: string, value: unknown): Promise<void> {
  return withOutboxLock(async () => {
    const items = await loadOutbox();
    items.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, kind, path, value, queuedAt: Date.now() });
    await saveOutbox();
  });
}

/** Number of records still waiting to reach Firebase (shown on the developer screen). */
export async function pendingOutboxCount(): Promise<number> {
  return (await loadOutbox()).length;
}

/**
 * Sends queued records to Firebase in order, removing each once confirmed.
 * Stops at the first record that times out or fails (offline) and leaves the
 * rest for the next attempt. Never throws.
 */
export function flushOutbox(): Promise<void> {
  if (!init()) return Promise.resolve();
  if (flushing) return flushing;
  flushing = (async () => {
    try {
      const db = await getDb();
      if (!db) return;
      for (;;) {
        const next = (await loadOutbox())[0];
        if (!next) return;
        const op = next.kind === "set" ? set(ref(db, next.path), next.value) : update(ref(db, next.path), next.value as object);
        op.catch(() => {});
        try {
          await withTimeout(op, `sync ${next.path}`);
        } catch (error) {
          // Permission errors will never succeed: drop the record rather than block the queue forever.
          if (String(error).toLowerCase().includes("permission")) {
            await withOutboxLock(async () => {
              outbox = (await loadOutbox()).filter((item) => item.id !== next.id);
              await saveOutbox();
            });
            continue;
          }
          return; // offline or slow: retry later, order preserved
        }
        await withOutboxLock(async () => {
          outbox = (await loadOutbox()).filter((item) => item.id !== next.id);
          await saveOutbox();
        });
      }
    } catch {
      // Not signed in yet / offline: retry on the next flush.
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

async function writeAt(path: string, value: unknown): Promise<void> {
  if (!init()) {
    mockStore.set(path, value);
    return;
  }
  await enqueue("set", path, value);
  void flushOutbox(); // upload in the background; the record is already safe on the phone
}

async function updateAt(path: string, value: object): Promise<void> {
  if (!init()) {
    mockStore.set(path, { ...((mockStore.get(path) as object | undefined) ?? {}), ...value });
    return;
  }
  await enqueue("update", path, value);
  void flushOutbox();
}

async function pushAt(path: string, value: unknown): Promise<void> {
  const handles = init();
  if (!handles) {
    mockStore.set(`${path}/${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, value);
    return;
  }
  // The push key is generated on the device (no network), so a retried write lands on the same record.
  const key = push(ref(handles.db, path)).key;
  await writeAt(`${path}/${key}`, value);
}

async function readAt<T>(path: string): Promise<T | null> {
  const db = await getDb();
  if (!db) return (mockStore.get(path) as T | undefined) ?? null;
  const snapshot = await withTimeout(get(ref(db, path)), `read ${path}`);
  return snapshot.exists() ? (snapshot.val() as T) : null;
}

async function readChildren<T>(path: string): Promise<T[]> {
  const db = await getDb();
  if (!db) {
    const prefix = `${path}/`;
    return Array.from(mockStore.entries())
      .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes("/"))
      .map(([, v]) => v as T);
  }
  const snapshot = await withTimeout(get(ref(db, path)), `read ${path}`);
  return snapshot.exists() ? Object.values(snapshot.val() as Record<string, T>) : [];
}

// ---------------------------------------------------------------------------
// Enrollment: allocation, consent, profile, withdrawal
// ---------------------------------------------------------------------------

/**
 * Looks up the randomized group for a participant code. The researchers
 * write allocations/{code} from the block-randomized list produced by
 * scripts/generate-allocations.js (48 + 48, Ch.III E). Returns null if the
 * code is unknown. Without Firebase (development), EXPO_PUBLIC_STUDY_ARM
 * picks the arm, defaulting to the context-aware version.
 */
export async function lookupAllocation(code: string): Promise<StudyArm | null> {
  const db = await getDb();
  if (!db) {
    const forced = getEnv("EXPO_PUBLIC_STUDY_ARM");
    return forced === "fixed-time" ? "fixed-time" : "context-aware";
  }
  let value: string | null;
  try {
    value = await readAt<string>(`allocations/${code}`);
  } catch (error) {
    // The rules hide the allocation of a code another phone has already claimed.
    if (String(error).includes("PERMISSION_DENIED") || String(error).toLowerCase().includes("permission denied")) {
      throw new Error("CODE_ALREADY_USED");
    }
    throw error;
  }
  return value === "context-aware" || value === "fixed-time" ? value : null;
}

export interface ConsentRecord {
  participantCode: string;
  typedName: string;
  consentVersion: string;
  consentedAt: number;
  comprehensionAttempts: number;
}

/**
 * Claims a participant code for this phone (owners/{code} = uid). Must run
 * before any other participant write: the security rules only accept writes
 * to consents/{code} and participants/{code} from the claiming uid. Claiming
 * again from the same phone is a no-op; a code claimed by another phone is
 * rejected with CODE_ALREADY_USED.
 */
export async function claimParticipantCode(code: string): Promise<void> {
  const handles = init();
  if (!handles) return;
  const uid = await ensureSignedIn(handles.auth);
  try {
    await set(ref(handles.db, `owners/${code}`), uid);
  } catch (error) {
    throw new Error(`CODE_ALREADY_USED: ${String(error)}`);
  }
}

export async function writeConsentRecord(record: ConsentRecord): Promise<void> {
  await writeAt(`consents/${record.participantCode}`, record);
}

/**
 * `arm` is the version the participant chose; `allocatedArm` is the version the
 * code was allocated in allocations/; `armSource` records how the version was set,
 * so self-selected and allocated participants can be told apart in the analysis.
 */
export async function writeParticipantProfile(profile: {
  arm: StudyArm;
  allocatedArm: StudyArm | null;
  armSource: "participant-choice";
  enrolledAt: number;
  platform: string;
  osVersion: string;
}): Promise<void> {
  await writeAt(participantPath("profile"), { participantCode: activeCode, ...profile });
}

export type WithdrawalReason = "too-many-reminders" | "technical-problems" | "privacy" | "no-longer-taking" | "other" | "prefer-not-to-say";

export async function writeWithdrawalRecord(withdrawnAt: number, reason: WithdrawalReason = "prefer-not-to-say"): Promise<void> {
  await writeAt(participantPath("withdrawal"), { participantCode: activeCode, withdrawnAt, reason });
}

/**
 * Latest notification-permission state seen by the app (TC-10). Written when
 * the state changes, so the researchers can tell "no response" apart from
 * "reminders could not be shown".
 */
export async function logNotificationPermission(granted: boolean, checkedAt: number): Promise<void> {
  await writeAt(participantPath("notificationPermission"), { participantCode: activeCode, granted, checkedAt });
}

/**
 * On-device latency benchmark result (researcher tool, Table 7). Stored under
 * benchmarks/ (write-only for phones; researchers read it with admin access).
 * Contains device model and timings only, no participant data.
 */
export async function uploadBenchmarkResult(result: object): Promise<string | null> {
  const db = await getDb();
  if (!db) return null;
  const r = push(ref(db, "benchmarks"));
  await set(r, result);
  return r.key;
}

// ---------------------------------------------------------------------------
// Medicine list (both groups) -- which medicines, which group, which times
// ---------------------------------------------------------------------------

export interface MedicationRecord {
  medicationId: string;
  name: string;
  catalogId: string | null;
  medicineGroup: MedicineGroup;
  /** "HH:mm", 24-hour. */
  times: string[];
  addedAt: number;
  /** Set when the participant removes the medicine; the record is kept for analysis. */
  removedAt: number | null;
}

export async function writeMedicationRecord(record: MedicationRecord): Promise<void> {
  await writeAt(participantPath(`medications/${record.medicationId}`), { participantCode: activeCode, ...record });
}

export async function markMedicationRemoved(medicationId: string, removedAt: number): Promise<void> {
  const path = participantPath(`medications/${medicationId}`);
  if (!init()) {
    const existing = mockStore.get(path) as MedicationRecord | undefined;
    if (existing) mockStore.set(path, { ...existing, removedAt });
    return;
  }
  // Queued after the medicine's own record, so it never creates a record on its own.
  await updateAt(path, { removedAt });
}

// ---------------------------------------------------------------------------
// Context decision log (context-aware version, Group C only) -- RQ2
// ---------------------------------------------------------------------------

export interface ContextDecisionRecord {
  timestamp: number;
  /** Same id as the reminder event this check belongs to (medicationId-scheduledFor). */
  eventId: string;
  medicationId: string;
  medicineGroup: MedicineGroup;
  scheduledFor: number;
  minutesSinceScheduled: number;
  /** Detected context; null when no live sensor reading was available (e.g. OS-delivered fallback). */
  locationHome: boolean | null;
  activity: string | null;
  activityProbability: number | null;
  /** Random Forest probability that the moment is favorable (threshold 0.70). */
  classifierProbability: number | null;
  classifierFavorable: boolean | null;
  /** Rule-based expert system output. */
  ruleFavorable: boolean | null;
  /** deliver = favorable now; delay = re-check in 5 min; fallback = 30-min window reached, forced delivery. */
  decision: "deliver" | "delay" | "fallback";
}

export async function logContextDecision(record: ContextDecisionRecord): Promise<void> {
  await pushAt(participantPath("contextDecisions"), { participantCode: activeCode, ...record });
}

// ---------------------------------------------------------------------------
// Confirmation Logging Module storage (Ch.III G.6) -- both groups
// ---------------------------------------------------------------------------

export type DeliveryType =
  | "context-appropriate" // context-aware version, favorable context (Group C)
  | "fallback" //            context-aware version, 30-min window expired (Group C)
  | "scheduled"; //          delivered at the scheduled time (Group B, or fixed-time version)

export interface ReminderEvent {
  id: string;
  participantCode: string;
  arm: StudyArm;
  medicationId: string;
  medicationName: string;
  medicineGroup: MedicineGroup;
  scheduledFor: number;
  /** Epoch ms the reminder was shown, or null when the dose was confirmed in-app before any reminder. */
  deliveredAt: number | null;
  deliveryType: DeliveryType | "confirmed-before-reminder";
  /** Context state at delivery; null in the fixed-time version (no sensing) and for OS-delivered backups. */
  contextAtDelivery: {
    locationHome: boolean;
    activity: string;
    ruleFavorable: boolean;
    classifierProbability: number;
  } | null;
  status: "delivered" | "acknowledged" | "dismissed";
  respondedAt: number | null;
  responseTimeMs: number | null;
}

export function reminderEventId(medicationId: string, scheduledFor: number): string {
  return `${medicationId}-${scheduledFor}`;
}

/** Records a reminder as delivered. Returns the event id used for later response logging. */
export async function logReminderDelivered(
  event: Omit<ReminderEvent, "id" | "participantCode" | "arm" | "status" | "respondedAt" | "responseTimeMs">
): Promise<string> {
  const id = reminderEventId(event.medicationId, event.scheduledFor);
  const full: ReminderEvent = {
    ...event,
    id,
    participantCode: activeCode,
    arm: activeArm,
    status: "delivered",
    respondedAt: null,
    responseTimeMs: null,
  };
  await saveLocalEvent(full);
  await writeAt(participantPath(`reminderEvents/${id}`), full);
  return id;
}

// Local copy of this phone's recent reminder events, so delivery and response
// state is known without a connection (e.g. after an offline restart the engine
// does not deliver a reminder twice, and a response can be saved immediately).
const LOCAL_EVENTS_KEY = "medreminder.reminderEvents.v1";
const LOCAL_EVENTS_KEEP_MS = 3 * 24 * 60 * 60 * 1000;
let localEventsLock: Promise<unknown> = Promise.resolve();

async function loadLocalEvents(): Promise<Record<string, ReminderEvent>> {
  try {
    const raw = await AsyncStorage.getItem(LOCAL_EVENTS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, ReminderEvent>) : {};
  } catch {
    return {};
  }
}

function saveLocalEvent(event: ReminderEvent): Promise<void> {
  const run = localEventsLock.then(async () => {
    const all = await loadLocalEvents();
    all[event.id] = event;
    const cutoff = Date.now() - LOCAL_EVENTS_KEEP_MS;
    for (const [k, e] of Object.entries(all)) if (e.scheduledFor < cutoff) delete all[k];
    await AsyncStorage.setItem(LOCAL_EVENTS_KEY, JSON.stringify(all)).catch(() => {});
  });
  localEventsLock = run.catch(() => {});
  return run;
}

/** Re-enrollment: forgets this phone's local copy of reminder events (the outbox is kept and still uploads). */
export async function clearLocalReminderEvents(): Promise<void> {
  const run = localEventsLock.then(() => AsyncStorage.removeItem(LOCAL_EVENTS_KEY));
  localEventsLock = run.catch(() => {});
  await run;
}

const STATUS_RANK: Record<ReminderEvent["status"], number> = { delivered: 0, dismissed: 1, acknowledged: 2 };

/** The more advanced of two copies of the same event (an acknowledgment is never downgraded). */
function newerEvent(a: ReminderEvent | null, b: ReminderEvent | null): ReminderEvent | null {
  if (!a) return b;
  if (!b) return a;
  return STATUS_RANK[b.status] > STATUS_RANK[a.status] ? b : a;
}

/** The event from Firebase merged with this phone's copy; works offline from the local copy alone. */
export async function getReminderEvent(id: string): Promise<ReminderEvent | null> {
  const local = (await loadLocalEvents())[id] ?? null;
  const remote = await readAt<ReminderEvent>(participantPath(`reminderEvents/${id}`)).catch(() => null);
  return newerEvent(remote, local);
}

/**
 * Records the participant's acknowledgment or dismissal of a delivered reminder.
 * Uses the phone's own copy of the event, so it is saved (and queued for
 * Firebase) even with no connection; only the changed fields are sent.
 */
export async function logReminderResponse(id: string, status: "acknowledged" | "dismissed", respondedAt: number): Promise<void> {
  const local = (await loadLocalEvents())[id] ?? null;
  const existing = local ?? (await readAt<ReminderEvent>(participantPath(`reminderEvents/${id}`)).catch(() => null));
  if (!existing) return;
  // A later "I took it" overrides an earlier "Not now"; never downgrade an
  // acknowledgment, and never re-stamp a response that's already recorded.
  if (existing.status === "acknowledged" || existing.status === status) return;
  const changes = {
    status,
    respondedAt,
    responseTimeMs: existing.deliveredAt === null ? null : respondedAt - existing.deliveredAt,
  };
  await saveLocalEvent({ ...existing, ...changes });
  await updateAt(participantPath(`reminderEvents/${id}`), changes);
}

/**
 * All reminder events whose dose was scheduled within the last `windowMs` (default 24h),
 * newest first: Firebase merged with this phone's copy. Offline, the phone's copy alone.
 */
export async function readRecentReminderEvents(windowMs = 24 * 60 * 60 * 1000): Promise<ReminderEvent[]> {
  const cutoff = Date.now() - windowMs;
  const local = await loadLocalEvents();
  const remote = await readChildren<ReminderEvent>(participantPath("reminderEvents")).catch((): ReminderEvent[] => []);
  const merged = new Map<string, ReminderEvent>(Object.entries(local));
  for (const e of remote) merged.set(e.id, newerEvent(merged.get(e.id) ?? null, e) as ReminderEvent);
  return Array.from(merged.values())
    .filter((e) => e.scheduledFor >= cutoff)
    .sort((a, b) => b.scheduledFor - a.scheduledFor);
}

// ---------------------------------------------------------------------------
// Scheduled doses + daily adherence (Ch.III B.1 step 5, F.A)
// ---------------------------------------------------------------------------

export interface ScheduledDoseRecord {
  id: string;
  medicationId: string;
  medicationName: string;
  medicineGroup: MedicineGroup;
  scheduledFor: number;
}

export async function logScheduledDose(dose: ScheduledDoseRecord): Promise<void> {
  await writeAt(participantPath(`scheduledDoses/${dose.id}`), { participantCode: activeCode, arm: activeArm, ...dose });
}

/** Removes a future planned dose (its medicine was removed before the dose came due). */
export async function removeScheduledDose(id: string): Promise<void> {
  const path = participantPath(`scheduledDoses/${id}`);
  if (!init()) {
    mockStore.delete(path);
    return;
  }
  await writeAt(path, null);
}

export async function readScheduledDosesBetween(from: number, to: number): Promise<ScheduledDoseRecord[]> {
  const doses = await readChildren<ScheduledDoseRecord>(participantPath("scheduledDoses"));
  return doses.filter((d) => d.scheduledFor >= from && d.scheduledFor < to);
}

export interface DailyAdherenceRecord {
  date: string; // YYYY-MM-DD, device local time
  scheduled: number;
  acknowledged: number;
  adherenceRate: number | null;
  computedAt: number;
}

export async function readDailyAdherence(date: string): Promise<DailyAdherenceRecord | null> {
  return readAt<DailyAdherenceRecord>(participantPath(`dailyAdherence/${date}`));
}

export async function writeDailyAdherence(record: DailyAdherenceRecord): Promise<void> {
  await writeAt(participantPath(`dailyAdherence/${record.date}`), { participantCode: activeCode, arm: activeArm, ...record });
}

// ---------------------------------------------------------------------------
// Sensor logs (experimental group only, Ch.III D.2)
// ---------------------------------------------------------------------------

export interface SensorLogRecord {
  timestamp: number;
  /** Rounded to 3 decimals (~110 m) -- the location-granularity limit from Ch.I limitation 9. */
  latitude: number | null;
  longitude: number | null;
  locationHome: boolean;
  activity: string;
  activityProbability: number | null;
  hourOfDay: number;
  dayOfWeek: number;
}

export async function logSensorSample(sample: SensorLogRecord): Promise<void> {
  await pushAt(participantPath("sensorLogs"), { participantCode: activeCode, ...sample });
}

// ---------------------------------------------------------------------------
// Developer debug events (Live Sensor Debug screen only)
// ---------------------------------------------------------------------------

export interface DebugEvent {
  timestamp: number;
  locationHome: boolean;
  activity: string;
  activityProbability: number;
  ruleFavorable: boolean;
  classifierProbability: number;
  sendReminder: boolean;
}

const mockDebugEvents: DebugEvent[] = [];

export async function writeDebugEvent(event: DebugEvent): Promise<void> {
  const db = await getDb();
  if (!db) {
    mockDebugEvents.unshift(event);
    mockDebugEvents.splice(20);
    return;
  }
  await push(ref(db, "debugEvents"), event);
}

export async function readRecentDebugEvents(count = 10): Promise<DebugEvent[]> {
  const db = await getDb();
  if (!db) return mockDebugEvents.slice(0, count);
  const snapshot = await get(query(ref(db, "debugEvents"), limitToLast(count)));
  if (!snapshot.exists()) return [];
  return Object.values(snapshot.val() as Record<string, DebugEvent>).reverse();
}
