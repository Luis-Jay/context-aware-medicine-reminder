# ML pipeline

Trains the two Random Forests (activity, adherence) from Chapter III, and
exports them to the JSON tree format the app consumes (`app/src/ml/models/`,
via `npm run sync:models` -- see `app/README.md`).

## Setup

The committed `.venv/` in this folder is **not usable** -- it was created on
macOS and copied in; its `bin/python` is a dangling symlink placeholder, not
a real binary. Create your own:

```
python -m venv .venv-win        # any Python 3.11-3.13; avoid brand-new
                                 # releases until scikit-learn ships wheels
.venv-win/Scripts/pip install -r requirements.txt
```

If `PYTHONHOME` is set globally in your shell (some locked-down/corporate
Python installs do this) it will break every interpreter's stdlib, not just
one -- override it per-command rather than touching the global setting:
`env -u PYTHONHOME .venv-win/Scripts/python.exe <script>` (bash) or an
equivalent per-process unset on PowerShell.

## Retrain pipeline, in order

```
python scripts/preprocess_activity_data.py       # HAR70+ + UCI HAR -> activity_features.parquet
python scripts/train_activity_model.py            # stage 1: real labels only
python scripts/weak_label_ltmm.py                  # pseudo-labels LTMM using the stage-1 model
python scripts/train_activity_model.py            # stage 2 (final): folds LTMM in, re-run same script
python scripts/export_models_json.py               # -> models/exported/{activity,adherence}_model.json (what the app uses)
python scripts/verify_json_export.py                # -> *_test_vectors.json, for app-side cross-validation
```

Then, from `app/`: `npm run sync:models && npm run test:ml && npm run test:rules`.

### Why `train_activity_model.py` runs twice

LTMM (PhysioNet) has no activity labels -- it's a continuous, unlabeled
100Hz free-living stream, unlike HAR70+/UCI HAR. `weak_label_ltmm.py`
pseudo-labels it via confidence-filtered self-training: it needs an
already-trained activity model to score candidate windows, keeps only
high-confidence (<=0.1 or >=0.9) predictions, and tags them with a reduced
`sample_weight`. The first `train_activity_model.py` run produces that
scoring model (real labels only); the second run detects
`ltmm_pseudolabels.parquet` and folds it into training (never into the
held-out test split, which stays real-labels-only).

### Gates

Both `train_*.py` scripts write `gate_passed` (F1 >= 0.85) into their
`*_model_metrics.json`. `export_models_json.py` uses full float64 precision
(no rounding) -- rounding tree thresholds previously caused rare
near-boundary test vectors to route to a different leaf than unrounded
sklearn predicts, which `npm run test:ml`'s exact cross-check would fail on.
