import React from "react";
import { View, Text, ScrollView, Pressable, StyleSheet } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Ionicons } from "@expo/vector-icons";
import type { RootStackParamList } from "../navigation/RootNavigator";
import Card from "../components/Card";
import { DangerButton } from "../components/Buttons";
import { colors, spacing, type } from "../theme";
import { useStudy } from "../study/StudyContext";

type Props = NativeStackScreenProps<RootStackParamList, "Developer">;

const ITEMS: { title: string; subtitle: string; icon: keyof typeof Ionicons.glyphMap; route: keyof RootStackParamList }[] = [
  { title: "Live Sensor & Decision Shell", subtitle: "Raw location, accelerometer, and rule/classifier output", icon: "pulse", route: "DebugHome" },
  { title: "Notification Engine", subtitle: "Scheduled Reminder → Context → Delivery pipeline state", icon: "notifications", route: "EngineStatus" },
  { title: "Reminder History", subtitle: "Delivered reminders: delivery type, context, response time", icon: "time", route: "ReminderHistory" },
  { title: "Model Info", subtitle: "Random Forest metadata and env status", icon: "analytics", route: "ModelInfo" },
];

export default function DeveloperScreen({ navigation }: Props) {
  const { participant, resetEnrollmentForDevelopment } = useStudy();
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={type.bodyMuted}>
        Diagnostics for testing and thesis demonstration. Only reachable in development builds; participants never see this.
      </Text>
      {ITEMS.map((item) => (
        <Pressable key={item.route} onPress={() => navigation.navigate(item.route as never)}>
          <Card style={styles.row}>
            <Ionicons name={item.icon} size={24} color={colors.primary} />
            <View style={styles.rowText}>
              <Text style={type.subtitle}>{item.title}</Text>
              <Text style={type.bodyMuted}>{item.subtitle}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
          </Card>
        </Pressable>
      ))}
      <Text style={[type.bodyMuted, { marginTop: spacing.lg }]}>
        Enrolled as {participant?.code ?? "—"} ({participant?.arm ?? "—"}). Resetting returns to the consent flow; set
        EXPO_PUBLIC_STUDY_ARM=fixed-time in .env to test the control version without Firebase.
      </Text>
      <DangerButton label="Reset enrollment (development only)" icon="refresh" onPress={() => { resetEnrollmentForDevelopment(); }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.md, gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.sm },
  rowText: { flex: 1 },
});
