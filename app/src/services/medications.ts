import AsyncStorage from "@react-native-async-storage/async-storage";

const MEDICATIONS_KEY = "medreminder.medications";

export interface Medication {
  id: string;
  name: string;
  /** Scheduled times of day, "HH:mm" 24-hour, e.g. "08:00". */
  times: string[];
}

export async function getMedications(): Promise<Medication[]> {
  const raw = await AsyncStorage.getItem(MEDICATIONS_KEY);
  return raw ? (JSON.parse(raw) as Medication[]) : [];
}

async function saveMedications(meds: Medication[]): Promise<void> {
  await AsyncStorage.setItem(MEDICATIONS_KEY, JSON.stringify(meds));
}

export async function addMedication(name: string, times: string[]): Promise<Medication> {
  const meds = await getMedications();
  const med: Medication = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, name, times };
  await saveMedications([...meds, med]);
  return med;
}

export async function updateMedication(id: string, patch: Partial<Pick<Medication, "name" | "times">>): Promise<void> {
  const meds = await getMedications();
  await saveMedications(meds.map((m) => (m.id === id ? { ...m, ...patch } : m)));
}

export async function removeMedication(id: string): Promise<void> {
  const meds = await getMedications();
  await saveMedications(meds.filter((m) => m.id !== id));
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
