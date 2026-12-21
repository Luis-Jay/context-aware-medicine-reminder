import React, { useState } from "react";
import { View, Text, TextInput, StyleSheet, Pressable } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import { PrimaryButton, SecondaryButton } from "../../components/Buttons";
import { colors, minTouchTarget, radii, spacing, type } from "../../theme";
import { useStudy } from "../../study/StudyContext";
import { normalizeParticipantCode } from "../../study/participant";
import { lookupAllocation } from "../../services/firebase";
import {
  CONSENT_SECTIONS,
  CONSENT_VERSION,
  COMPREHENSION_QUESTIONS,
  MEDICATION_DISCLAIMER,
  SUPPORT_EMAIL,
} from "../../study/consentContent";
import type { StudyArm } from "../../study/types";
import SpeedTestModal from "../../components/SpeedTestModal";

/**
 * Enrollment (Ch.III E): disclaimer -> participant code -> consent form ->
 * five-question comprehension check (wrong answers show the explanation and
 * the question is asked again) -> typed full name + "I agree". Consent is
 * recorded with a timestamp and the anonymous participant code. No sensor
 * data is collected before this completes.
 */

type Step = "welcome" | "code" | "consent" | "quiz" | "version" | "sign";

/** The two versions as the participant chooses between them (wording matches the consent form). */
const VERSION_CHOICES: { arm: StudyArm; title: string; icon: keyof typeof Ionicons.glyphMap; points: string[] }[] = [
  {
    arm: "context-aware",
    title: "Adaptive version",
    icon: "pulse",
    points: [
      "Uses your phone's location and motion to find a good moment.",
      "Reminders for timing-flexible medicines may come up to 30 minutes later if you seem busy.",
      "Asks for location and motion permission. Uses about 1–5 MB of data and 3–10% battery a day.",
    ],
  },
  {
    arm: "fixed-time",
    title: "Fixed-time version",
    icon: "alarm",
    points: [
      "Every reminder comes exactly at the time you set.",
      "Does not collect location or motion, and does not ask for those permissions.",
      "Uses only a little data to save your reminder log.",
    ],
  },
];

export default function EnrollmentScreen() {
  const { completeEnrollment } = useStudy();
  const [step, setStep] = useState<Step>("welcome");
  const [speedTest, setSpeedTest] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [code, setCode] = useState<string | null>(null);
  /** Version allocated to the code in allocations/ (recorded, not imposed). */
  const [allocatedArm, setAllocatedArm] = useState<StudyArm | null>(null);
  /** Version the participant chooses. */
  const [arm, setArm] = useState<StudyArm | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [questionIndex, setQuestionIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [showExplanation, setShowExplanation] = useState(false);
  const [attempts, setAttempts] = useState(0);

  const [typedName, setTypedName] = useState("");

  async function submitCode() {
    setError("");
    const normalized = normalizeParticipantCode(codeInput);
    if (!normalized) {
      setError("Please enter the participant code the researchers sent you (letters and numbers).");
      return;
    }
    setBusy(true);
    try {
      const allocation = await lookupAllocation(normalized);
      if (!allocation) {
        setError(`We could not find this participant code. Check the code, or e-mail ${SUPPORT_EMAIL}.`);
        return;
      }
      setCode(normalized);
      setAllocatedArm(allocation);
      setStep("consent");
    } catch (e) {
      setError(String(e).includes("CODE_ALREADY_USED")
        ? `This participant code is already in use on another phone. Please e-mail ${SUPPORT_EMAIL}.`
        : "We could not check your code. Please make sure you are connected to the internet and try again.");
    } finally {
      setBusy(false);
    }
  }

  function checkAnswer() {
    if (selected === null) return;
    setAttempts((a) => a + 1);
    const question = COMPREHENSION_QUESTIONS[questionIndex];
    if (selected !== question.correctIndex) {
      setShowExplanation(true);
      return;
    }
    setSelected(null);
    setShowExplanation(false);
    if (questionIndex + 1 < COMPREHENSION_QUESTIONS.length) setQuestionIndex(questionIndex + 1);
    else setStep("version");
  }

  async function agree() {
    setError("");
    const name = typedName.trim().replace(/\s+/g, " ");
    if (name.length < 3 || !name.includes(" ")) {
      setError("Please type your full name (first and last name).");
      return;
    }
    if (!code || !arm) return;
    setBusy(true);
    try {
      const now = Date.now();
      await completeEnrollment({
        code,
        arm,
        allocatedArm: allocatedArm ?? undefined,
        consent: { version: CONSENT_VERSION, typedName: name, consentedAt: now, comprehensionAttempts: attempts },
        enrolledAt: now,
        consentReceiptViewedAt: null,
        compatibilityCheckedAt: null,
        withdrawnAt: null,
      });
    } catch (e) {
      setError(String(e).includes("CODE_ALREADY_USED")
        ? `This participant code is already in use on another phone. Please e-mail ${SUPPORT_EMAIL}.`
        : "Your consent could not be saved. Please check your internet connection and try again.");
      setBusy(false);
    }
  }

  if (step === "welcome") {
    return (
      <Screen>
        <Text accessibilityRole="header" onLongPress={() => setSpeedTest(true)} style={type.greeting}>Welcome</Text>
          <SpeedTestModal visible={speedTest} onClose={() => setSpeedTest(false)} />
        <Text style={type.body}>
          This app is part of a 14-day research study on medication reminders by students of the University of Santo Tomas.
        </Text>
        <Card style={styles.notice}>
          <View style={styles.row}><Ionicons name="information-circle" size={26} color={colors.primary} /><Text style={type.subtitle}>Please read</Text></View>
          <Text style={type.body}>{MEDICATION_DISCLAIMER}</Text>
        </Card>
        <PrimaryButton label="Continue" icon="arrow-forward" onPress={() => setStep("code")} />
      </Screen>
    );
  }

  if (step === "code") {
    return (
      <Screen>
        <Text accessibilityRole="header" style={type.greeting}>Your participant code</Text>
        <Text style={type.bodyMuted}>The researchers sent you this code after you passed the screening questionnaire.</Text>
        <TextInput
          accessibilityLabel="Participant code"
          style={styles.input}
          value={codeInput}
          onChangeText={setCodeInput}
          autoCapitalize="characters"
          autoCorrect={false}
          placeholder="e.g. P-0042"
          placeholderTextColor={colors.textSecondary}
          editable={!busy}
        />
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <PrimaryButton label="Continue" icon="arrow-forward" onPress={submitCode} loading={busy} />
        <SecondaryButton label="Back" onPress={() => setStep("welcome")} disabled={busy} />
      </Screen>
    );
  }

  if (step === "consent") {
    return (
      <Screen>
        <Text accessibilityRole="header" style={type.greeting}>Informed consent</Text>
        <Text style={type.bodyMuted}>Please read the whole form. Next, you will answer five short questions about it.</Text>
        {CONSENT_SECTIONS.map((section) => (
          <Card key={section.heading} style={styles.section}>
            <Text accessibilityRole="header" style={type.subtitle}>{section.heading}</Text>
            <Text style={type.body}>{section.body}</Text>
          </Card>
        ))}
        <Card style={styles.section}>
          <Text accessibilityRole="header" style={type.subtitle}>Medication reminder disclaimer</Text>
          <Text style={type.body}>{MEDICATION_DISCLAIMER}</Text>
        </Card>
        <Text style={type.caption}>{CONSENT_VERSION}</Text>
        <PrimaryButton label="I have read the form" icon="checkmark" onPress={() => setStep("quiz")} />
      </Screen>
    );
  }

  if (step === "quiz") {
    const question = COMPREHENSION_QUESTIONS[questionIndex];
    return (
      <Screen>
        <Text style={type.caption}>Question {questionIndex + 1} of {COMPREHENSION_QUESTIONS.length} · {question.topic}</Text>
        <Text accessibilityRole="header" style={type.title}>{question.question}</Text>
        <View accessibilityRole="radiogroup" style={styles.options}>
          {question.options.map((option, i) => {
            const checked = selected === i;
            return (
              <Pressable
                key={option}
                accessibilityRole="radio"
                accessibilityState={{ checked }}
                accessibilityLabel={option}
                onPress={() => { setSelected(i); setShowExplanation(false); }}
                style={[styles.option, checked && styles.optionSelected]}
              >
                <Ionicons name={checked ? "radio-button-on" : "radio-button-off"} size={26} color={checked ? colors.textOnPrimary : colors.primary} />
                <Text style={[type.body, styles.optionText, checked && { color: colors.textOnPrimary }]}>{option}</Text>
              </Pressable>
            );
          })}
        </View>
        {showExplanation && (
          <Card style={styles.explanation}>
            <Text accessibilityRole="alert" style={type.subtitle}>Not quite. Here is the explanation:</Text>
            <Text style={type.body}>{question.explanation}</Text>
            <Text style={type.bodyMuted}>Choose another answer, then tap Check answer.</Text>
          </Card>
        )}
        <PrimaryButton label="Check answer" icon="checkmark-circle-outline" onPress={checkAnswer} disabled={selected === null} />
        <SecondaryButton label="Read the form again" onPress={() => setStep("consent")} />
      </Screen>
    );
  }

  if (step === "version") {
    return (
      <Screen>
        <Text accessibilityRole="header" style={type.greeting}>Choose your version</Text>
        <Text style={type.bodyMuted}>Both versions remind you to take your medicines. Pick the one you prefer. You will use it for the whole 14 days.</Text>
        <View accessibilityRole="radiogroup" style={styles.options}>
          {VERSION_CHOICES.map((choice) => {
            const checked = arm === choice.arm;
            return (
              <Pressable
                key={choice.arm}
                accessibilityRole="radio"
                accessibilityState={{ checked }}
                accessibilityLabel={`${choice.title}. ${choice.points.join(" ")}`}
                onPress={() => setArm(choice.arm)}
                style={[styles.versionCard, checked && styles.versionCardSelected]}
              >
                <View style={styles.row}>
                  <Ionicons name={choice.icon} size={28} color={colors.primary} />
                  <Text style={[type.subtitle, { flex: 1 }]}>{choice.title}</Text>
                  <Ionicons name={checked ? "radio-button-on" : "radio-button-off"} size={28} color={colors.primary} />
                </View>
                {choice.points.map((point) => (
                  <View key={point} style={styles.point}>
                    <Text style={type.body}>•</Text>
                    <Text style={[type.body, { flex: 1 }]}>{point}</Text>
                  </View>
                ))}
              </Pressable>
            );
          })}
        </View>
        <PrimaryButton label="Continue" icon="arrow-forward" onPress={() => setStep("sign")} disabled={!arm} />
        <SecondaryButton label="Read the form again" onPress={() => setStep("consent")} />
      </Screen>
    );
  }

  const chosen = VERSION_CHOICES.find((c) => c.arm === arm);
  return (
    <Screen>
      <Text accessibilityRole="header" style={type.greeting}>Your agreement</Text>
      {chosen && (
        <Card style={styles.notice}>
          <View style={styles.row}>
            <Ionicons name={chosen.icon} size={24} color={colors.primary} />
            <Text style={[type.subtitle, { flex: 1 }]}>You chose the {chosen.title.toLowerCase()}</Text>
          </View>
          <SecondaryButton label="Change version" onPress={() => setStep("version")} disabled={busy} />
        </Card>
      )}
      <Text style={type.body}>You answered all five questions correctly. To take part, type your full name and tap "I agree".</Text>
      <Text style={type.subtitle}>Full name</Text>
      <TextInput
        accessibilityLabel="Full name"
        style={styles.input}
        value={typedName}
        onChangeText={setTypedName}
        autoCapitalize="words"
        autoComplete="name"
        textContentType="name"
        placeholder="First and last name"
        placeholderTextColor={colors.textSecondary}
        editable={!busy}
      />
      <Text style={type.bodyMuted}>Your name is stored only on your consent record. All other study records use your participant code ({code}).</Text>
      {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <PrimaryButton label="I agree" icon="create-outline" onPress={agree} loading={busy} />
      <SecondaryButton label="Back to the form" onPress={() => setStep("consent")} disabled={busy} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  notice: { gap: spacing.sm, backgroundColor: colors.primarySoft, borderColor: colors.primary },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  section: { gap: spacing.sm },
  input: { minHeight: 60, borderWidth: 1, borderColor: colors.textSecondary, borderRadius: radii.sm, padding: spacing.md, fontSize: 20, color: colors.textPrimary, backgroundColor: colors.surface },
  error: { color: colors.danger, fontSize: 18 },
  options: { gap: spacing.sm },
  option: { minHeight: minTouchTarget, flexDirection: "row", alignItems: "center", gap: spacing.md, borderWidth: 1, borderColor: colors.primary, borderRadius: radii.md, padding: spacing.md, backgroundColor: colors.surface },
  optionSelected: { backgroundColor: colors.primary },
  versionCard: { gap: spacing.sm, borderWidth: 2, borderColor: colors.primarySoft, borderRadius: radii.md, padding: spacing.md, backgroundColor: colors.surface },
  versionCardSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  point: { flexDirection: "row", gap: spacing.sm },
  optionText: { flex: 1 },
  explanation: { gap: spacing.sm, backgroundColor: colors.warningSoft, borderColor: colors.warning },
});
