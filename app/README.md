# App (Expo / React Native)

## Setup

```
npm install
cp .env.example .env   # fill in Firebase config once the project exists (see plan doc)
npm run sync:models    # copy the latest trained models from ../ml/models/exported/
npx expo start
```

Press `a` to launch on a running Android emulator, or scan the QR code with Expo Go on a physical device.

## ML models

`/ml` is the source of truth for the trained Random Forest models. `src/ml/models/*.json` are synced copies, committed so the app stays self-contained for builds. **After retraining in `/ml`, re-run `npm run sync:models` and commit the result.**

## Scripts

- `npm run typecheck` — `tsc --noEmit`
- `npm run test:rules` — cross-validates the rule engine against the Python-generated labels
- `npm run test:ml` — cross-validates `forestPredict.js` against the Python-trained models (500 test vectors per model)
- `npm run sync:models` — copies `../ml/models/exported/*.json` into `src/ml/models/`
