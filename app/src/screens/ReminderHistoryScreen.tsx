import React, { useCallback, useState } from "react";
import { View, Text, ScrollView, StyleSheet } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { readRecentReminderEvents, ReminderEvent } from "../services/firebase";

/**
 * Read-only view into the Confirmation Logging Module's actual delivery
 * log (deliveryType, response status/time -- the RQ2/RQ3 metrics), which
 * no other screen surfaces. The Live Sensor Debug shell's "events" list is
 * a separate, unrelated manual mock store (writeDebugEvent), not this one.
 */
export default function ReminderHistoryScreen() {
  const [events, setEvents] = useState<ReminderEvent[]>([]);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const load = () => readRecentReminderEvents().then((e) => !cancelled && setEvents(e));
      load();
      const interval = setInterval(load, 5000);
      return () => {
        cancelled = true;
        clearInterval(interval);
      };
    }, [])
  );

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.section}>Delivered reminders (last 24h, {events.length})</Text>
      {events.length === 0 && (
        <Text style={styles.dim}>None delivered yet. Add a medication with a due time to test.</Text>
      )}
      {events.map((e) => (
        <View key={e.id} style={styles.row}>
          <Text style={styles.medName}>{e.medicationName}</Text>
          <Text style={styles.dim}>
            scheduled {new Date(e.scheduledFor).toLocaleTimeString()} · delivered{" "}
            {e.deliveredAt === null ? "— (confirmed before reminder)" : new Date(e.deliveredAt).toLocaleTimeString()}
          </Text>
          <Text style={e.deliveryType === "fallback" ? styles.fallback : styles.contextOk}>
            {e.deliveryType === "fallback" ? "FALLBACK (30min timeout)" : e.deliveryType} · Group {e.medicineGroup} · {e.arm}
          </Text>
          <Text style={styles.dim}>
            {e.contextAtDelivery
              ? `rule=${String(e.contextAtDelivery.ruleFavorable)}, classifier=${e.contextAtDelivery.classifierProbability.toFixed(3)}, home=${String(e.contextAtDelivery.locationHome)}, activity=${e.contextAtDelivery.activity}`
              : "no context recorded (fixed-time version, Group B, or OS-delivered backup)"}
          </Text>
          <Text style={styles.status}>
            status: {e.status}
            {e.responseTimeMs !== null ? ` · responded in ${Math.round(e.responseTimeMs / 1000)}s` : ""}
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#fff" },
  content: { padding: 16, gap: 4 },
  section: { fontSize: 16, fontWeight: "700", marginBottom: 8 },
  dim: { color: "#666", fontSize: 12 },
  row: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "#eee", gap: 2 },
  medName: { fontSize: 15, fontWeight: "600" },
  contextOk: { color: "#1E8E3E", fontWeight: "700", fontSize: 13 },
  fallback: { color: "#B45309", fontWeight: "700", fontSize: 13 },
  status: { fontSize: 13, fontWeight: "600" },
});
