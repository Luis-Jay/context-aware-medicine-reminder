"""
Weak-labels the LTMM (PhysioNet Long-Term Movement Monitoring) dataset for
augmenting the activity-recognition training set.

LTMM has NO activity labels (see thesis Ch.III D limitation) -- it is a
continuous, unlabeled 100Hz trunk accelerometer+gyro stream collected for
gait/fall-risk analysis in free-living elderly adults, not a supervised HAR
benchmark like HAR70+/UCI HAR. To use it as training data without fabricating
ground truth, this script applies confidence-filtered self-training
(pseudo-labeling):

1. Randomly sample bounded contiguous chunks from each subject's recording
   (not the full ~3-day stream -- reading everything would be tens of GB
   per subject and would let a handful of subjects dominate the dataset).
2. Window and featurize those chunks identically to preprocess_activity_data.py
   (2s windows, 50% overlap, mean/std/var/min/max per axis + signal magnitude
   area), using the v/ml/ap accelerometer channels as the x/y/z equivalent.
3. Score every window with the model already trained on real labels only
   (run train_activity_model.py once BEFORE this script, and again AFTER --
   see README / retrain instructions).
4. Keep only high-confidence predictions (P(walking) <= 0.1 or >= 0.9) as
   pseudo-labels; discard ambiguous windows.

Output rows are tagged source="ltmm_pseudolabel" with a reduced sample_weight
so train_activity_model.py can down-weight them relative to real labels, and
are NEVER placed in the held-out test split -- reported F1 always reflects
real ground truth only.
"""

import re
import numpy as np
import pandas as pd
from pathlib import Path
import joblib

RAW_DIR = Path(__file__).resolve().parents[1] / "data" / "raw" / "ltmm"
OUT_DIR = Path(__file__).resolve().parents[1] / "data" / "processed"
MODEL_PATH = Path(__file__).resolve().parents[1] / "models" / "activity_rf_sklearn.joblib"

WINDOW_SEC = 2.0
OVERLAP = 0.5
CHUNK_SEC = 60.0            # length of each contiguous sampling chunk, seconds
N_CHUNKS_PER_SUBJECT = 20   # chunks drawn per subject
MAX_KEPT_PER_SUBJECT = 200  # cap after confidence filtering, so no subject dominates
CONFIDENCE_LOW = 0.1
CONFIDENCE_HIGH = 0.9
SAMPLE_WEIGHT = 0.5         # weak label down-weight relative to real labels (1.0)
RNG = np.random.default_rng(7)

GAIN_RE = re.compile(r"([\d.]+)\(([-\d]+)\)/(\S+)")


def parse_header(hea_path: Path):
    lines = hea_path.read_text().splitlines()
    rec_name, n_sig, fs, n_samples = lines[0].split()[:4]
    n_sig, fs, n_samples = int(n_sig), float(fs), int(n_samples)
    channels = []
    for line in lines[1:1 + n_sig]:
        parts = line.split()
        m = GAIN_RE.match(parts[2])
        gain, baseline = float(m.group(1)), float(m.group(2))
        channels.append({"dat_file": parts[0], "gain": gain, "baseline": baseline})
    return rec_name, n_sig, fs, n_samples, channels


def window_features(x: np.ndarray, y: np.ndarray, z: np.ndarray) -> list[float]:
    feats = []
    for axis in (x, y, z):
        feats.extend([axis.mean(), axis.std(), axis.var(), axis.min(), axis.max()])
    sma = float(np.mean(np.abs(x) + np.abs(y) + np.abs(z)))
    feats.append(sma)
    return feats


def main():
    if not MODEL_PATH.exists():
        raise SystemExit(
            f"{MODEL_PATH} not found -- run train_activity_model.py on real "
            f"labels first (it will produce a model with no LTMM data yet, "
            f"since ltmm_pseudolabels.parquet doesn't exist), THEN run this "
            f"script, THEN re-run train_activity_model.py to fold in LTMM."
        )
    model = joblib.load(MODEL_PATH)
    records = [l.strip() for l in (RAW_DIR / "RECORDS").read_text().splitlines() if l.strip()]

    all_rows = []
    total_candidate_windows = 0
    subjects_used = 0

    for rec in records:
        hea_path = RAW_DIR / f"{rec}.hea"
        if not hea_path.exists():
            continue
        rec_name, n_sig, fs, n_samples_hdr, channels = parse_header(hea_path)
        dat_path = RAW_DIR / channels[0]["dat_file"]
        if not dat_path.exists():
            continue

        accel_channels = channels[:3]  # v, ml, ap -- skip gyro (3,4,5)

        actual_bytes = dat_path.stat().st_size
        n_frames = min(n_samples_hdr, actual_bytes // (n_sig * 2))

        window_size = int(WINDOW_SEC * fs)
        step_size = int(window_size * (1 - OVERLAP))
        chunk_len = int(CHUNK_SEC * fs)
        if n_frames < chunk_len:
            continue

        mm = np.memmap(dat_path, dtype="<i2", mode="r", shape=(n_frames, n_sig))
        max_start = n_frames - chunk_len
        chunk_starts = RNG.integers(0, max_start, size=N_CHUNKS_PER_SUBJECT)

        subj_feats = []
        for start in chunk_starts:
            raw_chunk = np.asarray(mm[start:start + chunk_len, :3], dtype=np.float64)
            phys_chunk = np.empty_like(raw_chunk)
            for i, ch in enumerate(accel_channels):
                phys_chunk[:, i] = (raw_chunk[:, i] - ch["baseline"]) / ch["gain"]

            for wstart in range(0, chunk_len - window_size + 1, step_size):
                wend = wstart + window_size
                x, y, z = phys_chunk[wstart:wend, 0], phys_chunk[wstart:wend, 1], phys_chunk[wstart:wend, 2]
                subj_feats.append(window_features(x, y, z))
        del mm

        if not subj_feats:
            continue
        subj_feats = np.array(subj_feats)
        total_candidate_windows += len(subj_feats)
        subjects_used += 1

        proba_walk = model.predict_proba(subj_feats)[:, 1]
        confident_mask = (proba_walk <= CONFIDENCE_LOW) | (proba_walk >= CONFIDENCE_HIGH)
        idx = np.where(confident_mask)[0]
        if len(idx) > MAX_KEPT_PER_SUBJECT:
            idx = RNG.choice(idx, size=MAX_KEPT_PER_SUBJECT, replace=False)

        for i in idx:
            bucket = "walking" if proba_walk[i] >= CONFIDENCE_HIGH else "stationary"
            confidence = float(proba_walk[i] if bucket == "walking" else 1 - proba_walk[i])
            row = {
                "source": "ltmm_pseudolabel",
                "subject_id": rec_name,
                "fine_label": f"pseudo_{bucket}",
                "activity_bucket": bucket,
                "pseudo": True,
                "confidence": confidence,
                "sample_weight": SAMPLE_WEIGHT,
            }
            row.update({f"feat_{j}": v for j, v in enumerate(subj_feats[i])})
            all_rows.append(row)

    df = pd.DataFrame(all_rows)
    out_path = OUT_DIR / "ltmm_pseudolabels.parquet"
    df.to_parquet(out_path, index=False)

    print(f"Subjects with usable recordings: {subjects_used} / {len(records)}")
    print(f"Candidate windows scored: {total_candidate_windows}")
    print(f"Kept (confidence-filtered) windows: {len(df)}")
    if len(df):
        print("\nactivity_bucket distribution:")
        print(df["activity_bucket"].value_counts())
        print(f"\nMean confidence: {df['confidence'].mean():.4f}")
        print(f"Distinct subjects contributing kept rows: {df['subject_id'].nunique()}")
    print(f"\nSaved to {out_path}")


if __name__ == "__main__":
    main()
