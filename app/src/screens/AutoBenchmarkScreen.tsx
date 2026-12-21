import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView } from "react-native";
import { colors, fonts, radii, spacing, type } from "../theme";
import { runLatencyBenchmark, BenchmarkResult } from "../study/latencyBenchmark";
import { uploadBenchmarkResult } from "../services/firebase";

/**
 * Shown only in the separate benchmark build (EXPO_PUBLIC_AUTO_BENCHMARK=1)
 * made for Firebase Test Lab: no enrollment or study screens, the speed test
 * starts by itself on launch, runs twice, and uploads each result. Results are
 * also printed to the device log (logcat), which Test Lab saves.
 */
const RUNS = 2;

export default function AutoBenchmarkScreen() {
  const [status, setStatus] = useState("Starting...");
  const [results, setResults] = useState<{ r: BenchmarkResult; id: string | null }[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await new Promise((r) => setTimeout(r, 1000)); // let the app settle after launch
      for (let run = 1; run <= RUNS && !cancelled; run++) {
        const r = await runLatencyBenchmark((f, label) => setStatus(`Run ${run} of ${RUNS}: ${label} ${Math.round(f * 100)}%`));
        let id: string | null = null;
        try {
          id = await uploadBenchmarkResult({ ...r, source: "firebase-test-lab-auto", run });
        } catch (e) {
          console.log("BENCHMARK_UPLOAD_FAILED", String(e));
        }
        console.log("BENCHMARK_RESULT", JSON.stringify({ id, run, device: r.device, rfMeanMs: r.randomForest.meanMs, ruleMeanMs: r.rule.meanMs, activityMeanMs: r.activityModel.meanMs }));
        if (!cancelled) setResults((prev) => [...prev, { r, id }]);
      }
      if (!cancelled) setStatus("Done");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const fmt = (ms: number) => (ms < 0.001 ? `${(ms * 1000).toFixed(4)} µs` : `${ms.toFixed(4)} ms`);
  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Text style={type.greeting}>Speed test (benchmark build)</Text>
      <Text style={type.body}>{status}</Text>
      {results.map(({ r, id }, i) => (
        <View key={i} style={styles.box}>
          <Text style={type.subtitle}>Run {i + 1}: {r.device.manufacturer} {r.device.model}</Text>
          <Text style={type.bodyMuted}>Android {r.device.androidRelease} (API {r.device.sdk}) · {r.engine}</Text>
          <Text style={styles.row}>Random Forest {fmt(r.randomForest.meanMs)} · Rule {fmt(r.rule.meanMs)} · Activity {fmt(r.activityModel.meanMs)}</Text>
          <Text style={styles.sent}>{id ? `Sent: ${id}` : "Not sent"}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: spacing.lg, paddingTop: 60, gap: spacing.md, backgroundColor: colors.background, flexGrow: 1 },
  box: { backgroundColor: colors.surface, borderRadius: radii.md, padding: spacing.md, gap: spacing.xs },
  row: { fontSize: 15, fontFamily: fonts.medium, color: colors.textPrimary },
  sent: { fontSize: 14, color: colors.safe, fontFamily: fonts.medium },
});
