/**
 * Table 2 (Ch.III Section E) -- "Medicines Included and Their Delay Groups",
 * from the clinical assessment by J. M. A. Jamorabon, MD (Appendix A).
 *
 *   Group C  timing-flexible: the Adaptive Delay Module may postpone the
 *            reminder by up to 30 minutes (context-aware version only).
 *   Group B  tied to a meal, an empty stomach, or other medicines:
 *            0-minute deferral -- delivered at the scheduled time in BOTH versions.
 *   "B_OR_C" set by the dispensed product's label: Group B if the label sets a
 *            meal, empty-stomach, or separation requirement; Group C otherwise.
 *   Group A  excluded from the study (incl. entries marked "provisional").
 *
 * When one reminder covers medicines from different groups, or a combination
 * tablet contains medicines from different groups, the stricter rule applies
 * (B is stricter than C).
 */

export type MedicineGroup = "B" | "C";
export type CatalogGroup = MedicineGroup | "B_OR_C" | "A";

export interface CatalogEntry {
  id: string;
  name: string;
  condition: string;
  timing: string;
  group: CatalogGroup;
  /** Reviewer condition for "C (conditional: ...)" / "B (conditional: ...)" rows. */
  conditional?: string;
}

const e = (id: string, name: string, condition: string, timing: string, group: CatalogGroup, conditional?: string): CatalogEntry =>
  ({ id, name, condition, timing, group, conditional });

export const MEDICINE_CATALOG: CatalogEntry[] = [
  // Group C
  e("amlodipine", "Amlodipine", "Hypertension", "Once daily; no required meal timing", "C"),
  e("losartan", "Losartan", "Hypertension", "Once daily; with or without food", "C"),
  e("valsartan", "Valsartan", "Hypertension", "Consistent administration; verify formulation", "C"),
  e("telmisartan", "Telmisartan", "Hypertension", "Once daily; with or without food", "C"),
  e("irbesartan", "Irbesartan", "Hypertension", "Once daily; with or without food", "C"),
  e("candesartan", "Candesartan", "Hypertension", "Once daily; with or without food", "C"),
  e("olmesartan", "Olmesartan", "Hypertension", "Once daily; with or without food", "C"),
  e("lisinopril", "Lisinopril", "Hypertension", "Once daily; not meal dependent", "C"),
  e("enalapril", "Enalapril", "Hypertension", "Once or twice daily as prescribed; keep dose intervals", "C"),
  e("ramipril", "Ramipril", "Hypertension", "Once or twice daily as prescribed", "C"),
  e("benazepril", "Benazepril", "Hypertension", "Once or twice daily as prescribed", "C"),
  e("hydrochlorothiazide", "Hydrochlorothiazide", "Hypertension", "Morning dosing often preferred", "C"),
  e("indapamide", "Indapamide", "Hypertension", "Usually morning; no strict meal requirement", "C"),
  e("atenolol", "Atenolol", "Hypertension", "Consistent daily administration", "C"),
  e("bisoprolol", "Bisoprolol", "Hypertension", "Once daily; not meal dependent", "C"),
  e("sitagliptin", "Sitagliptin", "Type 2 diabetes", "Once daily; with or without food", "C"),
  e("linagliptin", "Linagliptin", "Type 2 diabetes", "Once daily; with or without food", "C"),
  e("saxagliptin", "Saxagliptin", "Type 2 diabetes", "Once daily; with or without food", "C"),
  e("pioglitazone", "Pioglitazone", "Type 2 diabetes", "Once daily; with or without food", "C"),
  e("dapagliflozin", "Dapagliflozin", "Type 2 diabetes", "Once daily, usually morning; no strict meal requirement", "C"),
  e("empagliflozin", "Empagliflozin", "Type 2 diabetes", "Once daily, morning; with or without food", "C"),
  e("montelukast", "Montelukast", "Asthma (oral)", "Once daily, evening; not for acute attacks", "C"),
  e("methimazole", "Methimazole", "Hyperthyroidism", "Once daily or divided doses as prescribed", "C", "stable disease and schedule"),
  e("diltiazem-er", "Diltiazem (ER)", "Hypertension", "Instructions differ by extended-release product", "C", "verify product"),
  e("doxazosin", "Doxazosin", "Hypertension", "Once daily; caution with new starts and dose increases", "C", "stable maintenance dose only"),
  e("methyldopa", "Methyldopa", "Hypertension", "Two or three times daily; keep prescribed intervals", "C", "keep intervals"),
  // Group B or C, set by the dispensed product's label
  e("nifedipine-er", "Nifedipine (ER)", "Hypertension", "Differs by product; some (e.g., Adalat CC) require an empty stomach", "B_OR_C"),
  e("chlorthalidone", "Chlorthalidone", "Hypertension", "Usually morning; some products specify with food", "B_OR_C"),
  e("metoprolol-succinate-er", "Metoprolol succinate (ER)", "Hypertension", "Some labels: with or immediately after meals", "B_OR_C"),
  e("propranolol", "Propranolol", "Hypertension; hyperthyroid symptoms", "With or without food, but consistently", "B_OR_C"),
  // Group B
  e("metformin-ir", "Metformin (IR)", "Type 2 diabetes", "With meals", "B"),
  e("metformin-er", "Metformin (ER)", "Type 2 diabetes", "With the evening meal", "B"),
  e("glimepiride", "Glimepiride", "Type 2 diabetes", "With breakfast or the first main meal", "B"),
  e("gliclazide", "Gliclazide", "Type 2 diabetes", "MR form generally with breakfast; verify IR or MR", "B"),
  e("glibenclamide", "Glibenclamide (glyburide)", "Type 2 diabetes", "With breakfast or the first main meal", "B"),
  e("canagliflozin", "Canagliflozin", "Type 2 diabetes", "Before the first meal of the day", "B"),
  e("repaglinide", "Repaglinide", "Type 2 diabetes", "Within 30 minutes before meals; skipped if the meal is skipped", "B"),
  e("acarbose", "Acarbose", "Type 2 diabetes", "With the first bite of each main meal", "B"),
  e("semaglutide-oral", "Semaglutide (oral)", "Type 2 diabetes", "Morning, empty stomach, up to 120 mL water; wait at least 30 minutes before food, drinks or other oral medicines", "B"),
  e("levothyroxine", "Levothyroxine", "Hypothyroidism", "30–60 minutes before breakfast; at least 4 hours apart from calcium or iron", "B"),
  e("zafirlukast", "Zafirlukast", "Asthma (oral)", "At least 1 hour before or 2 hours after meals", "B"),
  e("carvedilol", "Carvedilol", "Hypertension", "With food", "B"),
  e("spironolactone", "Spironolactone", "Hypertension", "Consistent with respect to food", "B"),
  e("verapamil-er", "Verapamil (ER)", "Hypertension", "Differs by product (e.g., Calan SR with food)", "B", "verify product"),
  // Group A -- excluded (listed so screening can reject them explicitly)
  e("theophylline-er", "Theophylline (ER)", "Asthma (oral)", "Narrow therapeutic range", "A"),
  e("doxofylline", "Doxofylline", "Asthma (oral)", "Needs product-specific review (provisional)", "A"),
  e("clonidine", "Clonidine", "Hypertension", "Interruption may cause rebound hypertension", "A"),
  e("propylthiouracil", "Propylthiouracil (PTU)", "Hyperthyroidism", "Divided doses (provisional)", "A"),
  e("liothyronine", "Liothyronine", "Hypothyroidism", "Narrow therapeutic index (provisional)", "A"),
];

/** Medicines a participant may add: Groups B, C, and label-dependent B-or-C. Group A is excluded. */
export const SELECTABLE_MEDICINES = MEDICINE_CATALOG.filter((m) => m.group !== "A");
export const EXCLUDED_MEDICINES = MEDICINE_CATALOG.filter((m) => m.group === "A");

export function findCatalogEntry(id: string): CatalogEntry | undefined {
  return MEDICINE_CATALOG.find((m) => m.id === id);
}

/**
 * Resolves the delay group for a selected medicine. For "B_OR_C" entries the
 * dispensed product's label decides: any meal, empty-stomach, or separation
 * requirement -> B, otherwise C. Group A can never be resolved (excluded).
 */
export function resolveGroup(entry: CatalogEntry, labelHasTimingRequirement: boolean | null): MedicineGroup | null {
  if (entry.group === "A") return null;
  if (entry.group === "B_OR_C") {
    if (labelHasTimingRequirement === null) return null;
    return labelHasTimingRequirement ? "B" : "C";
  }
  return entry.group;
}

/** The stricter of several groups: any B makes the whole reminder Group B. */
export function strictestGroup(groups: (MedicineGroup | undefined)[]): MedicineGroup {
  return groups.some((g) => g !== "C") ? "B" : "C";
}
