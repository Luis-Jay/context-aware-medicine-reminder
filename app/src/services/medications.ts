import AsyncStorage from "@react-native-async-storage/async-storage";
import { writeMedicationRecord, markMedicationRemoved } from "./firebase";
import type { MedicineGroup } from "../study/medicineCatalog";

const MEDICATIONS_KEY = "medreminder.medications";

export interface Medication {
  id: string;
  name: string;
  /** Scheduled times of day, "HH:mm" 24-hour, e.g. "08:00". */
  times: string[];
  /** Table 2 catalog id (study/medicineCatalog.ts). */
  catalogId?: string;
  /**
   * Delay group from Table 2. Group C may be delayed up to 30 min (context-aware
   * version only); Group B is always delivered at the scheduled time. Records
   * without a group (saved before groups existed) are treated as Group B -- the
   * stricter, never-delayed rule.
   */
  group?: MedicineGroup;
}

export function effectiveGroup(med: Pick<Medication, "group">): MedicineGroup {
  return med.group === "C" ? "C" : "B";
}

export async function getMedications(): Promise<Medication[]> {
  const raw = await AsyncStorage.getItem(MEDICATIONS_KEY);
  return raw ? (JSON.parse(raw) as Medication[]) : [];
}

/** Re-enrollment: clears this phone's medicine list (records already in Firebase are kept). */
export async function clearMedications(): Promise<void> {
  await AsyncStorage.removeItem(MEDICATIONS_KEY);
}

async function saveMedications(meds: Medication[]): Promise<void> {
  await AsyncStorage.setItem(MEDICATIONS_KEY, JSON.stringify(meds));
}

export async function addMedication(input: { name: string; times: string[]; catalogId: string; group: MedicineGroup }): Promise<Medication> {
  const meds = await getMedications();
  const med: Medication = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, ...input };
  await saveMedications([...meds, med]);
  // Study record of the medicine list; a sync failure must not block the reminder itself.
  await writeMedicationRecord({
    medicationId: med.id, name: med.name, catalogId: med.catalogId ?? null, medicineGroup: input.group,
    times: med.times, addedAt: Date.now(), removedAt: null,
  }).catch(() => {});
  return med;
}

export async function updateMedication(id: string, patch: Partial<Pick<Medication, "name" | "times" | "group">>): Promise<void> {
  const meds = await getMedications();
  await saveMedications(meds.map((m) => (m.id === id ? { ...m, ...patch } : m)));
}

export async function removeMedication(id: string): Promise<void> {
  const meds = await getMedications();
  await saveMedications(meds.filter((m) => m.id !== id));
  await markMedicationRemoved(id, Date.now()).catch(() => {});
}

/** Parses "HH:mm" into { hour, minute }; returns null if malformed. */
export function parseTimeOfDay(hhmm: string): { hour: number; minute: number } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}
