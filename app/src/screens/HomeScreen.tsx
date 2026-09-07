import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, Pressable } from "react-native";
import { useFocusEffect, CompositeScreenProps } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import type { RootStackParamList, MainTabParamList } from "../navigation/RootNavigator";
import Screen from "../components/Screen";
import Card from "../components/Card";
import StatusPill, { PillTone } from "../components/StatusPill";
import { PrimaryButton } from "../components/Buttons";
import { colors, spacing, type } from "../theme";
import { getMedications, Medication } from "../services/medications";
import { computeTodaysOccurrences } from "../notifications/scheduledReminderModule";
import { reminderJobKey } from "../notifications/types";
import { useNotificationEngine } from "../notifications/notificationEngine";
import { useLocation } from "../services/sensors";
import { getHomeCoordinate, isAtHome, Coordinate } from "../services/home";

type Props = CompositeScreenProps<
  BottomTabScreenProps<MainTabParamList, "HomeTab">,
  NativeStackScreenProps<RootStackParamList>
>;

function greeting(now: Date): string {
  const h = now.getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

interface ScheduleRow {
  key: string;
  medicationName: string;
  scheduledFor: number;
  state: "upcoming" | "reminded" | "checking" | "missed";
}

export default function HomeScreen({ navigation }: Props) {
  const [medications, setMedications] = useState<Medication[]>([]);
  const [home, setHome] = useState<Coordinate | null>(null);
  const engine = useNotificationEngine();
  const location = useLocation();

  const loadData = useCallback(() => {
    getMedications().then(setMedications);
    getHomeCoordinate().then(setHome);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(timer); }, []);

  const schedule: ScheduleRow[] = useMemo(() => {
    const occurrences = computeTodaysOccurrences(medications, now);
    const jobsByKey = new Map(engine.jobs.map((j) => [j.key, j]));
    return occurrences
      .map((occ) => {
        const key = reminderJobKey(occ.medicationId, occ.scheduledFor);
        const job = jobsByKey.get(key);
        let state: ScheduleRow["state"];
        if (occ.scheduledFor > now.getTime()) state = "upcoming";
        else if (job?.status === "delivered") state = "reminded";
        else if (job) state = "checking";
        else state = "missed";
        return { key, medicationName: occ.medicationName, scheduledFor: occ.scheduledFor, state };
      })
      .sort((a, b) => a.scheduledFor - b.scheduledFor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [medications, engine.jobs, now]);

  const nextDose = schedule.find((s) => s.state === "upcoming" || s.state === "checking") ?? null;
  const locationHome = location.coords ? isAtHome(location.coords, home) : null;

  return (
    <Screen>
      <Text accessibilityRole="header" style={type.greeting}>{greeting(now)}</Text>
      <Text style={[type.bodyMuted, styles.dateText]}>
        {now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
      </Text>

      <Card style={styles.heroCard}>
        {nextDose ? (
          <>
            <View style={styles.heroHeader}>
              <Ionicons name="medkit" size={28} color={colors.primary} />
              <Text style={type.subtitle}>Next dose</Text>
            </View>
            <Text style={styles.heroMed}>{nextDose.medicationName}</Text>
            <Text style={[type.body, styles.heroTime]}>
              {new Date(nextDose.scheduledFor).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
            </Text>
          </>
        ) : (
          <View style={styles.heroHeader}>
            <Ionicons name="checkmark-circle" size={28} color={colors.safe} />
            <Text style={type.subtitle}>{medications.length === 0 ? "Let's set up your reminders" : "No upcoming reminders today"}</Text>
          </View>
        )}
      </Card>

      <Pressable accessibilityRole="button" accessibilityLabel="View my place and home location" onPress={() => navigation.navigate("LocationTab")}>
        <Card style={styles.locationCard}>
          <Ionicons
            name={locationHome ? "home" : "walk"}
            size={26}
            color={locationHome ? colors.safe : colors.textSecondary}
          />
          <View style={styles.locationText}>
            <Text style={type.subtitle}>
              {location.status === "denied" ? "Allow location access" : location.status === "error" ? "Location unavailable" : !home ? "Save your home location" : locationHome === null ? "Finding your location..." : locationHome ? "You're near home" : "You're away from home"}
            </Text>
            <Text style={type.bodyMuted}>View your place and directions</Text>
          </View>
          <Ionicons name="chevron-forward" size={22} color={colors.textSecondary} />
        </Card>
      </Pressable>

      <Text style={[type.title, styles.sectionTitle]}>Today's schedule</Text>
      {schedule.length === 0 && (
        <Card>
          <Text style={type.bodyMuted}>Add a medicine to see your daily reminder times here.</Text>
        </Card>
      )}
      {schedule.map((row) => (
        <Card key={row.key} style={styles.scheduleRow}>
          <View style={styles.scheduleInfo}>
            <Text style={type.body}>{row.medicationName}</Text>
            <Text style={type.bodyMuted}>
              {new Date(row.scheduledFor).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
            </Text>
          </View>
          <StatusPill label={STATE_LABEL[row.state]} tone={STATE_TONE[row.state]} />
        </Card>
      ))}

      <PrimaryButton
        label="Manage my medicines"
        icon="add-circle"
        onPress={() => navigation.navigate("MedicationsTab")}
        style={styles.addButton}
      />

      <Pressable accessibilityRole="button" accessibilityLabel="Developer tools" onPress={() => navigation.navigate("Developer")} style={styles.devLink}>
        <Ionicons name="build-outline" size={16} color={colors.textSecondary} />
        <Text style={styles.devLinkText}>Developer tools</Text>
      </Pressable>
    </Screen>
  );
}

const STATE_LABEL: Record<ScheduleRow["state"], string> = {
  upcoming: "Upcoming",
  reminded: "Reminded",
  checking: "Preparing reminder",
  missed: "Time passed",
};
const STATE_TONE: Record<ScheduleRow["state"], PillTone> = {
  upcoming: "neutral",
  reminded: "safe",
  checking: "warning",
  missed: "danger",
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, paddingBottom: spacing.xl },
  dateText: { marginTop: spacing.xs, marginBottom: spacing.lg },
  heroCard: { backgroundColor: colors.primarySoft, borderColor: colors.primary, marginBottom: spacing.md },
  heroHeader: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  heroMed: { fontSize: 30, fontWeight: "700", color: colors.textPrimary, marginTop: spacing.sm },
  heroTime: { marginTop: spacing.sm, fontSize: 36, fontWeight: "700", color: colors.primary },
  locationCard: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.lg },
  locationText: { flex: 1 },
  sectionTitle: { marginBottom: spacing.sm },
  scheduleRow: { gap: spacing.md, marginBottom: spacing.sm },
  scheduleInfo: { flex: 1 },
  addButton: { marginTop: spacing.lg },
  devLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.xs, marginTop: spacing.xl, padding: spacing.sm, minHeight: 56 },
  devLinkText: { color: colors.textSecondary, fontSize: 14 },
});
