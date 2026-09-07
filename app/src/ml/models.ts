/**
 * Loads the two trained Random Forest models (exported as compact JSON
 * trees by ml/scripts/export_models_json.py) and wraps forestPredict.js
 * with typed, app-specific prediction functions.
 *
 * Model JSON is loaded via require(), not `import ... from ".json"` --
 * TypeScript infers a full structural literal type for JSON imports,
 * which is expensive for multi-MB files with thousands of tree nodes.
 * require() returns `any`, avoiding that cost; we cast to the light
 * `Forest` interface below for our own type safety.
 */

import { ActivityState, isRoutinePeriod } from "../rules/adherenceRules";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const forestPredict = require("./forestPredict.js");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const activityModelData = require("./models/activity_model.json");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const adherenceModelData = require("./models/adherence_model.json");

export interface Forest {
  feature_names: string[];
  n_trees: number;
  trees: unknown[][];
}

const activityForest = activityModelData as Forest;
const adherenceForest = adherenceModelData as Forest;

export const ACTIVITY_FEATURE_COUNT = activityForest.feature_names.length;
export const ADHERENCE_FEATURE_NAMES = adherenceForest.feature_names;

/** P(walking) given a 16-dim window-feature vector from features.ts */
export function predictActivity(featureVector: number[]): number {
  return forestPredict.predictProba(activityForest, featureVector);
}

const ACTIVITY_WALKING_THRESHOLD = 0.5;

/**
 * Collapses the activity model's P(walking) into the coarse ActivityState
 * used by the rule engine and adherence model. The trained activity model
 * only discriminates stationary-vs-walking from a phone accelerometer, so
 * "running" and "in_vehicle" are not detected here -- a documented
 * simplification, not a placeholder for future work in this prototype.
 */
export function classifyActivity(featureVector: number[]): { probability: number; activity: ActivityState } {
  const probability = predictActivity(featureVector);
  return { probability, activity: probability >= ACTIVITY_WALKING_THRESHOLD ? "walking" : "stationary" };
}

export interface AdherenceInput {
  locationHome: boolean;
  activity: ActivityState;
  hour: number;
  dayOfWeek: number;
  recentAdherenceRate: number;
}

/** Builds the 9-dim adherence feature vector in the exact order the model was trained on. */
export function buildAdherenceFeatureVector(input: AdherenceInput): number[] {
  return [
    input.locationHome ? 1 : 0,
    input.activity === "stationary" ? 1 : 0,
    input.activity === "walking" ? 1 : 0,
    input.activity === "running" ? 1 : 0,
    input.activity === "in_vehicle" ? 1 : 0,
    input.hour,
    isRoutinePeriod(input.hour) ? 1 : 0,
    input.dayOfWeek,
    input.recentAdherenceRate,
  ];
}

/** P(favorable) for the main adherence model */
export function predictAdherence(input: AdherenceInput): number {
  return forestPredict.predictProba(adherenceForest, buildAdherenceFeatureVector(input));
}

export function getModelInfo(name: "activity" | "adherence"): { n_trees: number; feature_names: string[] } {
  const forest = name === "activity" ? activityForest : adherenceForest;
  return { n_trees: forest.n_trees, feature_names: forest.feature_names };
}
