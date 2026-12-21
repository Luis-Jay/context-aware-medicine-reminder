import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Platform } from "react-native";
import { useLocation, useAccelerometerWindow, LocationState } from "../services/sensors";
import { WithdrawalReason, setActiveParticipant, writeWithdrawalRecord, writeParticipantProfile, writeConsentRecord, claimParticipantCode, clearLocalReminderEvents } from "../services/firebase";
import { clearMedications } from "../services/medications";
import { useNotificationEngine, NotificationEngine } from "../notifications/notificationEngine";
import { cancelAllReminderNotifications } from "../notifications/pushService";
import { loadParticipant, saveParticipant, clearParticipant, ParticipantState } from "./participant";
import { StudyArm, armUsesSensing } from "./types";

/**
 * App-wide study state: the enrolled participant, the version they chose,
 * the single sensor stream, and the single notification engine. Screens read
 * everything through useStudy() so only one engine and one location watcher
 * ever run.
 */

interface StudyContextValue {
  loading: boolean;
  participant: ParticipantState | null;
  arm: StudyArm;
  /** True once enrolled, compatibility-checked, and not withdrawn. */
  active: boolean;
  /** Location/motion are sensed only in the context-aware version while active. */
  sensing: boolean;
  location: LocationState;
  engine: NotificationEngine;
  completeEnrollment: (state: ParticipantState) => Promise<void>;
  updateParticipant: (patch: Partial<Pick<ParticipantState, "consentReceiptViewedAt" | "compatibilityCheckedAt">>) => Promise<void>;
  withdraw: (reason?: WithdrawalReason) => Promise<void>;
  resetEnrollmentForDevelopment: () => Promise<void>;
}

const StudyContext = createContext<StudyContextValue | null>(null);

export function StudyProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [participant, setParticipant] = useState<ParticipantState | null>(null);

  useEffect(() => {
    loadParticipant()
      .then((p) => {
        if (p) setActiveParticipant(p.code, p.arm);
        setParticipant(p);
      })
      .finally(() => setLoading(false));
  }, []);

  const arm: StudyArm = participant?.arm ?? "context-aware";
  const active = !!participant && participant.compatibilityCheckedAt !== null && participant.withdrawnAt === null;
  const sensing = active && armUsesSensing(arm);

  const location = useLocation(5000, sensing);
  // Accelerometer (50 Hz) feeds only the engine; it is deliberately kept out
  // of the context value so screens don't re-render at sensor rate.
  // 20 ms = 50 Hz, the sample rate the activity model was trained on (2 s windows of 100 samples).
  const accel = useAccelerometerWindow(20, sensing);
  const engine = useNotificationEngine({
    enabled: active,
    arm,
    snapshot: { coords: location.coords, accelFeatures: accel.features },
  });

  const persist = useCallback(async (next: ParticipantState) => {
    await saveParticipant(next);
    setParticipant(next);
  }, []);

  const completeEnrollment = useCallback(async (state: ParticipantState) => {
    await claimParticipantCode(state.code);
    setActiveParticipant(state.code, state.arm);
    await writeConsentRecord({
      participantCode: state.code,
      typedName: state.consent.typedName,
      consentVersion: state.consent.version,
      consentedAt: state.consent.consentedAt,
      comprehensionAttempts: state.consent.comprehensionAttempts,
    });
    await writeParticipantProfile({
      arm: state.arm,
      allocatedArm: state.allocatedArm ?? null,
      armSource: "participant-choice",
      enrolledAt: state.enrolledAt,
      platform: Platform.OS,
      osVersion: String(Platform.Version),
    });
    await persist(state);
  }, [persist]);

  const updateParticipant = useCallback(async (patch: Partial<Pick<ParticipantState, "consentReceiptViewedAt" | "compatibilityCheckedAt">>) => {
    if (!participant) return;
    await persist({ ...participant, ...patch });
  }, [participant, persist]);

  /**
   * Withdrawal (Ch.III J): (a) stop background sensing -- `active` turns false,
   * which disables the location watcher, accelerometer, and engine; (b) cancel
   * every scheduled reminder; (c) write the withdrawal record.
   */
  const withdraw = useCallback(async (reason?: WithdrawalReason) => {
    if (!participant) return;
    const withdrawnAt = Date.now();
    await persist({ ...participant, withdrawnAt });
    await cancelAllReminderNotifications().catch(() => {});
    await writeWithdrawalRecord(withdrawnAt, reason).catch(() => {});
  }, [participant, persist]);

  /** Re-enrollment (hidden researcher tool in Settings, and the developer screen). */
  const resetEnrollmentForDevelopment = useCallback(async () => {
    await cancelAllReminderNotifications().catch(() => {});
    await clearMedications().catch(() => {});
    await clearLocalReminderEvents().catch(() => {});
    await clearParticipant();
    setParticipant(null);
  }, []);

  const value = useMemo<StudyContextValue>(() => ({
    loading, participant, arm, active, sensing, location, engine,
    completeEnrollment, updateParticipant, withdraw, resetEnrollmentForDevelopment,
  }), [loading, participant, arm, active, sensing, location, engine, completeEnrollment, updateParticipant, withdraw, resetEnrollmentForDevelopment]);

  return <StudyContext.Provider value={value}>{children}</StudyContext.Provider>;
}

export function useStudy(): StudyContextValue {
  const ctx = useContext(StudyContext);
  if (!ctx) throw new Error("useStudy must be used inside <StudyProvider>");
  return ctx;
}
