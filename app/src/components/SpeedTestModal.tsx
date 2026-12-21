import React, { useState } from "react";
import { Modal, View, Text, StyleSheet, ScrollView } from "react-native";
import { PrimaryButton, SecondaryButton } from "./Buttons";
import { colors, fonts, radii, spacing, type } from "../theme";
import { runLatencyBenchmark, BenchmarkResult } from "../study/latencyBenchmark";
import { uploadBenchmarkResult } from "../services/firebase";
import FieldTestModal from "./FieldTestModal";

/**
 * Researcher-only speed test (opened by long-pressing the Welcome or Settings
 * title). Runs the on-device inference latency benchmark and uploads the
 * result to Firebase so it can be read without copying numbers by hand.
 */
export default function SpeedTestModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ f: number; label: string } | null>(null);
  const [result, setResult] = useState<BenchmarkResult | null>(null);
  const [upload, setUpload] = useState("");
  const [fieldTest, setFieldTest] = useState(false);

  async function start() {
    setRunning(true);
    setResult(null);
    setUpload("");
    try {
      const r = await runLatencyBenchmark((f, label) => setProgress({ f, label }));
      setResult(r);
      setUpload("Sending to the study database...");
      try {
        const key = await uploadBenchmarkResult(r);
        setUpload(key ? `Sent. Result ID: ${key}` : "Not sent (no database connection).");
      } catch {
        setUpload("Not sent. Check the internet connection and run again.");
      }
    } finally {
      setRunning(false);
      setProgress(null);
    }
  }

  const fmt = (ms: number) => (ms < 0.001 ? `${(ms * 1000).toFixed(4)} µs` : `${ms.toFixed(4)} ms`);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={() => !running && onClose()}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text accessibilityRole="header" style={type.greeting}>Speed test</Text>
        <Text style={type.bodyMuted}>
          For researchers. Measures how long this phone takes to run the Random Forest, the rule-based system and the
          activity model (30 batches each). Keep the app open and the screen on; it takes about a minute.
        </Text>

        {progress && (
          <View style={styles.box}>
            <Text style={type.body}>Running: {progress.label}</Text>
            <View style={styles.track}><View style={[styles.fill, { width: `${Math.round(progress.f * 100)}%` }]} /></View>
          </View>
        )}

        {result && (
          <View style={styles.box}>
            <Text style={type.subtitle}>{result.device.manufacturer} {result.device.model}</Text>
            <Text style={type.bodyMuted}>Android {result.device.androidRelease} (API {result.device.sdk}) · {result.engine}</Text>
            <Text style={styles.row}>Random Forest: {fmt(result.randomForest.meanMs)} (SD {fmt(result.randomForest.sdMs)}) per evaluation</Text>
            <Text style={styles.row}>Rule-based: {fmt(result.rule.meanMs)} (SD {fmt(result.rule.sdMs)}) per evaluation</Text>
            <Text style={styles.row}>Activity model: {fmt(result.activityModel.meanMs)} (SD {fmt(result.activityModel.sdMs)}) per window</Text>
            <Text style={type.bodyMuted}>Total test time {(result.durationMs / 1000).toFixed(1)} s</Text>
            {!!upload && <Text style={styles.upload}>{upload}</Text>}
          </View>
        )}

        <PrimaryButton label={result ? "Run again" : "Start speed test"} icon="speedometer-outline" onPress={start} loading={running} disabled={running} />
        <SecondaryButton label="Field test (sensors, GPS, end-to-end)" onPress={() => setFieldTest(true)} disabled={running} />
        <SecondaryButton label="Close" onPress={onClose} disabled={running} />
        <FieldTestModal visible={fieldTest} onClose={() => setFieldTest(false)} />
      </ScrollView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  body: { padding: spacing.lg, paddingTop: 60, gap: spacing.md, backgroundColor: colors.background, flexGrow: 1 },
  box: { backgroundColor: colors.surface, borderRadius: radii.md, padding: spacing.md, gap: spacing.sm },
  track: { height: 10, borderRadius: 5, backgroundColor: colors.chipNeutral, overflow: "hidden" },
  fill: { height: 10, backgroundColor: colors.primary },
  row: { fontSize: 16, fontFamily: fonts.medium, color: colors.textPrimary },
  upload: { fontSize: 15, color: colors.safe, fontFamily: fonts.medium },
});
