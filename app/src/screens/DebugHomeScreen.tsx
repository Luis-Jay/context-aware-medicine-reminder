import React, { useCallback, useEffect, useState } from "react";
import { View, Text, Button, TextInput, ScrollView, StyleSheet } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { RootStackParamList } from "../navigation/RootNavigator";
import { useLocation, useAccelerometerWindow } from "../services/sensors";
import { getHomeCoordinate, setHomeCoordinate, isAtHome, Coordinate } from "../services/home";
import { classifyActivity, predictAdherence } from "../ml/models";
import { evaluateRule, combineDecision } from "../rules/adherenceRules";
import {
  isFirebaseConfigured,
  writeDebugEvent,
  readRecentDebugEvents,
  DebugEvent,
} from "../services/firebase";

type Props = NativeStackScreenProps<RootStackParamList, "DebugHome">;

export default function DebugHomeScreen({ navigation }: Props) {
  const location = useLocation();
  const accel = useAccelerometerWindow();

  const [home, setHome] = useState<Coordinate | null>(null);
  const [adherenceRateInput, setAdherenceRateInput] = useState("0.7");
  const [events, setEvents] = useState<DebugEvent[]>([]);
  const [sendStatus, setSendStatus] = useState<string>("");

  useEffect(() => {
    getHomeCoordinate().then(setHome);
    readRecentDebugEvents().then(setEvents);
  }, []);

  const handleSetHome = useCallback(async () => {
    if (!location.coords) return;
    const coord = { latitude: location.coords.latitude, longitude: location.coords.longitude };
    await setHomeCoordinate(coord);
    setHome(coord);
  }, [location.coords]);

  const locationHome = location.coords ? isAtHome(location.coords, home) : false;

  const classified = accel.features ? classifyActivity(accel.features) : null;
  const activityProbability = classified?.probability ?? null;
  const activity = classified?.activity ?? "stationary";

  const now = new Date();
  const hour = now.getHours() + now.getMinutes() / 60;
  const dayOfWeek = now.getDay();
  const recentAdherenceRate = Math.max(0, Math.min(1, parseFloat(adherenceRateInput) || 0));

  const ruleEval = evaluateRule({ locationHome, activity, hour, dayOfWeek, recentAdherenceRate });
  const classifierProbability = accel.windowReady
    ? predictAdherence({ locationHome, activity, hour, dayOfWeek, recentAdherenceRate })
    : null;
  const combined =
    classifierProbability !== null
      ? combineDecision({ locationHome, activity, hour, dayOfWeek, recentAdherenceRate }, classifierProbability)
      : null;

  const handleSendEvent = useCallback(async () => {
    if (classifierProbability === null || combined === null) return;
    setSendStatus("Sending...");
    try {
      await writeDebugEvent({
        timestamp: Date.now(),
        locationHome,
        activity,
        activityProbability: activityProbability ?? 0,
        ruleFavorable: ruleEval.favorable,
        classifierProbability,
        sendReminder: combined.sendReminder,
      });
      const recent = await readRecentDebugEvents();
      setEvents(recent);
      setSendStatus(isFirebaseConfigured() ? "Sent to Firebase" : "Saved (mock mode)");
    } catch (err) {
      setSendStatus(`Error: ${String(err)}`);
    }
  }, [locationHome, activity, activityProbability, ruleEval.favorable, classifierProbability, combined]);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.section}>Location</Text>
      <Text>Status: {location.status}</Text>
      {location.coords && (
        <Text>
          lat {location.coords.latitude.toFixed(5)}, lng {location.coords.longitude.toFixed(5)}
          {location.coords.accuracy != null ? ` (±${location.coords.accuracy.toFixed(0)}m)` : ""}
        </Text>
      )}
      <Text>Home set: {home ? `${home.latitude.toFixed(5)}, ${home.longitude.toFixed(5)}` : "not set"}</Text>
      <Text>locationHome: {String(locationHome)}</Text>
      <Button title="Set Home Here" onPress={handleSetHome} disabled={!location.coords} />

      <Text style={styles.section}>Accelerometer</Text>
      {accel.latest && (
        <Text>
          x {accel.latest.x.toFixed(3)}  y {accel.latest.y.toFixed(3)}  z {accel.latest.z.toFixed(3)}
        </Text>
      )}
      <Text>Window ready: {String(accel.windowReady)}</Text>
      {activityProbability !== null && (
        <Text>
          P(walking) = {activityProbability.toFixed(3)} -&gt; activity = {activity}
        </Text>
      )}

      <Text style={styles.section}>Mock recent adherence rate (0-1)</Text>
      <TextInput
        style={styles.input}
        value={adherenceRateInput}
        onChangeText={setAdherenceRateInput}
        keyboardType="decimal-pad"
      />

      <Text style={styles.section}>Decision pipeline</Text>
      <Text>hour = {hour.toFixed(2)}, dayOfWeek = {dayOfWeek}</Text>
      <Text>Rule favorable: {String(ruleEval.favorable)} (routine: {String(ruleEval.isRoutinePeriod)})</Text>
      {ruleEval.reasons.length > 0 && <Text style={styles.dim}>reasons: {ruleEval.reasons.join(", ")}</Text>}
      <Text>
        Classifier P(favorable):{" "}
        {classifierProbability !== null ? classifierProbability.toFixed(3) : "waiting for accel window..."}
      </Text>
      <Text style={styles.bold}>
        Send reminder (OR logic): {combined !== null ? String(combined.sendReminder) : "-"}
      </Text>

      <Text style={styles.section}>Firebase</Text>
      <Text>Status: {isFirebaseConfigured() ? "Connected" : "Not configured — mock mode"}</Text>
      <Button title="Send Test Event" onPress={handleSendEvent} disabled={combined === null} />
      {!!sendStatus && <Text>{sendStatus}</Text>}
      {events.map((e, i) => (
        <Text key={i} style={styles.dim}>
          {new Date(e.timestamp).toLocaleTimeString()} - {e.activity}, home={String(e.locationHome)}, send=
          {String(e.sendReminder)}
        </Text>
      ))}

      <View style={styles.spacer} />
      <Button title="Model Info" onPress={() => navigation.navigate("ModelInfo")} />
      <View style={styles.spacer} />
      <Button title="Notification Engine" onPress={() => navigation.navigate("EngineStatus")} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#fff" },
  content: { padding: 16, gap: 4 },
  section: { fontSize: 16, fontWeight: "700", marginTop: 16 },
  bold: { fontWeight: "700" },
  dim: { color: "#666", fontSize: 12 },
  input: { borderWidth: 1, borderColor: "#ccc", borderRadius: 4, padding: 8, marginVertical: 4 },
  spacer: { height: 24 },
});
