/**
 * Rule-based expert system for medication reminder delivery.
 *
 * Implements the IF-THEN logic from Thesis Chapter III:
 *   IF location = home AND activity = stationary AND time_window = routine_period
 *   THEN send_reminder
 *
 * ROUTINE_PEAK_HOURS and ROUTINE_TOLERANCE_HR define the "routine period"
 * used by both the rule engine and the Random Forest comparison (RQ2).
 */

export type ActivityState = "stationary" | "walking" | "running" | "in_vehicle";

export interface ReminderContext {
  locationHome: boolean;
  activity: ActivityState;
  hour: number; // 0-23, may be fractional
  dayOfWeek: number; // 0-6
  recentAdherenceRate: number; // 0-1
}

export interface RuleEvaluation {
  favorable: boolean;
  isRoutinePeriod: boolean;
  reasons: string[];
}

const ROUTINE_PEAK_HOURS = [8, 12, 18, 20];
const ROUTINE_TOLERANCE_HR = 1.0;

function circularHourDistance(hour: number, peak: number): number {
  const diff = Math.abs(hour - peak);
  return Math.min(diff, 24 - diff);
}

export function isRoutinePeriod(hour: number): boolean {
  return ROUTINE_PEAK_HOURS.some(
    (peak) => circularHourDistance(hour, peak) <= ROUTINE_TOLERANCE_HR
  );
}

/**
 * Evaluates the strict rule-based condition. This is deliberately
 * conservative (high precision, low recall) -- see ml/models/exported
 * adherence_model_metrics.json for the measured comparison against the
 * Random Forest on the same held-out contexts.
 */
export function evaluateRule(context: ReminderContext): RuleEvaluation {
  const routine = isRoutinePeriod(context.hour);
  const reasons: string[] = [];

  if (!context.locationHome) reasons.push("user is not at home");
  if (context.activity !== "stationary") reasons.push(`user is ${context.activity}, not stationary`);
  if (!routine) reasons.push("outside routine time window");

  return {
    favorable: context.locationHome && context.activity === "stationary" && routine,
    isRoutinePeriod: routine,
    reasons,
  };
}

/**
 * Combines the rule engine with the ML classifier's probability output,
 * per Chapter III's Notification Decision Logic: a reminder fires if
 * EITHER the classifier score clears the threshold OR the strict rule
 * is satisfied. Takes the classifier probability as a plain number so
 * this module has no dependency on the ML pipeline itself.
 */
export function combineDecision(
  context: ReminderContext,
  classifierProbability: number,
  threshold = 0.7
): { sendReminder: boolean; rule: RuleEvaluation; classifierFavorable: boolean } {
  const rule = evaluateRule(context);
  const classifierFavorable = classifierProbability >= threshold;
  return {
    sendReminder: rule.favorable || classifierFavorable,
    rule,
    classifierFavorable,
  };
}
