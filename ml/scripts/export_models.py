"""
Exports both trained Random Forest models for deployment:

1. m2cgen -> a self-contained JavaScript function, embedded directly in the
   React Native app. This is the primary on-device inference path for both
   Android and iOS -- see docs/ml-deployment-decision.md for why TFLite was
   dropped (TF-DF/YDF Random Forest models cannot be converted to TFLite;
   confirmed via the official TF-DF forum, JAX->TFLite path exists but is
   GBT-only).

2. Core ML (.mlmodel) -> optional native iOS path via coremltools, kept as
   an alternative/fallback since scikit-learn RF conversion is natively
   supported there (unlike TFLite).
"""

import json
import joblib
import m2cgen as m2c
import coremltools as ct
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


def export_js(model, name: str, feature_names: list[str]):
    code = m2c.export_to_javascript(model, function_name=f"score_{name}")
    header = (
        f"// Auto-generated from {name}_rf_sklearn.joblib via m2cgen. Do not hand-edit.\n"
        f"// Input: array of {len(feature_names)} floats in this exact order:\n"
        f"// {feature_names}\n"
        f"// Output: [P(class_0), P(class_1)] for binary classifiers.\n\n"
    )
    out_path = EXPORT_DIR / f"{name}_model.js"
    out_path.write_text(header + code)
    print(f"Wrote {out_path} ({out_path.stat().st_size} bytes)")


def export_coreml(model, name: str, feature_names: list[str], class_labels):
    try:
        coreml_model = ct.converters.sklearn.convert(
            model, input_features=feature_names, output_feature_names=f"{name}_label"
        )
        out_path = EXPORT_DIR / f"{name.capitalize()}Model.mlmodel"
        coreml_model.save(str(out_path))
        print(f"Wrote {out_path}")
    except Exception as e:
        print(f"Core ML export FAILED for {name}: {e}")


def main():
    activity_model = joblib.load(MODEL_DIR / "activity_rf_sklearn.joblib")
    adherence_model = joblib.load(MODEL_DIR / "adherence_rf_sklearn.joblib")

    export_js(activity_model, "activity", ACTIVITY_FEATURE_NAMES)
    export_js(adherence_model, "adherence", ADHERENCE_FEATURE_NAMES)

    export_coreml(activity_model, "activity", ACTIVITY_FEATURE_NAMES, [0, 1])
    export_coreml(adherence_model, "adherence", ADHERENCE_FEATURE_NAMES, [0, 1])


if __name__ == "__main__":
    main()
