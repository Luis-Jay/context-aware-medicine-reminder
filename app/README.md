# App (Expo / React Native)

## Setup

```
npm install
cp .env.example .env   # fill in Firebase config once the project exists (see plan doc)
npm run sync:models    # copy the latest trained models from ../ml/models/exported/
node node_modules/expo/bin/cli run:android
```

Run this command with an Android emulator running or a USB-debugging-enabled Android device connected. It builds and installs the native debug app and starts Metro. The first build may download Android build tools and take several minutes. Android Studio and its SDK/JDK must be configured (ANDROID_HOME and JAVA_HOME). Use the native app for this project: the installed expo-notifications package throws during import in Android Expo Go.

## Firebase setup (Realtime Database)

The app stores study data in Firebase Realtime Database. Without a `.env` it runs in mock mode (data kept in memory only).

1. **Create the project.** [Firebase console](https://console.firebase.google.com) -> Add project. Google Analytics is not needed.
2. **Create the database.** Build -> Realtime Database -> Create database. Pick the location closest to participants (it cannot be changed later). Start in **locked mode**.
3. **Turn on anonymous sign-in.** Build -> Authentication -> Get started -> Sign-in method -> Anonymous -> Enable. Each phone signs in anonymously; participants never create an account.
4. **Publish the security rules.** Realtime Database -> Rules -> paste the contents of `database.rules.json` -> Publish. (Or with the Firebase CLI from `app/`: `npx firebase-tools login`, then `npx firebase-tools deploy --only database --project <project-id>`.)
5. **Register the app and fill in `.env`.** Project settings -> General -> Your apps -> Web (`</>`) -> register. Copy each value of the `firebaseConfig` it shows into `app/.env` (keys are listed in `.env.example`; `databaseURL` is on the Realtime Database page).
6. **Load the group allocations.** `node scripts/generate-allocations.js 96 > allocations.json`, then Realtime Database -> Data -> ⋮ -> Import JSON. Importing at the root **replaces everything in the database**, so do it only while it is still empty. `allocations.json` is the randomization key: keep it private (it is gitignored).
7. **Restart Metro** (`npx expo start --dev-client --clear`) so the new `.env` values are picked up.

**Testing without using up real codes:** in the console, add a few test codes under `allocations` by hand (e.g. `T-0001` = `"context-aware"`, `T-0002` = `"fixed-time"`). Delete their `owners/`, `consents/` and `participants/` entries after testing.

**How access works.** At enrollment the phone writes `owners/{code}` = its anonymous uid. The rules then allow only that uid to read/write `participants/{code}` and to write (never read) `consents/{code}`; a code already claimed by another phone is rejected. If a participant reinstalls the app or changes phone, they get a new uid: delete `owners/{code}` in the console so they can re-enroll with the same code. Researchers read all data through the console (or an Admin SDK export), which bypasses the rules.

## ML models

`/ml` is the source of truth for the trained Random Forest models. `src/ml/models/*.json` are synced copies, committed so the app stays self-contained for builds. **After retraining in `/ml`, re-run `npm run sync:models` and commit the result.**

## Scripts

- `npm run typecheck` — `tsc --noEmit`
- `npm run test:rules` — cross-validates the rule engine against the Python-generated labels
- `npm run test:ml` — cross-validates `forestPredict.js` against the Python-trained models (500 test vectors per model)
- `npm run test:notifications` — unit tests for the notification subsystem's pure-logic modules
- `npm run sync:models` — copies `../ml/models/exported/*.json` into `src/ml/models/`

## Notification subsystem

`src/notifications/` implements the six-module architecture from Thesis Ch.III Section G:

| Module | File |
| --- | --- |
| Scheduled Reminder | `scheduledReminderModule.ts` |
| Context Detection | `contextDetectionModule.ts` |
| Context Evaluation | `contextEvaluationModule.ts` |
| Adaptive Delay | `adaptiveDelayModule.ts` |
| Fallback Notification | `fallbackNotificationModule.ts` |
| Confirmation Logging | `confirmationLoggingModule.ts` |

`notificationEngine.ts` orchestrates all six. Exactly one engine runs, mounted by `StudyProvider` (`src/study/StudyContext.tsx`).

## Study protocol (thesis v2, CICSREC2026-SR32)

| Paper requirement | Implementation |
| --- | --- |
| Two versions, randomized 48 + 48 (Ch.III C, E) | `allocations/{code}` in Firebase decides the version. Generate the list with `node scripts/generate-allocations.js 96 > allocations.json` and import it. Without Firebase, `EXPO_PUBLIC_STUDY_ARM=fixed-time` in `.env` selects the control version. |
| Fixed-time version: no sensing, no delay, no fallback, no location/motion permission | `armUsesSensing()` turns the sensor hooks off; the "My place" tab is hidden; every reminder goes out at its scheduled time. |
| Table 2 medicine groups | `src/study/medicineCatalog.ts`. Group C may be delayed up to 30 min (context-aware version only). Group B is never delayed. A reminder time shared by B and C medicines uses the stricter Group B rule. Group A medicines can't be selected. |
| E-consent + 5-question comprehension check + typed name + PDF | `src/screens/onboarding/*`, `src/study/consentContent.ts` (**replace with the ethics-approved wording before the pilot**), `src/study/consentPdf.ts` |
| Compatibility check | `CompatibilityCheckScreen.tsx` |
| Disclaimer, Withdraw from Study | `SettingsScreen.tsx`. Withdrawal stops sensing, cancels every scheduled reminder, and writes `participants/{code}/withdrawal`. |
| One-tap confirmation | "I took it" button on Home, and on the notification itself |
| Records keyed by participant code | `participants/{code}/{profile,reminderEvents,scheduledDoses,dailyAdherence,sensorLogs,withdrawal}`; `consents/{code}` |
| Adherence = acknowledged / scheduled, computed daily | `confirmationLoggingModule.ts` |
| Sensor logs about every 5 minutes (experimental group only) | engine tick; coordinates rounded to 3 decimals (~110 m) |

**Delivery transport.** Every upcoming dose is also scheduled as an OS-level local notification, so reminders fire even when the app is closed:
- Fixed-time version and Group B: the OS notification fires at the scheduled time.
- Group C in the context-aware version: the OS notification fires at scheduled + 30 min, which is the fallback.

While the app is running, the engine re-evaluates context every 5 minutes. When the context is favorable, it delivers a Group C reminder early and cancels that dose's OS backup. Context evaluation needs live sensors, so it only happens while the app is in the foreground or was recently backgrounded (paper limitation 7). The engine logs OS-delivered reminders the next time it runs.

Developer Tools is reachable only in `__DEV__` builds (Settings → Developer tools). It includes "Reset enrollment" for re-running onboarding.
