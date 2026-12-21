/**
 * The two parallel groups of the between-subjects design (Ch.III C).
 * In the consent form they are called the "adaptive version" and the
 * "fixed-time version".
 */
export type StudyArm = "context-aware" | "fixed-time";

export const ARM_LABEL: Record<StudyArm, string> = {
  "context-aware": "Adaptive version",
  "fixed-time": "Fixed-time version",
};

/** The context-aware version is the only one that senses location/motion. */
export function armUsesSensing(arm: StudyArm): boolean {
  return arm === "context-aware";
}
