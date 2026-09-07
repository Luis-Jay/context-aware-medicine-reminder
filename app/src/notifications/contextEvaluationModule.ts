import { predictAdherence } from "../ml/models";
import { combineDecision } from "../rules/adherenceRules";
import { ReminderContext } from "./types";

/**
 * Context Evaluation Module (Ch.III Section G.3). Feeds the detected
 * context to both the Random Forest classifier and the rule-based expert
 * system, and classifies the moment as favorable/unfavorable per the
 * notification decision logic in Ch.III Section I: reminder sent if
 * EITHER classifier probability >= 0.70 OR the strict rule is satisfied.
 * The classifier and rule logic themselves already live in ml/models.ts
 * and rules/adherenceRules.ts (shared with the debug shell); this module
 * is the point where they're wired together for the live pipeline.
 */

export interface ContextEvaluation {
  favorable: boolean;
  classifierProbability: number;
  ruleFavorable: boolean;
}

export function evaluateContext(context: ReminderContext, threshold = 0.7): ContextEvaluation {
  const classifierProbability = predictAdherence(context);
  const combined = combineDecision(context, classifierProbability, threshold);
  return {
    favorable: combined.sendReminder,
    classifierProbability,
    ruleFavorable: combined.rule.favorable,
  };
}
