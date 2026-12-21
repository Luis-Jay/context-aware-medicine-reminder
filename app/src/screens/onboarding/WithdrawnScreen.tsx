import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import { colors, spacing, type } from "../../theme";
import { SUPPORT_EMAIL } from "../../study/consentContent";

/** Shown after withdrawal (Ch.III J): reminders and sensing have stopped. */
export default function WithdrawnScreen() {
  return (
    <Screen>
      <View style={styles.center}>
        <Ionicons name="exit-outline" size={56} color={colors.primary} />
        <Text accessibilityRole="header" style={[type.greeting, styles.centerText]}>You have left the study</Text>
      </View>
      <Card style={styles.card}>
        <Text style={type.subtitle}>Please keep taking your medicines as prescribed, using your own reminder method.</Text>
        <Text style={type.body}>Study reminders and background sensing have stopped. Your study data will be deleted within 30 days.</Text>
        <Text style={type.body}>Thank you for your time. Leaving the study has no effect on your access to medication.</Text>
      </Card>
      <Text style={type.bodyMuted}>Questions? E-mail {SUPPORT_EMAIL}. You may now remove this app from your phone.</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", gap: spacing.sm, marginTop: spacing.xl },
  centerText: { textAlign: "center" },
  card: { gap: spacing.md },
});
