import React, { useCallback, useMemo, useState } from "react";
import { View, Text, TextInput, StyleSheet, Alert, Pressable } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { addMedication, getMedications, removeMedication, Medication, effectiveGroup } from "../services/medications";
import { SELECTABLE_MEDICINES, CatalogEntry, resolveGroup, MedicineGroup } from "../study/medicineCatalog";
import { SUPPORT_EMAIL } from "../study/consentContent";
import { useStudy } from "../study/StudyContext";
import Card from "../components/Card";
import Screen from "../components/Screen";
import { PrimaryButton, SecondaryButton } from "../components/Buttons";
import { colors, fonts, minTouchTarget, radii, spacing, type } from "../theme";
import IconBubble from "../components/IconBubble";

/**
 * Medicines are chosen from Table 2 (Group B, Group C, or label-dependent
 * "B or C") so every reminder carries its clinically reviewed delay group.
 * Group A medicines are not selectable (excluded from the study).
 */

type DoseTime = { hour: string; minute: string; period: "AM" | "PM" };
const defaultTime = (): DoseTime => ({ hour: "8", minute: "00", period: "AM" });

function displayTime(time: string) {
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

function reminderTimingNote(group: MedicineGroup, contextAware: boolean): string {
  if (group === "B" || !contextAware) return "Reminder comes exactly at the scheduled time.";
  return "Reminder may come up to 30 minutes later if you seem busy.";
}

export default function MedicationsScreen() {
  const { arm, engine } = useStudy();
  const contextAware = arm === "context-aware";
  const [medications, setMedications] = useState<Medication[]>([]);
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<CatalogEntry | null>(null);
  const [labelRequirement, setLabelRequirement] = useState<boolean | null>(null);
  const [notListed, setNotListed] = useState(false);
  const [times, setTimes] = useState<DoseTime[]>([defaultTime()]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(() => {
    getMedications().then(setMedications).catch(() => setError("We could not load your medicines. Please reopen this screen."));
  }, []);
  useFocusEffect(refresh);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return SELECTABLE_MEDICINES.filter((m) => m.name.toLowerCase().includes(q)).slice(0, 8);
  }, [search]);

  const group = selected ? resolveGroup(selected, labelRequirement) : null;

  function resetForm() {
    setAdding(false); setSearch(""); setSelected(null); setLabelRequirement(null); setNotListed(false);
    setTimes([defaultTime()]); setError("");
  }

  function updateTime(index: number, patch: Partial<DoseTime>) {
    setTimes((previous) => previous.map((time, i) => (i === index ? { ...time, ...patch } : time)));
  }

  async function handleAdd() {
    if (saving) return;
    setError("");
    if (!selected) { setError("Please choose your medicine from the list."); return; }
    if (!group) { setError("Please answer the question about your medicine's label."); return; }
    if (times.some((t) => !/^\d{1,2}$/.test(t.hour) || !/^\d{1,2}$/.test(t.minute) || +t.hour < 1 || +t.hour > 12 || +t.minute > 59)) {
      setError("Use an hour from 1 to 12 and minutes from 00 to 59."); return;
    }
    const storedTimes = [...new Set(times.map((t) => `${String((+t.hour % 12) + (t.period === "PM" ? 12 : 0)).padStart(2, "0")}:${t.minute.padStart(2, "0")}`))].sort();
    setSaving(true);
    try {
      await addMedication({ name: selected.name, times: storedTimes, catalogId: selected.id, group });
      resetForm();
      refresh();
      engine.refreshSchedule();
    } catch {
      setError("Your medicine could not be saved. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  function handleRemove(med: Medication) {
    Alert.alert("Remove medicine?", `This will stop reminders for ${med.name}.`, [
      { text: "Keep medicine", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () =>
          removeMedication(med.id)
            .then(() => { refresh(); engine.refreshSchedule(); })
            .catch(() => setError("We could not remove this medicine. Please try again.")),
      },
    ]);
  }

  return (
    <Screen>
      <View style={styles.header}>
        <IconBubble name="medkit" tone="peach" size={56} />
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={type.greeting}>My medicines</Text>
          <Text style={type.bodyMuted}>Your daily medicines and times</Text>
        </View>
      </View>
      {!adding && <PrimaryButton label="Add a medicine" icon="add-circle-outline" onPress={() => { setError(""); setAdding(true); }} />}

      {adding && (
        <Card style={styles.form}>
          <Text accessibilityRole="header" style={type.title}>Add a medicine</Text>

          <Text style={type.subtitle}>1. Find your medicine</Text>
          {!selected ? (
            <>
              <TextInput
                accessibilityLabel="Search medicine name"
                style={styles.input}
                value={search}
                onChangeText={(v) => { setSearch(v); setNotListed(false); }}
                placeholder="Type the generic name, e.g. Losartan"
                placeholderTextColor={colors.textSecondary}
                autoCorrect={false}
                editable={!saving}
              />
              {matches.map((m) => (
                <Pressable key={m.id} accessibilityRole="button" accessibilityLabel={`${m.name}, ${m.condition}`} onPress={() => { setSelected(m); setLabelRequirement(null); }} style={styles.match}>
                  <View style={{ flex: 1 }}>
                    <Text style={type.body}>{m.name}</Text>
                    <Text style={type.caption}>{m.condition}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={22} color={colors.primary} />
                </Pressable>
              ))}
              {search.trim().length > 1 && matches.length === 0 && <Text style={type.bodyMuted}>No medicine in the study list matches "{search.trim()}".</Text>}
              <Pressable accessibilityRole="button" onPress={() => setNotListed(true)} style={styles.linkButton}>
                <Text style={styles.linkText}>My medicine is not on the list</Text>
              </Pressable>
              {notListed && (
                <Card style={styles.notice}>
                  <Text style={type.body}>
                    Only the medicines on the study list are included. Some medicines (for example insulin, blood thinners, clonidine, theophylline, liothyronine or PTU) are not part of this study. Please e-mail {SUPPORT_EMAIL} and keep following your doctor's instructions.
                  </Text>
                </Card>
              )}
            </>
          ) : (
            <View style={styles.selected}>
              <View style={{ flex: 1 }}>
                <Text style={type.subtitle}>{selected.name}</Text>
                <Text style={type.caption}>{selected.condition} · {selected.timing}</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Change medicine" onPress={() => { setSelected(null); setLabelRequirement(null); }} style={styles.changeButton}>
                <Text style={styles.linkText}>Change</Text>
              </Pressable>
            </View>
          )}

          {selected?.group === "B_OR_C" && (
            <>
              <Text style={type.subtitle}>Check your medicine's label</Text>
              <Text style={type.body}>Does the label say to take it with food, before a meal, on an empty stomach, or apart from other medicines?</Text>
              <View style={styles.timeRow}>
                {([true, false] as const).map((answer) => {
                  const checked = labelRequirement === answer;
                  return (
                    <Pressable key={String(answer)} accessibilityRole="radio" accessibilityState={{ checked }} onPress={() => setLabelRequirement(answer)} style={[styles.period, checked && styles.selectedOption]}>
                      <Text style={[type.button, { color: checked ? colors.textOnPrimary : colors.primary }]}>{answer ? "Yes" : "No"}{checked ? "  ✓" : ""}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}
          {selected?.conditional && <Text style={type.bodyMuted}>Note: {selected.conditional}. The researchers will confirm this with you.</Text>}
          {group && <Text style={type.bodyMuted}>{reminderTimingNote(group, contextAware)}</Text>}

          <Text style={type.subtitle}>2. Daily reminder times</Text>
          <Text style={type.bodyMuted}>Choose AM for morning or PM for afternoon and evening.</Text>
          {times.map((time, index) => (
            <View key={index} style={styles.timeCard}>
              <Text style={type.subtitle}>Reminder {index + 1}</Text>
              <View style={styles.timeRow}>
                <View style={styles.timeField}><Text style={type.caption}>Hour</Text><TextInput accessibilityLabel={`Reminder ${index + 1} hour`} style={styles.input} value={time.hour} onChangeText={(hour) => updateTime(index, { hour })} keyboardType="number-pad" maxLength={2} editable={!saving} /></View>
                <Text style={type.title}>:</Text>
                <View style={styles.timeField}><Text style={type.caption}>Minute</Text><TextInput accessibilityLabel={`Reminder ${index + 1} minute`} style={styles.input} value={time.minute} onChangeText={(minute) => updateTime(index, { minute })} keyboardType="number-pad" maxLength={2} editable={!saving} /></View>
              </View>
              <View style={styles.timeRow}>
                {(["AM", "PM"] as const).map((period) => (
                  <Pressable key={period} accessibilityRole="radio" accessibilityLabel={`Reminder ${index + 1}, ${period}`} accessibilityState={{ checked: time.period === period, disabled: saving }} disabled={saving} onPress={() => updateTime(index, { period })} style={[styles.period, time.period === period && styles.selectedOption]}>
                    <Text style={[type.button, { color: time.period === period ? colors.textOnPrimary : colors.primary }]}>{period}{time.period === period ? "  ✓" : ""}</Text>
                  </Pressable>
                ))}
              </View>
              {times.length > 1 && <SecondaryButton label="Remove this time" onPress={() => setTimes((previous) => previous.filter((_, i) => i !== index))} disabled={saving} />}
            </View>
          ))}
          <SecondaryButton label="Add another time" icon="add" onPress={() => setTimes((previous) => [...previous, defaultTime()])} disabled={saving} />
          <PrimaryButton label="Save medicine" icon="checkmark-circle-outline" onPress={handleAdd} loading={saving} disabled={!group} />
          <SecondaryButton label="Cancel" disabled={saving} onPress={resetForm} />
        </Card>
      )}

      {!!error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}

      {medications.length === 0 && !adding && (
        <Card style={styles.empty}>
          <IconBubble name="heart" tone="lavender" size={80} />
          <Text style={type.title}>Your medicines go here</Text>
          <Text style={[type.bodyMuted, { textAlign: "center" }]}>Tap Add a medicine to set up your first daily reminder.</Text>
        </Card>
      )}

      {medications.map((med) => (
        <Card key={med.id} style={styles.form}>
          <View style={styles.heading}><IconBubble name="medkit" tone="peach" size={48} /><Text style={[type.title, { flex: 1 }]}>{med.name}</Text></View>
          <Text style={type.caption}>Every day · {reminderTimingNote(effectiveGroup(med), contextAware)}</Text>
          <View style={styles.chips}>
            {med.times.map((time) => (
              <View key={time} style={styles.chip}><Ionicons name="alarm-outline" size={20} color={colors.primary} /><Text style={styles.chipText}>{displayTime(time)}</Text></View>
            ))}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${med.name}`} onPress={() => handleRemove(med)} style={styles.remove}>
            <Ionicons name="trash-outline" size={20} color={colors.danger} /><Text style={styles.removeText}>Remove medicine</Text>
          </Pressable>
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.xs },
  form: { gap: spacing.md },
  input: { minHeight: 60, borderWidth: 2, borderColor: colors.border, borderRadius: radii.sm, padding: spacing.md, fontSize: 20, fontFamily: fonts.bold, color: colors.textPrimary, backgroundColor: colors.surface },
  match: { minHeight: minTouchTarget, flexDirection: "row", alignItems: "center", gap: spacing.sm, borderWidth: 2, borderColor: colors.border, borderRadius: radii.sm, padding: spacing.md, backgroundColor: colors.surface },
  selected: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.primarySoft, borderRadius: radii.sm, padding: spacing.md },
  changeButton: { minHeight: minTouchTarget, justifyContent: "center", paddingHorizontal: spacing.sm },
  linkButton: { minHeight: minTouchTarget, justifyContent: "center" },
  linkText: { fontSize: 18, fontFamily: fonts.bold, color: colors.primary, textDecorationLine: "underline" },
  notice: { backgroundColor: colors.warningSoft, borderColor: colors.warning },
  timeCard: { backgroundColor: colors.lavender, borderRadius: radii.md, padding: spacing.md, gap: spacing.md },
  timeRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  timeField: { flex: 1, gap: spacing.sm },
  period: { flex: 1, minHeight: minTouchTarget, borderWidth: 2, borderColor: colors.primary, borderRadius: radii.pill, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", padding: spacing.sm },
  selectedOption: { backgroundColor: colors.primary },
  error: { color: colors.danger, fontSize: 18, fontFamily: fonts.bold },
  empty: { alignItems: "center", gap: spacing.md, paddingVertical: spacing.xl },
  heading: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.primarySoft, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radii.pill },
  chipText: { fontSize: 18, fontFamily: fonts.bold, color: colors.primary },
  remove: { minHeight: minTouchTarget, flexDirection: "row", alignItems: "center", gap: spacing.sm },
  removeText: { fontSize: 18, fontFamily: fonts.bold, color: colors.danger },
});
