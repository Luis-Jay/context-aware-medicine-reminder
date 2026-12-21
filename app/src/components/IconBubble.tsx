import React from "react";
import { View, StyleProp, ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "../theme";

export type BubbleTone = "lavender" | "peach" | "mint" | "sky" | "butter" | "danger";

const TONES: Record<BubbleTone, { bg: string; fg: string }> = {
  lavender: { bg: colors.lavender, fg: colors.lavenderInk },
  peach: { bg: colors.peach, fg: colors.peachInk },
  mint: { bg: colors.mint, fg: colors.mintInk },
  sky: { bg: colors.sky, fg: colors.skyInk },
  butter: { bg: colors.butter, fg: colors.butterInk },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
};

/** A soft, round, pastel-tinted circle holding an icon. Decorative. */
export default function IconBubble({
  name,
  tone = "lavender",
  size = 48,
  style,
}: {
  name: keyof typeof Ionicons.glyphMap;
  tone?: BubbleTone;
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const t = TONES[tone];
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: t.bg, alignItems: "center", justifyContent: "center" }, style]}
    >
      <Ionicons name={name} size={Math.round(size * 0.52)} color={t.fg} />
    </View>
  );
}
