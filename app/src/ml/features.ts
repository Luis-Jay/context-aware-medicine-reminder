/**
 * Mirrors window_features() in ml/scripts/preprocess_activity_data.py exactly:
 * for each axis, [mean, std, var, min, max] (population std/var, ddof=0),
 * followed by one signal-magnitude-area value across all three axes.
 * Order must match activity_model.json's feature_names (feat_0..feat_15).
 */

export interface AccelSample {
  x: number;
  y: number;
  z: number;
}

function axisStats(values: number[]): [number, number, number, number, number] {
  const n = values.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / n;
  const std = Math.sqrt(variance);
  const min = Math.min(...values);
  const max = Math.max(...values);
  return [mean, std, variance, min, max];
}

export function windowFeatures(samples: AccelSample[]): number[] {
  if (samples.length === 0) {
    throw new Error("windowFeatures requires at least one sample");
  }
  const xs = samples.map((s) => s.x);
  const ys = samples.map((s) => s.y);
  const zs = samples.map((s) => s.z);

  const feats: number[] = [...axisStats(xs), ...axisStats(ys), ...axisStats(zs)];

  const sma =
    samples.reduce((sum, s) => sum + Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z), 0) /
    samples.length;
  feats.push(sma);

  return feats;
}
