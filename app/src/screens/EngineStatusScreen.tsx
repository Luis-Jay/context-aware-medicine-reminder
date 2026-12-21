import React from "react";
import { View, Text, ScrollView, StyleSheet } from "react-native";
import { useStudy } from "../study/StudyContext";

/**
 * Live view into the notification engine's job queue -- lets a developer
 * (or thesis panel demo) watch the Scheduled Reminder -> Context
 * Evaluation -> Adaptive Delay/Fallback -> Delivery pipeline run against
 * real medications and live sensor data, without digging through logs.
 */
export default function EngineStatusScreen() {
  const { engine, arm } = useStudy();

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.section}>Engine</Text>
      <Text>Study version: {arm}</Text>
      <Text>Ready: {String(engine.ready)}</Text>
      <Text>Push permission granted: {String(engine.pushGranted)}</Text>
      <Text>
        Last tick: {engine.lastTickAt ? new Date(engine.lastTickAt).toLocaleTimeString() : "waiting for first tick..."}
      </Text>

      <Text style={styles.section}>Jobs today ({engine.jobs.length})</Text>
      {engine.jobs.length === 0 && (
        <Text style={styles.dim}>No due occurrences yet. Add a medication with a time in the past to test.</Text>
      )}
      {engine.jobs
        .slice()
        .sort((a, b) => a.scheduledFor - b.scheduledFor)
        .map((job) => (
          <View key={job.key} style={styles.jobRow}>
            <Text style={styles.medName}>{job.medicationName}</Text>
            <Text style={styles.dim}>
              scheduled {new Date(job.scheduledFor).toLocaleTimeString()} - status: {job.status}
            </Text>
            {job.lastEvaluatedAt && (
              <Text style={styles.dim}>last evaluated {new Date(job.lastEvaluatedAt).toLocaleTimeString()}</Text>
            )}
          </View>
        ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#fff" },
  content: { padding: 16, gap: 4 },
  section: { fontSize: 16, fontWeight: "700", marginTop: 16 },
  dim: { color: "#666", fontSize: 12 },
  jobRow: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: "#eee" },
  medName: { fontSize: 15, fontWeight: "600" },
});
