# App (Expo / React Native)

## Setup

```
npm install
cp .env.example .env   # fill in Firebase config once the project exists (see plan doc)
npm run sync:models    # copy the latest trained models from ../ml/models/exported/
node node_modules/expo/bin/cli run:android
```

Run this command with an Android emulator running or a USB-debugging-enabled Android device connected. It builds and installs the native debug app and starts Metro. The first build may download Android build tools and take several minutes. Android Studio and its SDK/JDK must be configured (ANDROID_HOME and JAVA_HOME). Use the native app for this project: the installed expo-notifications package throws during import in Android Expo Go.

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

`notificationEngine.ts` orchestrates all six as a `useNotificationEngine()` hook: on each 15s tick it reconciles due medication occurrences into jobs, evaluates context (rule engine OR-combined with the Random Forest classifier), delivers a local push notification via `pushService.ts` when favorable (or once the 30-minute fallback window expires), and logs delivery/response events to Firebase (`services/firebase.ts`'s `reminderEvents` store) for adherence-rate and response-time analysis.

This is a **foreground poller**, not a native background task — Expo Go / the managed workflow doesn't support persistent background execution without a custom dev client, matching the platform-API limitation already noted in Ch.I. It's sufficient for the controlled testing environment in Ch.III Section J, where participants keep the phone on them.

Debug screens: **Medications** (add/remove scheduled doses) and **Notification Engine** (live job queue) exercise the pipeline end-to-end; neither is the elderly-friendly UI from Ch.III Section H, which is a separate phase.
