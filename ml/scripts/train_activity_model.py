"""
Trains the activity-recognition sub-model (stationary vs walking) on the
windowed feature table produced by preprocess_activity_data.py.

Uses a subject-wise train/test split (not a naive row-wise split) because
overlapping sliding windows from the same subject are highly correlated;
splitting by row would leak near-duplicate windows across train/test and
inflate the reported F1/accuracy.
"""

import json
import numpy as np
import pandas as pd
from pathlib import Path
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import GroupShuffleSplit, RandomizedSearchCV, GroupKFold
from sklearn.metrics import (
    precision_score, recall_score, f1_score, roc_auc_score,
    confusion_matrix, classification_report,
)
import joblib

DATA_DIR = Path(__file__).resolve().parents[1] / "data" / "processed"
MODEL_DIR = Path(__file__).resolve().parents[1] / "models"
MODEL_DIR.mkdir(parents=True, exist_ok=True)

FEATURE_COLS = [f"feat_{i}" for i in range(16)]
LABEL_COL = "activity_bucket"
GROUP_COL = "subject_id"


def main():
    df = pd.read_parquet(DATA_DIR / "activity_features.parquet")
    df["group"] = df["source"] + "_" + df[GROUP_COL].astype(str)

    X = df[FEATURE_COLS].to_numpy()
    y = (df[LABEL_COL] == "walking").astype(int).to_numpy()
    groups = df["group"].to_numpy()

    splitter = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)
    train_idx, test_idx = next(splitter.split(X, y, groups))
    X_train, X_test = X[train_idx], X[test_idx]
    y_train, y_test = y[train_idx], y[test_idx]
    groups_train = groups[train_idx]

    print(f"Train windows: {len(X_train)} | Test windows: {len(X_test)}")
    print(f"Train subjects: {len(set(groups_train))} | Test subjects: {len(set(groups[test_idx]))}")

    param_dist = {
        "n_estimators": [50, 100, 150, 200, 300],
        "max_depth": [5, 10, 15, 20, 30, None],
        "min_samples_leaf": [1, 2, 4, 6, 10],
    }

    base_clf = RandomForestClassifier(random_state=42, n_jobs=-1)
    cv = GroupKFold(n_splits=5)
    search = RandomizedSearchCV(
        base_clf, param_dist, n_iter=20, cv=cv, scoring="f1",
        random_state=42, n_jobs=-1,
    )
    search.fit(X_train, y_train, groups=groups_train)
    clf = search.best_estimator_
    print(f"\nBest params: {search.best_params_}")
    print(f"Best CV F1: {search.best_score_:.4f}")

    y_pred = clf.predict(X_test)
    y_proba = clf.predict_proba(X_test)[:, 1]

    metrics = {
        "precision": precision_score(y_test, y_pred),
        "recall": recall_score(y_test, y_pred),
        "f1": f1_score(y_test, y_pred),
        "auc_roc": roc_auc_score(y_test, y_proba),
    }

    print("\n=== Held-out test performance (subject-wise split) ===")
    for k, v in metrics.items():
        print(f"{k}: {v:.4f}")
    print("\nConfusion matrix (rows=true, cols=pred; 0=stationary, 1=walking):")
    print(confusion_matrix(y_test, y_pred))
    print("\n" + classification_report(y_test, y_pred, target_names=["stationary", "walking"]))

    gate_passed = bool(metrics["f1"] >= 0.85)
    print(f"\nF1 >= 0.85 gate: {'PASSED' if gate_passed else 'FAILED'}")

    joblib.dump(clf, MODEL_DIR / "activity_rf_sklearn.joblib")
    with open(MODEL_DIR / "activity_model_metrics.json", "w") as f:
        json.dump({**metrics, "gate_passed": gate_passed, "best_params": search.best_params_}, f, indent=2)

    print(f"\nSaved model to {MODEL_DIR / 'activity_rf_sklearn.joblib'}")
    print(f"Saved metrics to {MODEL_DIR / 'activity_model_metrics.json'}")


if __name__ == "__main__":
    main()
