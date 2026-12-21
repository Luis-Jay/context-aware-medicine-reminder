#!/usr/bin/env node
/**
 * Live check of database.rules.json against the real Firebase project.
 *
 * Signs in as two anonymous "phones" (A and B) through the Firebase Auth REST
 * API, then writes records shaped exactly like the app's (services/firebase.ts)
 * under the test codes T-0001 (context-aware, claimed by A) and T-0002
 * (fixed-time, claimed by B), and checks that every valid write is accepted
 * and every invalid or cross-participant access is refused.
 *
 * Needs: Anonymous sign-in enabled, rules deployed, allocations T-0001/T-0002
 * loaded. Reads the Firebase config from app/.env.
 *
 * Usage (from app/):  node scripts/test-firebase-rules.js
 * Clean up afterwards (admin, bypasses rules):
 *   npx firebase-tools database:remove /owners/T-0001 -f --project <id>   (and T-0002,
 *   /consents/T-0001, /participants/T-0001, /participants/T-0002)
 */
const fs = require("fs");
const path = require("path");

const env = Object.fromEntries(
  fs.readFileSync(path.join(__dirname, "..", ".env"), "utf8")
    .split("\n")
    .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]])
);
const API_KEY = env.EXPO_PUBLIC_FIREBASE_API_KEY;
const DB = env.EXPO_PUBLIC_FIREBASE_DATABASE_URL;
if (!API_KEY || !DB) {
  console.error("EXPO_PUBLIC_FIREBASE_API_KEY / EXPO_PUBLIC_FIREBASE_DATABASE_URL missing in .env");
  process.exit(1);
}

async function signInAnonymously() {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ returnSecureToken: true }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Anonymous sign-in failed: ${body.error?.message} (is Anonymous enabled in Authentication > Sign-in method?)`);
  return { uid: body.localId, token: body.idToken };
}

async function call(user, method, p, value) {
  const res = await fetch(`${DB}/${p}.json?auth=${user.token}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: value === undefined ? undefined : JSON.stringify(value),
  });
  return res.status;
}

let passed = 0;
let failed = 0;
async function expect(label, shouldSucceed, statusPromise) {
  const status = await statusPromise;
  const ok = status >= 200 && status < 300;
  if (ok === shouldSucceed) {
    passed++;
    console.log(`  PASS  ${shouldSucceed ? "allowed" : "denied "}  ${label}`);
  } else {
    failed++;
    console.log(`  FAIL  expected ${shouldSucceed ? "allowed" : "denied"}, got HTTP ${status}  ${label}`);
  }
}

(async () => {
  const A = await signInAnonymously();
  const B = await signInAnonymously();
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const evId = `med1-${now}`;

  console.log("\nAllocations and code claiming");
  await expect("A looks up unclaimed T-0001", true, call(A, "GET", "allocations/T-0001"));
  await expect("A cannot list all allocations", false, call(A, "GET", "allocations"));
  await expect("A cannot change an allocation", false, call(A, "PUT", "allocations/T-0001", "fixed-time"));
  await expect("A claims T-0001", true, call(A, "PUT", "owners/T-0001", A.uid));
  await expect("A re-claims T-0001 (retry is harmless)", true, call(A, "PUT", "owners/T-0001", A.uid));
  await expect("B cannot claim T-0001", false, call(B, "PUT", "owners/T-0001", B.uid));
  await expect("B cannot see T-0001's allocation once claimed", false, call(B, "GET", "allocations/T-0001"));
  await expect("A cannot claim an unknown code", false, call(A, "PUT", "owners/Z-9999", A.uid));
  await expect("B claims T-0002", true, call(B, "PUT", "owners/T-0002", B.uid));

  console.log("\nConsents (write-only)");
  const consent = { participantCode: "T-0001", typedName: "Test Participant", consentVersion: "CICSREC2026-SR32 consent v2 (12 Nov 2026)", consentedAt: now, comprehensionAttempts: 5 };
  await expect("A writes its consent", true, call(A, "PUT", "consents/T-0001", consent));
  await expect("A cannot read consent back", false, call(A, "GET", "consents/T-0001"));
  await expect("consent with an extra field", false, call(A, "PUT", "consents/T-0001", { ...consent, email: "x@y.z" }));
  await expect("consent with an empty name", false, call(A, "PUT", "consents/T-0001", { ...consent, typedName: "" }));
  await expect("B cannot write A's consent", false, call(B, "PUT", "consents/T-0001", consent));

  console.log("\nParticipant profile");
  const profile = { participantCode: "T-0001", arm: "context-aware", enrolledAt: now, platform: "ios", osVersion: "27.0" };
  await expect("A writes profile with its allocated arm", true, call(A, "PUT", "participants/T-0001/profile", profile));
  await expect("profile with the wrong arm", false, call(A, "PUT", "participants/T-0001/profile", { ...profile, arm: "fixed-time" }));

  console.log("\nReminder events");
  const event = {
    id: evId, participantCode: "T-0001", arm: "context-aware", medicationId: "med1", medicationName: "Losartan",
    medicineGroup: "C", scheduledFor: now - 600000, deliveredAt: now - 300000, deliveryType: "context-appropriate",
    contextAtDelivery: { locationHome: true, activity: "stationary", ruleFavorable: true, classifierProbability: 0.84 },
    status: "delivered",
  };
  await expect("delivered event with context", true, call(A, "PUT", `participants/T-0001/reminderEvents/${evId}`, event));
  await expect("acknowledge it (update)", true, call(A, "PATCH", `participants/T-0001/reminderEvents/${evId}`, { status: "acknowledged", respondedAt: now, responseTimeMs: 300000 }));
  const fbId = `med2-${now}`;
  await expect("OS backup delivery, no context", true, call(A, "PUT", `participants/T-0001/reminderEvents/${fbId}`, { ...event, id: fbId, deliveryType: "fallback", contextAtDelivery: null }));
  const cbrId = `med3-${now}`;
  await expect("confirmed before any reminder (no deliveredAt)", true, call(A, "PUT", `participants/T-0001/reminderEvents/${cbrId}`, { ...event, id: cbrId, deliveredAt: null, deliveryType: "confirmed-before-reminder", contextAtDelivery: null }));
  await expect("event for a Group A medicine", false, call(A, "PUT", `participants/T-0001/reminderEvents/${evId}x`, { ...event, id: `${evId}x`, medicineGroup: "A" }));
  await expect("event with an unknown status", false, call(A, "PUT", `participants/T-0001/reminderEvents/${evId}y`, { ...event, id: `${evId}y`, status: "snoozed" }));
  await expect("event with probability > 1", false, call(A, "PUT", `participants/T-0001/reminderEvents/${evId}z`, { ...event, id: `${evId}z`, contextAtDelivery: { ...event.contextAtDelivery, classifierProbability: 1.4 } }));

  console.log("\nScheduled doses and daily adherence");
  await expect("scheduled dose", true, call(A, "PUT", `participants/T-0001/scheduledDoses/${evId}`, { participantCode: "T-0001", arm: "context-aware", id: evId, medicationId: "med1", medicationName: "Losartan", medicineGroup: "C", scheduledFor: now }));
  await expect("remove a future dose", true, call(A, "DELETE", `participants/T-0001/scheduledDoses/${evId}`));
  const adherence = { participantCode: "T-0001", arm: "context-aware", date: day, scheduled: 4, acknowledged: 3, adherenceRate: 0.75, computedAt: now };
  await expect("daily adherence", true, call(A, "PUT", `participants/T-0001/dailyAdherence/${day}`, adherence));
  await expect("daily adherence, no doses (rate null)", true, call(A, "PUT", `participants/T-0001/dailyAdherence/${day}`, { ...adherence, scheduled: 0, acknowledged: 0, adherenceRate: null }));
  await expect("daily adherence under a bad date key", false, call(A, "PUT", "participants/T-0001/dailyAdherence/yesterday", { ...adherence, date: "yesterday" }));

  console.log("\nSensor logs (context-aware version only)");
  const sample = { participantCode: "T-0001", timestamp: now, latitude: 14.609, longitude: 120.989, locationHome: true, activity: "stationary", activityProbability: 0.91, hourOfDay: 8, dayOfWeek: 3 };
  await expect("sensor log, context-aware participant", true, call(A, "POST", "participants/T-0001/sensorLogs", sample));
  await expect("sensor log without a GPS fix", true, call(A, "POST", "participants/T-0001/sensorLogs", { ...sample, latitude: null, longitude: null, activityProbability: null }));
  await expect("sensor log, fixed-time participant", false, call(B, "POST", "participants/T-0002/sensorLogs", { ...sample, participantCode: "T-0002" }));
  await expect("sensor log with raw extra data", false, call(A, "POST", "participants/T-0001/sensorLogs", { ...sample, rawAccel: [0.1, 0.2] }));

  console.log("\nIsolation between participants");
  await expect("A reads its own records", true, call(A, "GET", "participants/T-0001"));
  await expect("B cannot read A's records", false, call(B, "GET", "participants/T-0001"));
  await expect("B cannot write into A's records", false, call(B, "PUT", `participants/T-0001/withdrawal`, { participantCode: "T-0001", withdrawnAt: now }));
  await expect("nobody can list all participants", false, call(A, "GET", "participants"));
  await expect("unknown record type", false, call(A, "PUT", "participants/T-0001/notes", { text: "hi" }));

  console.log("\nMedicine list");
  const med = { participantCode: "T-0001", medicationId: "med1", name: "Losartan", catalogId: "losartan", medicineGroup: "C", times: ["08:00", "20:00"], addedAt: now };
  await expect("medicine added", true, call(A, "PUT", "participants/T-0001/medications/med1", med));
  await expect("medicine marked removed", true, call(A, "PATCH", "participants/T-0001/medications/med1", { removedAt: now }));
  await expect("medicine with a bad time", false, call(A, "PUT", "participants/T-0001/medications/med2", { ...med, medicationId: "med2", times: ["8am"] }));

  console.log("\nContext decision log (context-aware, Group C)");
  const decision = { participantCode: "T-0001", timestamp: now, eventId: evId, medicationId: "med1", medicineGroup: "C", scheduledFor: now - 600000, minutesSinceScheduled: 10, locationHome: false, activity: "walking", activityProbability: 0.88, classifierProbability: 0.41, classifierFavorable: false, ruleFavorable: false, decision: "delay" };
  await expect("delay decision", true, call(A, "POST", "participants/T-0001/contextDecisions", decision));
  await expect("fallback decision without context", true, call(A, "POST", "participants/T-0001/contextDecisions", { participantCode: "T-0001", timestamp: now, eventId: evId, medicationId: "med1", medicineGroup: "C", scheduledFor: now - 1800000, minutesSinceScheduled: 30, decision: "fallback" }));
  await expect("decision for a Group B medicine", false, call(A, "POST", "participants/T-0001/contextDecisions", { ...decision, medicineGroup: "B" }));
  await expect("decision, fixed-time participant", false, call(B, "POST", "participants/T-0002/contextDecisions", { ...decision, participantCode: "T-0002" }));

  console.log("\nWithdrawal");
  await expect("withdrawal with an unknown reason", false, call(A, "PUT", "participants/T-0001/withdrawal", { participantCode: "T-0001", withdrawnAt: now, reason: "bored" }));
  await expect("A writes its withdrawal with a reason", true, call(A, "PUT", "participants/T-0001/withdrawal", { participantCode: "T-0001", withdrawnAt: now, reason: "too-many-reminders" }));

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
