/**
 * Design tokens for the elderly-facing UI. Values are deliberately generous:
 * WCAG AA+ contrast, 18px+ body text, 56px+ touch targets (Android's own
 * accessibility guidance recommends 48dp minimum; elderly users benefit from
 * more headroom than that minimum).
 */
export const colors = {
  background: "#F5F7FB",
  surface: "#FFFFFF",
  border: "#DDE3ED",

  textPrimary: "#17243B",
  textSecondary: "#526078",
  textOnPrimary: "#FFFFFF",

  primary: "#2458A6",
  primaryPressed: "#1B4380",
  primarySoft: "#E9F0FC",

  safe: "#236B42",
  safeSoft: "#E5F5E9",
  warning: "#B45309",
  warningSoft: "#FBEBD8",
  danger: "#C0392B",
  dangerSoft: "#FBE7E4",

  chipNeutral: "#EEF2F1",
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
};

export const radii = {
  sm: 10,
  md: 16,
  lg: 24,
  pill: 999,
};

export const type = {
  greeting: { fontSize: 30, fontWeight: "700" as const, color: colors.textPrimary },
  title: { fontSize: 24, fontWeight: "700" as const, color: colors.textPrimary },
  subtitle: { fontSize: 18, fontWeight: "600" as const, color: colors.textPrimary },
  body: { fontSize: 18, fontWeight: "400" as const, color: colors.textPrimary },
  bodyMuted: { fontSize: 18, fontWeight: "400" as const, color: colors.textSecondary },
  button: { fontSize: 19, fontWeight: "700" as const },
  caption: { fontSize: 16, fontWeight: "500" as const, color: colors.textSecondary },
};

export const minTouchTarget = 56;
