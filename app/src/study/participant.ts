import AsyncStorage from "@react-native-async-storage/async-storage";
import type { StudyArm } from "./types";

/**
 * The participant's enrollment state on this device. The participant code
 * is the anonymous identifier used on every study record (Ch.III J); the
 * typed name lives only in the consent record.
 */
export interface ParticipantState {
  code: string;
  /** The version the participant chose at enrollment and is using. */
  arm: StudyArm;
  /** The version originally allocated to this code in allocations/ (kept for analysis). */
  allocatedArm?: StudyArm;
  consent: {
    version: string;
    typedName: string;
    consentedAt: number;
    comprehensionAttempts: number;
  };
  enrolledAt: number;
  /** Set when the participant leaves the executed-consent confirmation screen. */
  consentReceiptViewedAt: number | null;
  compatibilityCheckedAt: number | null;
  withdrawnAt: number | null;
}

const PARTICIPANT_KEY = "medreminder.participant";

export async function loadParticipant(): Promise<ParticipantState | null> {
  const raw = await AsyncStorage.getItem(PARTICIPANT_KEY);
  return raw ? (JSON.parse(raw) as ParticipantState) : null;
}

export async function saveParticipant(state: ParticipantState): Promise<void> {
  await AsyncStorage.setItem(PARTICIPANT_KEY, JSON.stringify(state));
}

/** Development-only reset (Developer Tools): clears enrollment so onboarding runs again. */
export async function clearParticipant(): Promise<void> {
  await AsyncStorage.removeItem(PARTICIPANT_KEY);
}

/** Participant codes are issued by the researchers after screening, e.g. "P-0042". */
export function normalizeParticipantCode(input: string): string | null {
  const code = input.trim().toUpperCase().replace(/\s+/g, "");
  return /^[A-Z0-9-]{3,16}$/.test(code) ? code : null;
}
