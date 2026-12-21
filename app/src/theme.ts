/**
 * Design tokens for the participant-facing UI (adults 18-59, Ch.III H):
 * text contrast >= 4.5:1, body text >= 16 sp (18 used here), touch targets
 * >= 48 dp (56 used here for headroom when glancing at the phone while busy).
 * Text uses React Native's default font scaling, so the system font-size
 * preference is respected on both platforms.
 *
 * Visual style: soft and friendly -- warm cream background, pastel cards,
 * rounded Nunito type, big radii and colored icon "bubbles". Every text/
 * background pair below still meets the 4.5:1 contrast minimum.
 */
export const colors = {
  background: "#FFF8F1",
  surface: "#FFFFFF",
  border: "#F1E6DA",

  textPrimary: "#2E2550",
  textSecondary: "#665E85",
  textOnPrimary: "#FFFFFF",

  primary: "#6847D9",
  primaryPressed: "#5232BF",
  primarySoft: "#EFEAFF",
  primarySoftPressed: "#E0D8FF",

  safe: "#1E7650",
  safeSoft: "#E1F6EA",
  warning: "#A94F06",
  warningSoft: "#FFEFD9",
  danger: "#C0344E",
  dangerSoft: "#FFE7EC",
  dangerSoftPressed: "#FFD5DE",

  // Pastel accents for icon bubbles and cards (decoration only, never text).
  peach: "#FFE3D3",
  peachInk: "#B4471B",
  mint: "#DDF5E8",
  mintInk: "#1E7650",
  sky: "#DDEEFF",
  skyInk: "#22609E",
  butter: "#FFF2C7",
  butterInk: "#8A5A00",
  lavender: "#EFEAFF",
  lavenderInk: "#6847D9",

  chipNeutral: "#F3EEF9",
  shadow: "#6847D9",
};

export const fonts = {
  regular: "Nunito_400Regular",
  medium: "Nunito_600SemiBold",
  bold: "Nunito_700Bold",
  extraBold: "Nunito_800ExtraBold",
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
};

export const radii = {
  sm: 14,
  md: 20,
  lg: 28,
  pill: 999,
};

export const shadow = {
  shadowColor: colors.shadow,
  shadowOpacity: 0.08,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 6 },
  elevation: 3,
};

export const type = {
  greeting: { fontSize: 32, fontFamily: fonts.extraBold, color: colors.textPrimary },
  title: { fontSize: 24, fontFamily: fonts.extraBold, color: colors.textPrimary },
  subtitle: { fontSize: 19, fontFamily: fonts.bold, color: colors.textPrimary },
  body: { fontSize: 18, fontFamily: fonts.regular, color: colors.textPrimary },
  bodyMuted: { fontSize: 18, fontFamily: fonts.regular, color: colors.textSecondary },
  button: { fontSize: 19, fontFamily: fonts.extraBold },
  caption: { fontSize: 16, fontFamily: fonts.medium, color: colors.textSecondary },
};

export const minTouchTarget = 56;
