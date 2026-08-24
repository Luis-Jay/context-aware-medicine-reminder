"""
Builds a unified windowed-feature table for the activity-recognition sub-model
from HAR70+ (elderly, thigh+back accelerometers, 50Hz, continuous stream) and
UCI HAR (30 subjects, waist-mounted, pre-windowed 2.56s @ 50Hz inertial signals).

Output: ml/data/processed/activity_features.parquet
Columns: source, subject_id, fine_label, activity_bucket, feat_0..feat_15
"""

import numpy as np
import pandas as pd
from pathlib import Path

RAW_DIR = Path(__file__).resolve().parents[1] / "data" / "raw"
OUT_DIR = Path(__file__).resolve().parents[1] / "data" / "processed"
OUT_DIR.mkdir(parents=True, exist_ok=True)

HAR70_LABELS = {
    1: "walking",
    3: "shuffling",
    4: "walking_upstairs",
    5: "walking_downstairs",
    6: "standing",
    7: "sitting",
    8: "lying",
}

UCI_HAR_LABELS = {
    1: "walking",
    2: "walking_upstairs",
    3: "walking_downstairs",
    4: "sitting",
    5: "standing",
    6: "lying",
}

BUCKET_MAP = {
    "walking": "walking",
    "walking_upstairs": "walking",
    "walking_downstairs": "walking",
    "shuffling": "stationary",
    "standing": "stationary",
    "sitting": "stationary",
    "lying": "stationary",
}

WINDOW_SEC = 2.0
OVERLAP = 0.5
SAMPLE_RATE_HZ = 50
WINDOW_SIZE = int(WINDOW_SEC * SAMPLE_RATE_HZ)
STEP_SIZE = int(WINDOW_SIZE * (1 - OVERLAP))
LABEL_PURITY_THRESHOLD = 0.9


def window_features(x: np.ndarray, y: np.ndarray, z: np.ndarray) -> list[float]:
    feats = []
    for axis in (x, y, z):
        feats.extend([axis.mean(), axis.std(), axis.var(), axis.min(), axis.max()])
    sma = float(np.mean(np.abs(x) + np.abs(y) + np.abs(z)))
    feats.append(sma)
    return feats


def process_har70plus() -> pd.DataFrame:
    files = sorted((RAW_DIR / "har70plus" / "har70plus").glob("*.csv"))
    rows = []
    for f in files:
        subject_id = f.stem
        df = pd.read_csv(f)
        x = df["thigh_x"].to_numpy()
        y = df["thigh_y"].to_numpy()
        z = df["thigh_z"].to_numpy()
        labels = df["label"].to_numpy()

        for start in range(0, len(df) - WINDOW_SIZE + 1, STEP_SIZE):
            end = start + WINDOW_SIZE
            win_labels = labels[start:end]
            vals, counts = np.unique(win_labels, return_counts=True)
            majority_idx = counts.argmax()
            purity = counts[majority_idx] / counts.sum()
            if purity < LABEL_PURITY_THRESHOLD:
                continue
            code = int(vals[majority_idx])
            fine_label = HAR70_LABELS.get(code)
            if fine_label is None:
                continue
            feats = window_features(x[start:end], y[start:end], z[start:end])
            rows.append([
                "har70plus", subject_id, fine_label, BUCKET_MAP[fine_label], *feats
            ])

    cols = ["source", "subject_id", "fine_label", "activity_bucket"] + [
        f"feat_{i}" for i in range(16)
    ]
    return pd.DataFrame(rows, columns=cols)


def process_uci_har() -> pd.DataFrame:
    base = RAW_DIR / "uci_har" / "UCI HAR Dataset"
    rows = []
    for split in ("train", "test"):
        sig_dir = base / split / "Inertial Signals"
        x = np.loadtxt(sig_dir / f"total_acc_x_{split}.txt")
        y = np.loadtxt(sig_dir / f"total_acc_y_{split}.txt")
        z = np.loadtxt(sig_dir / f"total_acc_z_{split}.txt")
        y_labels = np.loadtxt(base / split / f"y_{split}.txt").astype(int)
        subjects = np.loadtxt(base / split / f"subject_{split}.txt").astype(int)

        for i in range(x.shape[0]):
            fine_label = UCI_HAR_LABELS.get(int(y_labels[i]))
            if fine_label is None:
                continue
            feats = window_features(x[i], y[i], z[i])
            rows.append([
                "uci_har", f"subj{subjects[i]}", fine_label, BUCKET_MAP[fine_label], *feats
            ])

    cols = ["source", "subject_id", "fine_label", "activity_bucket"] + [
        f"feat_{i}" for i in range(16)
    ]
    return pd.DataFrame(rows, columns=cols)


def main():
    print("Processing HAR70+ ...")
    har70_df = process_har70plus()
    print(f"  {len(har70_df)} windows")

    print("Processing UCI HAR ...")
    uci_df = process_uci_har()
    print(f"  {len(uci_df)} windows")

    combined = pd.concat([har70_df, uci_df], ignore_index=True)
    combined = combined.dropna().drop_duplicates(
        subset=[c for c in combined.columns if c.startswith("feat_")]
    )

    out_path = OUT_DIR / "activity_features.parquet"
    combined.to_parquet(out_path, index=False)

    print(f"\nSaved {len(combined)} rows to {out_path}")
    print("\nFine-label distribution:")
    print(combined["fine_label"].value_counts())
    print("\nActivity-bucket distribution:")
    print(combined["activity_bucket"].value_counts())
    print("\nSource distribution:")
    print(combined["source"].value_counts())


if __name__ == "__main__":
    main()
