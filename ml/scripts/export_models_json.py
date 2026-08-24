"""
Exports both trained Random Forest models as compact JSON tree structures,
paired with a small generic JS tree-walker (see app-side runtime, written
separately). This replaces the m2cgen JS code-gen approach, which produced
10MB+ single functions (one nested if/else per tree node) -- too large to
safely ship in a React Native bundle and at real risk of exceeding JS engine
function-size limits (notably Hermes, RN's default engine).

JSON tree format per node: [feature_idx, threshold, left_idx, right_idx]
for internal nodes, or [-1, leaf_value] for leaves. Flat array per tree,
index 0 is the root. This is a direct dump of sklearn's
`tree_.feature/threshold/children_left/children_right/value` arrays.
"""

import json
import joblib
import numpy as np
from pathlib import Path

MODEL_DIR = Path(__file__).resolve().parents[1] / "models"
EXPORT_DIR = MODEL_DIR / "exported"
EXPORT_DIR.mkdir(parents=True, exist_ok=True)

ACTIVITY_FEATURE_NAMES = [f"feat_{i}" for i in range(16)]
ADHERENCE_FEATURE_NAMES = [
    "location_home",
    "activity_stationary", "activity_walking", "activity_running", "activity_in_vehicle",
    "hour", "is_routine_period", "day_of_week", "recent_adherence_rate",
]


def tree_to_json(tree):
    nodes = []
    n_nodes = tree.node_count
    for i in range(n_nodes):
        if tree.children_left[i] == -1:
            proba = tree.value[i][0]
            p1 = float(proba[1] / proba.sum()) if len(proba) > 1 else float(proba[0])
            nodes.append({"leaf": True, "p1": round(p1, 6)})
        else:
            nodes.append({
                "leaf": False,
                "f": int(tree.feature[i]),
                "t": round(float(tree.threshold[i]), 6),
                "l": int(tree.children_left[i]),
                "r": int(tree.children_right[i]),
            })
    return nodes


def forest_to_json(model, feature_names):
    return {
        "feature_names": feature_names,
        "n_trees": len(model.estimators_),
        "trees": [tree_to_json(est.tree_) for est in model.estimators_],
    }


def main():
    activity_model = joblib.load(MODEL_DIR / "activity_rf_sklearn.joblib")
    adherence_model = joblib.load(MODEL_DIR / "adherence_rf_sklearn.joblib")

    for name, model, feature_names in [
        ("activity", activity_model, ACTIVITY_FEATURE_NAMES),
        ("adherence", adherence_model, ADHERENCE_FEATURE_NAMES),
    ]:
        data = forest_to_json(model, feature_names)
        out_path = EXPORT_DIR / f"{name}_model.json"
        with open(out_path, "w") as f:
            json.dump(data, f, separators=(",", ":"))
        size_kb = out_path.stat().st_size / 1024
        print(f"Wrote {out_path} ({size_kb:.1f} KB, {data['n_trees']} trees)")


if __name__ == "__main__":
    main()
