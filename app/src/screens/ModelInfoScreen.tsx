import React from "react";
import { View, Text, ScrollView, StyleSheet } from "react-native";
import Constants from "expo-constants";
import { getModelInfo } from "../ml/models";
import { getMaskedEnvStatus } from "../services/firebase";

export default function ModelInfoScreen() {
  const activityInfo = getModelInfo("activity");
  const adherenceInfo = getModelInfo("adherence");
  const envStatus = getMaskedEnvStatus();

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.section}>Activity model</Text>
      <Text>n_trees: {activityInfo.n_trees}</Text>
      <Text>feature_names ({activityInfo.feature_names.length}):</Text>
      <Text style={styles.dim}>{activityInfo.feature_names.join(", ")}</Text>

      <Text style={styles.section}>Adherence model</Text>
      <Text>n_trees: {adherenceInfo.n_trees}</Text>
      <Text>feature_names ({adherenceInfo.feature_names.length}):</Text>
      <Text style={styles.dim}>{adherenceInfo.feature_names.join(", ")}</Text>

      <Text style={styles.section}>Firebase env vars</Text>
      {envStatus.map((e) => (
        <Text key={e.key} style={e.set ? undefined : styles.dim}>
          {e.key}: {e.set ? e.hint : "(not set)"}
        </Text>
      ))}

      <Text style={styles.section}>App</Text>
      <Text>Version: {Constants.expoConfig?.version ?? "unknown"}</Text>
      <Text>Name: {Constants.expoConfig?.name ?? "unknown"}</Text>

      <View style={styles.spacer} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#fff" },
  content: { padding: 16, gap: 4 },
  section: { fontSize: 16, fontWeight: "700", marginTop: 16 },
  dim: { color: "#666", fontSize: 12 },
  spacer: { height: 24 },
});
