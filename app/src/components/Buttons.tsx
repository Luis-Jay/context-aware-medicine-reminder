import React from "react";
import { Pressable, Text, StyleSheet, ActivityIndicator, StyleProp, ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, minTouchTarget, radii, spacing, type } from "../theme";

interface ButtonProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: StyleProp<ViewStyle>;
}

export function PrimaryButton({ label, onPress, disabled, loading, icon, style }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled || !!loading, busy: !!loading }}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.base,
        styles.primary,
        (disabled || loading) && styles.disabled,
        pressed && !disabled && !loading && styles.primaryPressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={colors.textOnPrimary} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={22} color={colors.textOnPrimary} style={styles.icon} />}
          <Text style={[type.button, styles.primaryText]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

export function SecondaryButton({ label, onPress, disabled, icon, style }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.base,
        styles.secondary,
        disabled && styles.disabled,
        pressed && !disabled && styles.secondaryPressed,
        style,
      ]}
    >
      {icon && <Ionicons name={icon} size={22} color={colors.primary} style={styles.icon} />}
      <Text style={[type.button, styles.secondaryText]}>{label}</Text>
    </Pressable>
  );
}

export function DangerButton({ label, onPress, disabled, icon, style }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.base,
        styles.danger,
        disabled && styles.disabled,
        pressed && !disabled && styles.dangerPressed,
        style,
      ]}
    >
      {icon && <Ionicons name={icon} size={22} color={colors.danger} style={styles.icon} />}
      <Text style={[type.button, styles.dangerText]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: minTouchTarget,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  icon: { marginRight: spacing.sm },
  disabled: { opacity: 0.45 },

  primary: { backgroundColor: colors.primary },
  primaryPressed: { backgroundColor: colors.primaryPressed },
  primaryText: { flexShrink: 1, textAlign: "center", color: colors.textOnPrimary },

  secondary: { backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primary },
  secondaryPressed: { backgroundColor: "#D3E6DF" },
  secondaryText: { flexShrink: 1, textAlign: "center", color: colors.primary },

  danger: { backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: colors.danger },
  dangerPressed: { backgroundColor: "#F6D5D0" },
  dangerText: { flexShrink: 1, textAlign: "center", color: colors.danger },
});
