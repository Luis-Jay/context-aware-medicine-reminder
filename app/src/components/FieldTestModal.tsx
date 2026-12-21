import React, { useState } from "react";
import { Modal, View, Text, StyleSheet, ScrollView } from "react-native";
import { PrimaryButton, SecondaryButton } from "./Buttons";
import { colors, fonts, radii, spacing, type } from "../theme";
import { testSampling, testActivity, testGps, testEndToEnd, Stats } from "../study/fieldTest";

/**
 * Researcher-only field test for Table 15 (opened from the Speed test screen).
 * Each step is started by hand because some need the tester to do something
 * (keep the phone still, walk, stand at home or away). Results are shown here
 * and printed to logcat, where scripts/measure-device.sh collects them.
 */
type StepId = "sampling" | "still" | "walk" | "gpsHome" | "gpsAway" | "e2e";

const STEPS: { id: StepId; title: string; instruction: string }[] = [
  { id: "sampling", title: "1. Sensor sampling (1 min)", instruction: "Leave the phone anywhere. Keep the screen on." },
  { id: "still", title: "2. Activity: still (1 min)", instruction: "Put the phone flat on a table and don't touch it." },
  { id: "walk", title: "3. Activity: walking (1 min)", instruction: "Tap Start, put the phone in your pocket and walk normally for a little over a minute, then take it out." },
  { id: "gpsHome", title: "4a. GPS at home (~1 min)", instruction: "Stand inside the home you saved in the app (within 100 m)." },
  { id: "gpsAway", title: "4b. GPS away from home (~1 min)", instruction: "Go more than 100 m from the saved home, ideally outdoors." },
  { id: "e2e", title: "5. End-to-end time (~45 s)", instruction: "Keep the app open. 30 short test notifications will appear and disappear." },
];

const f = (v: number, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : "–");
const ms = (s: Stats) => `${f(s.mean, 2)} ms (SD ${f(s.sd, 2)}, median ${f(s.median, 2)}, max ${f(s.max, 2)})`;

function summarize(id: StepId, r: any): string[] {
  switch (id) {
    case "sampling":
      return [
        `Requested ${f(r.requestedHz, 0)} Hz, achieved ${f(r.achievedHz, 1)} Hz (${f(r.pctOfRequested, 1)}%)`,
        `Interval ${f(r.intervalMs.mean, 2)} ms (SD ${f(r.intervalMs.sd, 2)}), gaps > 2× interval: ${r.gapsOver2x}`,
        `≈ ${f(r.samplesPerWindow, 0)} samples per 2 s window`,
      ];
    case "still":
    case "walk":
      return [`${r.correct} of ${r.windows} windows correct: ${f(r.accuracyPct, 1)}%`, `Mean P(walking) ${f(r.meanProbabilityWalking, 3)}`];
    case "gpsHome":
    case "gpsAway":
      return [
        r.homeSet ? `Home/away correct: ${f(r.homeDecisionCorrectPct, 0)}% of ${r.fixes} fixes` : "No home saved: set home first",
        `Accuracy ${f(r.accuracyM.mean)} m (median ${f(r.accuracyM.median)} m)`,
        `Time to fix ${f(r.timeToFixMs.mean / 1000, 2)} s`,
        `Distance from home ${f(r.distanceFromHomeM.median, 0)} m (median)`,
      ];
    case "e2e":
      return [
        `Total ${ms(r.totalMs)}`,
        `Features ${f(r.featuresMs.mean, 3)} · Detection ${f(r.detectMs.mean, 3)} · Evaluation ${f(r.evaluateMs.mean, 3)} · Notification ${f(r.notifyMs.mean, 2)} ms`,
        `Including the 2 s sensor window: ${f(r.totalIncludingWindowMs.mean, 0)} ms`,
      ];
  }
}

export default function FieldTestModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [running, setRunning] = useState<StepId | null>(null);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<Partial<Record<StepId, string[]>>>({});

  async function run(id: StepId) {
    setRunning(id);
    setProgress(0);
    try {
      const p = setProgress;
      const r =
        id === "sampling" ? await testSampling(60_000, p)
        : id === "still" ? await testActivity("stationary", 60_000, p)
        : id === "walk" ? await testActivity("walking", 60_000, p)
        : id === "gpsHome" ? await testGps(true, 10, p)
        : id === "gpsAway" ? await testGps(false, 10, p)
        : await testEndToEnd(30, p);
      setResults((prev) => ({ ...prev, [id]: summarize(id, r) }));
    } catch (e) {
      setResults((prev) => ({ ...prev, [id]: [`Failed: ${String(e)}`] }));
    } finally {
      setRunning(null);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => !running && onClose()}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text accessibilityRole="header" style={type.greeting}>Field test</Text>
        <Text style={type.bodyMuted}>
          For researchers. Measures sensor sampling, activity and GPS accuracy, and end-to-end processing time on this
          phone. Run each step once; results also go to the device log.
        </Text>
        {STEPS.map((s) => (
          <View key={s.id} style={styles.box}>
            <Text style={type.subtitle}>{s.title}</Text>
            <Text style={type.bodyMuted}>{s.instruction}</Text>
            {running === s.id && (
              <View style={styles.track}><View style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]} /></View>
            )}
            {results[s.id]?.map((line, i) => <Text key={i} style={styles.row}>{line}</Text>)}
            <SecondaryButton label={results[s.id] ? "Run again" : "Start"} onPress={() => run(s.id)} disabled={!!running} />
          </View>
        ))}
        <PrimaryButton label="Close" onPress={onClose} disabled={!!running} />
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  body: { padding: spacing.lg, paddingTop: 60, gap: spacing.md, backgroundColor: colors.background, flexGrow: 1 },
  box: { backgroundColor: colors.surface, borderRadius: radii.md, padding: spacing.md, gap: spacing.sm },
  track: { height: 10, borderRadius: 5, backgroundColor: colors.chipNeutral, overflow: "hidden" },
  fill: { height: 10, backgroundColor: colors.primary },
  row: { fontSize: 15, fontFamily: fonts.medium, color: colors.textPrimary },
});
