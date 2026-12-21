import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { colors, fonts, radii, spacing, type } from "../theme";

export type PillTone = "neutral" | "safe" | "warning" | "danger";

const TONE_STYLES: Record<PillTone, { bg: string; fg: string }> = {
  neutral: { bg: colors.chipNeutral, fg: colors.textSecondary },
  safe: { bg: colors.safeSoft, fg: colors.safe },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
};

export default function StatusPill({ label, tone = "neutral" }: { label: string; tone?: PillTone }) {
  const t = TONE_STYLES[tone];
  return (
    <View style={[styles.pill, { backgroundColor: t.bg }]}>
      <Text style={[type.caption, { color: t.fg, fontFamily: fonts.extraBold }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: "flex-start",
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
  },
});
