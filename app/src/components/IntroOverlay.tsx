import React, { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, Text, View } from "react-native";
import { colors, fonts } from "../theme";

/**
 * Branded launch intro. Its first frame matches the native Android splash
 * exactly (cream background, 120dp brand tile, centred) so the hand-off is
 * seamless; it then lifts the tile, reveals the name and tagline, and fades
 * into the app. It is drawn over the app, so the study engine keeps loading
 * underneath and reminders are never delayed. Respects "Remove animations".
 */

const LOGO = require("../../assets/brand-mark.png");
const TILE = 120; // dp, same as the native splash logo

export default function IntroOverlay({ ready }: { ready: boolean }) {
  const [done, setDone] = useState(false);
  const lift = useRef(new Animated.Value(0)).current; // 0 = splash position, 1 = final
  const text = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const started = useRef(false);

  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (cancelled) return;
        const ease = Easing.out(Easing.cubic);
        const sequence = reduce
          ? Animated.sequence([
              Animated.timing(text, { toValue: 1, duration: 0, useNativeDriver: true }),
              Animated.timing(lift, { toValue: 1, duration: 0, useNativeDriver: true }),
              Animated.delay(700),
              Animated.timing(fade, { toValue: 0, duration: 200, useNativeDriver: true }),
            ])
          : Animated.sequence([
              Animated.delay(150),
              Animated.parallel([
                Animated.timing(lift, { toValue: 1, duration: 550, easing: ease, useNativeDriver: true }),
                Animated.timing(text, { toValue: 1, duration: 550, delay: 200, easing: ease, useNativeDriver: true }),
              ]),
              Animated.delay(650),
              Animated.timing(fade, { toValue: 0, duration: 320, easing: Easing.in(Easing.quad), useNativeDriver: true }),
            ]);
        sequence.start(() => !cancelled && setDone(true));
      });
    return () => {
      cancelled = true;
    };
  }, [ready, lift, text, fade]);

  if (done) return null;

  const tileStyle = {
    transform: [
      { translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -64] }) },
      { scale: lift.interpolate({ inputRange: [0, 1], outputRange: [1, 0.86] }) },
    ],
  };
  const textStyle = {
    opacity: text,
    transform: [{ translateY: text.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }],
  };

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.root, { opacity: fade }]}
      pointerEvents={done ? "none" : "auto"}
      accessible
      accessibilityLabel="Context-Aware Medication Reminder"
    >
      <Animated.View style={tileStyle}>
        <Image source={LOGO} style={styles.tile} />
      </Animated.View>
      <Animated.View style={[styles.textBlock, textStyle]}>
        <Text style={styles.eyebrow}>CONTEXT-AWARE</Text>
        <Text style={styles.title}>Medication Reminder</Text>
        <Text style={styles.tagline}>Reminders that fit your day</Text>
      </Animated.View>
      <Animated.View style={[styles.footer, { opacity: text }]}>
        <View style={styles.dot} />
        <Text style={styles.footerText}>Research prototype</Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1000,
    elevation: 1000,
  },
  tile: { width: TILE, height: TILE },
  // Sits just below the centre so the lifted tile and the text read as one centred group.
  textBlock: { position: "absolute", left: 0, right: 0, top: "50%", marginTop: 20, alignItems: "center", paddingHorizontal: 24 },
  eyebrow: { fontFamily: fonts.extraBold, fontSize: 14, letterSpacing: 3, color: colors.primary },
  title: { fontFamily: fonts.extraBold, fontSize: 30, color: colors.textPrimary, marginTop: 6, textAlign: "center" },
  tagline: { fontFamily: fonts.regular, fontSize: 18, color: colors.textSecondary, marginTop: 8, textAlign: "center" },
  footer: { position: "absolute", left: 0, right: 0, bottom: 48, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary, marginRight: 8 },
  footerText: { fontFamily: fonts.medium, fontSize: 14, color: colors.textSecondary, letterSpacing: 0.5 },
});
