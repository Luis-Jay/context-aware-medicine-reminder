import React, { useState } from "react";
import { View, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import { PrimaryButton, SecondaryButton } from "../../components/Buttons";
import { colors, spacing, type } from "../../theme";
import { useStudy } from "../../study/StudyContext";
import { downloadConsentPdf } from "../../study/consentPdf";

/** Confirmation screen shown immediately after consent is recorded (Ch.III E), with a "Download PDF" button. */
export default function ConsentReceiptScreen() {
  const { participant, updateParticipant } = useStudy();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  if (!participant) return null;
  const consentedAt = new Date(participant.consent.consentedAt);

  async function download() {
    if (!participant) return;
    setMessage("");
    setBusy(true);
    try {
      await downloadConsentPdf({ participantCode: participant.code, typedName: participant.consent.typedName, consentedAt: participant.consent.consentedAt });
    } catch {
      setMessage("The PDF could not be created. You can download it later from Settings.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <View style={styles.center}>
        <Ionicons name="checkmark-circle" size={64} color={colors.safe} />
        <Text accessibilityRole="header" style={[type.greeting, styles.centerText]}>Consent recorded</Text>
      </View>
      <Card style={styles.card}>
        <Row label="Participant code" value={participant.code} />
        <Row label="Name" value={participant.consent.typedName} />
        <Row label="Date and time" value={consentedAt.toLocaleString()} />
        <Row label="Form version" value={participant.consent.version} />
      </Card>
      <Text style={type.bodyMuted}>Save a copy of your signed consent form for your records.</Text>
      <SecondaryButton label="Download PDF" icon="download-outline" onPress={download} disabled={busy} />
      {!!message && <Text accessibilityLiveRegion="polite" style={type.body}>{message}</Text>}
      <PrimaryButton label="Continue" icon="arrow-forward" onPress={() => updateParticipant({ consentReceiptViewedAt: Date.now() })} />
    </Screen>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={type.caption}>{label}</Text>
      <Text style={type.body}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", gap: spacing.sm },
  centerText: { textAlign: "center" },
  card: { gap: spacing.md },
  row: { gap: 2 },
});
