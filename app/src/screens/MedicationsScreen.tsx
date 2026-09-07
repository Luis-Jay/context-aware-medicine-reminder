import React, { useCallback, useState } from "react";
import { View, Text, TextInput, StyleSheet, Alert, Pressable } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { addMedication, getMedications, removeMedication, Medication } from "../services/medications";
import Card from "../components/Card";
import Screen from "../components/Screen";
import { PrimaryButton, SecondaryButton } from "../components/Buttons";
import { colors, radii, spacing, type } from "../theme";

type DoseTime = { hour: string; minute: string; period: "AM" | "PM" };
const defaultTime = (): DoseTime => ({ hour: "8", minute: "00", period: "AM" });
function displayTime(time: string) {
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
export default function MedicationsScreen() {
  const [medications, setMedications] = useState<Medication[]>([]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [times, setTimes] = useState<DoseTime[]>([defaultTime()]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const refresh = useCallback(() => {
    getMedications().then(setMedications).catch(() => setError("We could not load your medicines. Please reopen this screen."));
  }, []);
  useFocusEffect(refresh);
  function updateTime(index: number, patch: Partial<DoseTime>) {
    setTimes(previous => previous.map((time, i) => i === index ? { ...time, ...patch } : time));
  }
  async function handleAdd() {
    if (saving) return;
    setError("");
    if (!name.trim()) { setError("Please enter the medicine name."); return; }
    if (times.some(t => !/^\d{1,2}$/.test(t.hour) || !/^\d{1,2}$/.test(t.minute) || +t.hour < 1 || +t.hour > 12 || +t.minute > 59)) {
      setError("Use an hour from 1 to 12 and minutes from 00 to 59."); return;
    }
    const storedTimes = [...new Set(times.map(t => `${String(+t.hour % 12 + (t.period === "PM" ? 12 : 0)).padStart(2, "0")}:${t.minute.padStart(2, "0")}`))].sort();
    setSaving(true);
    try {
      await addMedication(name.trim(), storedTimes);
      setName(""); setTimes([defaultTime()]); setAdding(false); refresh();
    } catch { setError("Your medicine could not be saved. Please try again."); }
    finally { setSaving(false); }
  }
  function handleRemove(med: Medication) {
    Alert.alert("Remove medicine?", `This will stop reminders for ${med.name}.`, [
      { text: "Keep medicine", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => removeMedication(med.id).then(refresh).catch(() => setError("We could not remove this medicine. Please try again.")) },
    ]);
  }
  return (
    <Screen>
      <Text accessibilityRole="header" style={type.greeting}>My medicines</Text>
      <Text style={type.bodyMuted}>Your daily medicines and reminder times.</Text>
      {!adding && <PrimaryButton label="Add a medicine" icon="add-circle-outline" onPress={() => { setError(""); setAdding(true); }} />}
      {adding && <Card style={styles.form}>
        <Text accessibilityRole="header" style={type.title}>Add a medicine</Text>
        <Text style={type.subtitle}>1. Medicine name</Text>
        <TextInput accessibilityLabel="Medicine name" style={styles.input} value={name} onChangeText={setName} placeholder="Enter the name on the label" placeholderTextColor={colors.textSecondary} editable={!saving} />
        <Text style={type.subtitle}>2. Daily reminder times</Text>
        <Text style={type.bodyMuted}>Choose AM for morning or PM for afternoon and evening.</Text>
        {times.map((time, index) => <View key={index} style={styles.timeCard}>
          <Text style={type.subtitle}>Reminder {index + 1}</Text>
          <View style={styles.timeRow}>
            <View style={styles.timeField}><Text style={type.caption}>Hour</Text><TextInput accessibilityLabel={`Reminder ${index + 1} hour`} style={styles.input} value={time.hour} onChangeText={hour => updateTime(index, { hour })} keyboardType="number-pad" maxLength={2} editable={!saving} /></View>
            <Text style={type.title}>:</Text>
            <View style={styles.timeField}><Text style={type.caption}>Minute</Text><TextInput accessibilityLabel={`Reminder ${index + 1} minute`} style={styles.input} value={time.minute} onChangeText={minute => updateTime(index, { minute })} keyboardType="number-pad" maxLength={2} editable={!saving} /></View>
          </View>
          <View style={styles.timeRow}>{(["AM", "PM"] as const).map(period => <Pressable key={period} accessibilityRole="radio" accessibilityLabel={`Reminder ${index + 1}, ${period}`} accessibilityState={{ checked: time.period === period, disabled: saving }} disabled={saving} onPress={() => updateTime(index, { period })} style={[styles.period, time.period === period && styles.selected]}><Text style={[type.button, { color: time.period === period ? colors.textOnPrimary : colors.primary }]}>{period}{time.period === period ? "  ✓" : ""}</Text></Pressable>)}</View>
          {times.length > 1 && <SecondaryButton label="Remove this time" onPress={() => setTimes(previous => previous.filter((_, i) => i !== index))} disabled={saving} />}
        </View>)}
        <SecondaryButton label="Add another time" icon="add" onPress={() => setTimes(previous => [...previous, defaultTime()])} disabled={saving} />
        <PrimaryButton label="Save medicine" icon="checkmark-circle-outline" onPress={handleAdd} loading={saving} />
        <SecondaryButton label="Cancel" disabled={saving} onPress={() => { setAdding(false); setError(""); setName(""); setTimes([defaultTime()]); }} />
      </Card>}
      {!!error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
      {medications.length === 0 && !adding && <Card style={styles.empty}>
        <Ionicons name="medkit-outline" size={48} color={colors.primary} />
        <Text style={type.title}>Your medicines go here</Text>
        <Text style={[type.bodyMuted, { textAlign: "center" }]}>Tap Add a medicine to set up your first daily reminder.</Text>
      </Card>}
      {medications.map(med => <Card key={med.id} style={styles.form}>
        <View style={styles.heading}><Ionicons name="medkit" size={28} color={colors.primary} /><Text style={[type.title, { flex: 1 }]}>{med.name}</Text></View>
        <Text style={type.caption}>Every day</Text>
        <View style={styles.chips}>{med.times.map(time => <View key={time} style={styles.chip}><Ionicons name="time-outline" size={20} color={colors.primary} /><Text style={type.body}>{displayTime(time)}</Text></View>)}</View>
        <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${med.name}`} onPress={() => handleRemove(med)} style={styles.remove}><Ionicons name="trash-outline" size={20} color={colors.danger} /><Text style={styles.removeText}>Remove medicine</Text></Pressable>
      </Card>)}
    </Screen>
  );
}
const styles = StyleSheet.create({
  form: { gap: spacing.md },
  input: { minHeight: 60, borderWidth: 1, borderColor: colors.textSecondary, borderRadius: radii.sm, padding: spacing.md, fontSize: 20, color: colors.textPrimary, backgroundColor: colors.surface },
  timeCard: { backgroundColor: colors.background, borderRadius: radii.md, padding: spacing.md, gap: spacing.md },
  timeRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  timeField: { flex: 1, gap: spacing.sm },
  period: { flex: 1, minHeight: 56, borderWidth: 1, borderColor: colors.primary, borderRadius: radii.sm, alignItems: "center", justifyContent: "center", padding: spacing.sm },
  selected: { backgroundColor: colors.primary },
  error: { color: colors.danger, fontSize: 18 },
  empty: { alignItems: "center", gap: spacing.md, paddingVertical: spacing.xl },
  heading: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.primarySoft, padding: spacing.sm, borderRadius: radii.sm },
  remove: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: spacing.sm },
  removeText: { fontSize: 18, color: colors.danger },
});
