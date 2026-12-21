import React, { useRef, useState } from "react";
import { View, Text, StyleSheet, Alert, Linking, Pressable } from "react-native";
import { CompositeScreenProps } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import type { RootStackParamList, MainTabParamList } from "../navigation/RootNavigator";
import Screen from "../components/Screen";
import Card from "../components/Card";
import { SecondaryButton, DangerButton } from "../components/Buttons";
import { colors, fonts, radii, spacing, type } from "../theme";
import IconBubble, { BubbleTone } from "../components/IconBubble";
import { useStudy } from "../study/StudyContext";
import { ARM_LABEL } from "../study/types";
import { MEDICATION_DISCLAIMER, SUPPORT_EMAIL } from "../study/consentContent";
import { downloadConsentPdf } from "../study/consentPdf";
import type { WithdrawalReason } from "../services/firebase";
import SpeedTestModal from "../components/SpeedTestModal";

const WITHDRAWAL_REASONS: { value: WithdrawalReason; label: string }[] = [
  { value: "too-many-reminders", label: "Too many reminders" },
  { value: "technical-problems", label: "The app had problems" },
  { value: "privacy", label: "Privacy concerns" },
  { value: "no-longer-taking", label: "I stopped taking my medicine" },
  { value: "other", label: "Another reason" },
  { value: "prefer-not-to-say", label: "Prefer not to say" },
];

type Props = CompositeScreenProps<
  BottomTabScreenProps<MainTabParamList, "SettingsTab">,
  NativeStackScreenProps<RootStackParamList>
>;

/**
 * Settings (both versions): participant details, the medication disclaimer
 * (Ch.III H), the consent PDF, support contact, and "Withdraw from Study"
 * (Ch.III J) -- a plain-text label with a >= 48 dp touch target that opens a
 * confirmation dialog explaining the consequences.
 */
export default function SettingsScreen({ navigation }: Props) {
  const { participant, arm, withdraw, resetEnrollmentForDevelopment } = useStudy();
  const [message, setMessage] = useState("");
  const secretTaps = useRef<number[]>([]);

  /**
   * Hidden researcher tool: 7 taps on "About you" within 3 seconds opens a
   * confirmation to re-enroll this phone with another participant code. Not
   * shown to participants (no label, no accessibility hint).
   */
  function onAboutYouTap() {
    const now = Date.now();
    secretTaps.current = [...secretTaps.current.filter((t) => now - t < 3000), now];
    if (secretTaps.current.length < 7) return;
    secretTaps.current = [];
    Alert.alert(
      "Re-enroll this phone? (researchers only)",
      `This signs ${participant?.code ?? "this phone"} out on this phone and returns to the enrollment screen.\n\n• All reminders on this phone are cancelled.\n• The medicine list on this phone is cleared.\n• Records already saved stay in the study database, and any not yet uploaded are still sent.\n\nUse a new participant code to enroll again.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Re-enroll",
          style: "destructive",
          onPress: () => { resetEnrollmentForDevelopment().catch(() => setMessage("Re-enrollment failed. Please try again.")); },
        },
      ]
    );
  }
  const [speedTest, setSpeedTest] = useState(false);
  const [askingReason, setAskingReason] = useState(false);
  const [reason, setReason] = useState<WithdrawalReason>("prefer-not-to-say");

  function confirmWithdraw() {
    Alert.alert(
      "Withdraw from the study?",
      "If you withdraw:\n\n• Study reminders will stop.\n• Background sensing will stop.\n• Your study data will be deleted within 30 days.\n\nThere is no penalty, and it does not affect your access to medication.",
      [
        { text: "Stay in the study", style: "cancel" },
        { text: "Withdraw", style: "destructive", onPress: () => { withdraw(reason).catch(() => setMessage("Something went wrong. Please try again or e-mail the researchers.")); } },
      ]
    );
  }

  async function downloadConsent() {
    if (!participant) return;
    setMessage("");
    try {
      await downloadConsentPdf({ participantCode: participant.code, typedName: participant.consent.typedName, consentedAt: participant.consent.consentedAt });
    } catch {
      setMessage("The PDF could not be created. Please try again.");
    }
  }

  const joined = participant ? new Date(participant.enrolledAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }) : null;

  return (
    <Screen>
      <View style={styles.header}>
        <IconBubble name="settings" tone="lavender" size={56} />
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" onLongPress={() => setSpeedTest(true)} style={type.greeting}>Settings</Text>
          <SpeedTestModal visible={speedTest} onClose={() => setSpeedTest(false)} />
          <Text style={type.bodyMuted}>Your study info and help</Text>
        </View>
      </View>

      <Card style={[styles.card, styles.studyCard]}>
        <View style={styles.row}>
          <IconBubble name="sparkles" tone="peach" size={44} />
          <Text style={type.title} onPress={onAboutYouTap} suppressHighlighting>About you</Text>
        </View>
        <View style={styles.details}>
          <Detail icon="person" tone="lavender" label="Participant code" value={participant?.code ?? "—"} />
          <Detail icon="phone-portrait" tone="sky" label="App version" value={ARM_LABEL[arm]} />
          {joined && <Detail icon="calendar" tone="mint" label="Joined" value={joined} last />}
        </View>
        <SecondaryButton label="Download my consent form (PDF)" icon="document-text-outline" onPress={downloadConsent} />
      </Card>

      <Card style={[styles.card, styles.noteCard]}>
        <View style={styles.row}>
          <IconBubble name="information" tone="butter" size={44} />
          <Text style={[type.subtitle, { flex: 1 }]}>A friendly reminder</Text>
        </View>
        <Text style={type.body}>{MEDICATION_DISCLAIMER}</Text>
      </Card>

      <Card style={styles.card}>
        <View style={styles.row}>
          <IconBubble name="chatbubble-ellipses" tone="mint" size={44} />
          <Text style={type.subtitle}>Need help?</Text>
        </View>
        <Text style={type.body}>We're happy to help! E-mail the researchers at {SUPPORT_EMAIL}.</Text>
        <SecondaryButton label="E-mail the researchers" icon="mail-outline" onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => {})} />
      </Card>

      {!askingReason ? (
        <DangerButton label="Withdraw from Study" icon="exit-outline" onPress={() => setAskingReason(true)} style={styles.withdraw} />
      ) : (
        <Card style={styles.card}>
          <Text accessibilityRole="header" style={type.subtitle}>Before you go: why are you leaving?</Text>
          <Text style={type.bodyMuted}>This is optional and helps the researchers. It does not affect anything.</Text>
          {WITHDRAWAL_REASONS.map((option) => {
            const checked = reason === option.value;
            return (
              <Pressable key={option.value} accessibilityRole="radio" accessibilityState={{ checked }} onPress={() => setReason(option.value)} style={[styles.reason, checked && styles.reasonChecked]}>
                <Ionicons name={checked ? "radio-button-on" : "radio-button-off"} size={24} color={colors.primary} />
                <Text style={type.body}>{option.label}</Text>
              </Pressable>
            );
          })}
          <DangerButton label="Continue to withdraw" icon="exit-outline" onPress={confirmWithdraw} />
          <SecondaryButton label="Stay in the study" onPress={() => { setAskingReason(false); setReason("prefer-not-to-say"); }} />
        </Card>
      )}
      {!!message && <Text accessibilityLiveRegion="polite" style={type.body}>{message}</Text>}

      {__DEV__ && (
        <Pressable accessibilityRole="button" accessibilityLabel="Developer tools" onPress={() => navigation.navigate("Developer")} style={styles.devLink}>
          <Ionicons name="build-outline" size={16} color={colors.textSecondary} />
          <Text style={styles.devLinkText}>Developer tools (development builds only)</Text>
        </Pressable>
      )}
    </Screen>
  );
}

function Detail({ icon, tone, label, value, last }: { icon: keyof typeof Ionicons.glyphMap; tone: BubbleTone; label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.detail, !last && styles.detailDivider]}>
      <IconBubble name={icon} tone={tone} size={40} />
      <View style={{ flex: 1 }}>
        <Text style={type.caption}>{label}</Text>
        <Text style={styles.detailValue}>{value}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.xs },
  card: { gap: spacing.md },
  studyCard: { backgroundColor: colors.surface },
  noteCard: { backgroundColor: "#FFFBEA", borderColor: colors.butter },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  details: { backgroundColor: colors.background, borderRadius: radii.md, paddingHorizontal: spacing.md },
  detail: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md },
  detailDivider: { borderBottomWidth: 1, borderBottomColor: colors.border },
  detailValue: { fontSize: 19, fontFamily: fonts.bold, color: colors.textPrimary },
  withdraw: { marginTop: spacing.sm },
  reason: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.md, borderRadius: radii.md, borderWidth: 2, borderColor: colors.border },
  reasonChecked: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  devLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.xs, padding: spacing.sm, minHeight: 56 },
  devLinkText: { color: colors.textSecondary, fontSize: 14, fontFamily: fonts.medium },
});
