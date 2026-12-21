import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, Text, StyleSheet, Pressable, AppState, Linking } from "react-native";
import { useFocusEffect, CompositeScreenProps } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import type { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import { Ionicons } from "@expo/vector-icons";
import type { RootStackParamList, MainTabParamList } from "../navigation/RootNavigator";
import Screen from "../components/Screen";
import Card from "../components/Card";
import StatusPill, { PillTone } from "../components/StatusPill";
import { PrimaryButton } from "../components/Buttons";
import MiniMap from "../components/MiniMap";
import { colors, fonts, radii, spacing, type } from "../theme";
import IconBubble from "../components/IconBubble";
import { getMedications, Medication } from "../services/medications";
import { computeTodaysOccurrences } from "../notifications/scheduledReminderModule";
import { reminderJobKey } from "../notifications/types";
import { getHomeCoordinate, isAtHome, Coordinate } from "../services/home";
import { useStudy } from "../study/StudyContext";
import { getNotificationPermissionGranted } from "../notifications/pushService";
import { logNotificationPermission } from "../services/firebase";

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

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

type RowState = "upcoming" | "waiting" | "reminded" | "taken" | "missed";

interface ScheduleRow {
  key: string;
  medicationName: string;
  scheduledFor: number;
  state: RowState;
}

export default function HomeScreen({ navigation }: Props) {
  const { engine, location, arm } = useStudy();
  const contextAware = arm === "context-aware";
  const [medications, setMedications] = useState<Medication[]>([]);
  const [home, setHome] = useState<Coordinate | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      getMedications().then(setMedications);
      getHomeCoordinate().then(setHome);
    }, [])
  );

  // TC-10: if notifications are turned off after enrollment, reminders stop
  // silently. Re-check on focus and whenever the app returns to the
  // foreground, warn on screen, and log each change for the researchers.
  const [notificationsOn, setNotificationsOn] = useState<boolean | null>(null);
  const checkNotifications = useCallback(() => {
    getNotificationPermissionGranted()
      .then((granted) => {
        setNotificationsOn((previous) => {
          if (previous !== granted) logNotificationPermission(granted, Date.now()).catch(() => {});
          return granted;
        });
      })
      .catch(() => {});
  }, []);
  useFocusEffect(checkNotifications);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") checkNotifications(); });
    return () => sub.remove();
  }, [checkNotifications]);

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  const schedule: ScheduleRow[] = useMemo(() => {
    const jobsByKey = new Map(engine.jobs.map((j) => [j.key, j]));
    return computeTodaysOccurrences(medications, now)
      .map((occ) => {
        const key = reminderJobKey(occ.medicationId, occ.scheduledFor);
        const job = jobsByKey.get(key);
        let state: RowState;
        if (job?.confirmedAt) state = "taken";
        else if (occ.scheduledFor > now.getTime()) state = "upcoming";
        else if (job?.status === "delivered") state = "reminded";
        else if (job) state = "waiting";
        else state = "missed";
        return { key, medicationName: occ.medicationName, scheduledFor: occ.scheduledFor, state };
      })
      .sort((a, b) => a.scheduledFor - b.scheduledFor);
  }, [medications, engine.jobs, now]);

  // Only doses whose reminder has actually been delivered get the prominent card.
  // A "waiting" dose is being held by the Adaptive Delay Module (Group C, context-aware
  // version); showing the card at the due time would act as an on-time reminder and
  // defeat the delay whenever the app is open.
  const dueNow = schedule.filter((s) => s.state === "reminded");
  const nextDose = schedule.find((s) => s.state === "upcoming") ?? null;
  const takenCount = schedule.filter((s) => s.state === "taken").length;
  const locationHome = location.coords ? isAtHome(location.coords, home) : null;

  async function confirm(key: string) {
    setConfirming(key);
    try {
      await engine.confirmDose(key);
    } finally {
      setConfirming(null);
    }
  }

  return (
    <Screen>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={type.greeting}>{greeting(now)} 👋</Text>
          <Text style={type.bodyMuted}>
            {now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
          </Text>
        </View>
        <IconBubble name={now.getHours() < 18 ? "sunny" : "moon"} tone={now.getHours() < 18 ? "butter" : "lavender"} size={56} />
      </View>

      {notificationsOn === false && (
        <Card style={styles.warnCard}>
          <View style={styles.heroHeader}>
            <IconBubble name="notifications-off" tone="danger" size={44} />
            <Text style={[type.subtitle, { flex: 1 }]}>Reminders are turned off</Text>
          </View>
          <Text style={type.body}>Your phone is blocking this app's notifications, so you will not be reminded to take your medicines.</Text>
          <PrimaryButton label="Turn on notifications" icon="notifications" onPress={() => { Linking.openSettings(); }} />
        </Card>
      )}

      {/* Due doses first: confirming is one tap on a prominent button (Ch.III H). */}
      {dueNow.map((row) => (
        <Card key={row.key} style={styles.dueCard}>
          <View style={styles.heroHeader}>
            <IconBubble name="alarm" tone="peach" size={44} />
            <Text style={type.subtitle}>Time for your medicine!</Text>
          </View>
          <Text style={styles.heroMed}>{row.medicationName}</Text>
          <Text style={type.bodyMuted}>Scheduled for {formatTime(row.scheduledFor)}</Text>
          <PrimaryButton
            label="I took it"
            icon="checkmark-circle"
            loading={confirming === row.key}
            onPress={() => confirm(row.key)}
          />
        </Card>
      ))}

      {dueNow.length === 0 && (
        <Card style={styles.heroCard}>
          {nextDose ? (
            <>
              <View style={styles.heroHeader}>
                <IconBubble name="medkit" tone="peach" size={44} />
                <Text style={type.subtitle}>Next up</Text>
              </View>
              <Text style={styles.heroMed}>{nextDose.medicationName}</Text>
              <Text style={styles.heroTime}>{formatTime(nextDose.scheduledFor)}</Text>
            </>
          ) : medications.length === 0 ? (
            <>
              <View style={styles.heroHeader}>
                <IconBubble name="sparkles" tone="peach" size={44} />
                <Text style={[type.subtitle, { flex: 1 }]}>Let's set up your reminders</Text>
              </View>
              <Text style={type.body}>Add the daily medicines you take, with their times.</Text>
              <PrimaryButton label="Add my first medicine" icon="add-circle-outline" onPress={() => navigation.navigate("MedicationsTab")} />
            </>
          ) : (
            <View style={styles.heroHeader}>
              <IconBubble name="happy" tone="mint" size={44} />
              <Text style={type.subtitle}>All done for today. Great job! 🎉</Text>
            </View>
          )}
        </Card>
      )}

      {contextAware && (
        <Pressable accessibilityRole="button" accessibilityLabel="View my place and home location" onPress={() => navigation.navigate("LocationTab")}>
          <Card style={styles.locationCardOuter}>
            {location.status !== "denied" && location.status !== "error" && (
              <MiniMap current={location.coords} home={home} height={150} style={styles.miniMap} />
            )}
            <View style={styles.locationCard}>
              <IconBubble name={locationHome ? "home" : "walk"} tone={locationHome ? "mint" : "sky"} size={44} />
              <View style={styles.locationText}>
                <Text style={type.subtitle}>
                  {location.status === "denied" ? "Allow location access" : location.status === "error" ? "Location unavailable" : !home ? "Save your home location" : locationHome === null ? "Finding your location..." : locationHome ? "You're near home" : "You're away from home"}
                </Text>
                <Text style={type.bodyMuted}>View your place and directions</Text>
              </View>
              <Ionicons name="chevron-forward" size={24} color={colors.primary} />
            </View>
          </Card>
        </Pressable>
      )}

      <View style={styles.sectionHeader}>
        <Text style={type.title}>Today's schedule</Text>
        {schedule.length > 0 && <Text style={type.caption}>{takenCount} of {schedule.length} taken</Text>}
      </View>
      {schedule.length === 0 && (
        <Card>
          <Text style={type.bodyMuted}>Add a medicine to see your daily reminder times here.</Text>
        </Card>
      )}
      {schedule.map((row) => (
        <Card key={row.key} style={[styles.scheduleRow, row.state === "taken" && styles.scheduleRowDone]}>
          <IconBubble name={row.state === "taken" ? "checkmark" : "time"} tone={row.state === "taken" ? "mint" : "lavender"} size={44} />
          <View style={styles.scheduleInfo}>
            <Text style={styles.scheduleMed}>{row.medicationName}</Text>
            <Text style={type.bodyMuted}>{formatTime(row.scheduledFor)}</Text>
          </View>
          <StatusPill label={STATE_LABEL[row.state]} tone={STATE_TONE[row.state]} />
        </Card>
      ))}
    </Screen>
  );
}

const STATE_LABEL: Record<RowState, string> = {
  upcoming: "Upcoming",
  waiting: "Due",
  reminded: "Reminded",
  taken: "Taken",
  missed: "Time passed",
};
const STATE_TONE: Record<RowState, PillTone> = {
  upcoming: "neutral",
  waiting: "warning",
  reminded: "warning",
  taken: "safe",
  missed: "danger",
};

const styles = StyleSheet.create({
  warnCard: { gap: spacing.md, borderWidth: 2, borderColor: colors.danger },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.xs },
  heroCard: { backgroundColor: colors.primarySoft, borderColor: colors.primarySoft, gap: spacing.md },
  dueCard: { backgroundColor: colors.peach, borderColor: colors.peachInk, borderWidth: 2, gap: spacing.md },
  heroHeader: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  heroMed: { fontSize: 30, fontFamily: fonts.extraBold, color: colors.textPrimary },
  heroTime: { fontSize: 40, fontFamily: fonts.extraBold, color: colors.primary },
  locationCardOuter: {},
  miniMap: { marginBottom: spacing.md, borderRadius: radii.md, overflow: "hidden" },
  locationCard: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  locationText: { flex: 1 },
  sectionHeader: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginTop: spacing.sm },
  scheduleRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md },
  scheduleRowDone: { backgroundColor: colors.safeSoft, borderColor: colors.safeSoft },
  scheduleMed: { fontSize: 19, fontFamily: fonts.bold, color: colors.textPrimary },
  scheduleInfo: { flex: 1 },
});
