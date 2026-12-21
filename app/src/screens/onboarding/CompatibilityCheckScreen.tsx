import React, { useCallback, useEffect, useState } from "react";
import { View, Text, StyleSheet, Platform, Linking, AppState, Pressable } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Screen from "../../components/Screen";
import Card from "../../components/Card";
import { PrimaryButton, SecondaryButton } from "../../components/Buttons";
import { colors, minTouchTarget, radii, spacing, type } from "../../theme";
import { useStudy } from "../../study/StudyContext";
import { configurePushService, getNotificationPermissionGranted } from "../../notifications/pushService";
import { getLocationPermissionGranted, requestLocationPermission, requestMotionPermission } from "../../services/sensors";

/**
 * In-app compatibility check (Ch.III J "Device Conditions"): minimum OS
 * version and notification permission for both versions; location and motion
 * permission and battery-optimization guidance for the context-aware version
 * only. The fixed-time version never asks for location or motion access.
 */

const MIN_IOS = 14;
const MIN_ANDROID_API = 26; // Android 8.0 (Oreo)

function osSupported(): { ok: boolean; label: string } {
  if (Platform.OS === "ios") {
    const v = parseFloat(String(Platform.Version));
    return { ok: v >= MIN_IOS, label: `iOS ${Platform.Version} (needs ${MIN_IOS}.0 or higher)` };
  }
  const api = Number(Platform.Version);
  return { ok: api >= MIN_ANDROID_API, label: `Android API ${api} (needs Android 8.0 or higher)` };
}

export default function CompatibilityCheckScreen() {
  const { arm, updateParticipant } = useStudy();
  const contextAware = arm === "context-aware";
  const os = osSupported();
  const [notifications, setNotifications] = useState(false);
  const [location, setLocation] = useState(false);
  const [motion, setMotion] = useState(false);
  const [batteryConfirmed, setBatteryConfirmed] = useState(Platform.OS !== "android");

  const refresh = useCallback(async () => {
    setNotifications(await getNotificationPermissionGranted());
    if (contextAware) setLocation(await getLocationPermissionGranted());
  }, [contextAware]);

  useEffect(() => {
    refresh();
    // Re-check when the participant comes back from the phone's Settings app.
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") refresh(); });
    return () => sub.remove();
  }, [refresh]);

  const allOk = os.ok && notifications && (!contextAware || (location && motion && batteryConfirmed));

  return (
    <Screen>
      <Text accessibilityRole="header" style={type.greeting}>Phone check</Text>
      <Text style={type.bodyMuted}>Let's make sure your phone is ready for the 14-day study.</Text>

      <CheckItem ok={os.ok} title="Phone software" detail={os.label} />
      {!os.ok && <Text style={styles.error}>This phone's software is too old for the study. Please contact the researchers.</Text>}

      <CheckItem ok={notifications} title="Notifications allowed" detail="Needed to show your medicine reminders with sound.">
        {!notifications && (
          <SecondaryButton label="Allow notifications" icon="notifications-outline" onPress={async () => {
            const granted = await configurePushService();
            setNotifications(granted);
            if (!granted) Linking.openSettings();
          }} />
        )}
      </CheckItem>

      {contextAware && (
        <>
          <CheckItem ok={location} title="Location access" detail="The adaptive version uses your location to time reminders.">
            {!location && (
              <SecondaryButton label="Allow location" icon="location-outline" onPress={async () => {
                const granted = await requestLocationPermission();
                setLocation(granted);
                if (!granted) Linking.openSettings();
              }} />
            )}
          </CheckItem>
          <CheckItem ok={motion} title="Motion access" detail="The adaptive version uses motion to tell when you're busy.">
            {!motion && (
              <SecondaryButton label="Allow motion" icon="walk-outline" onPress={async () => setMotion(await requestMotionPermission())} />
            )}
          </CheckItem>
          {Platform.OS === "android" && (
            <CheckItem ok={batteryConfirmed} title="Battery saver off for this app" detail='In Settings, open Apps > this app > Battery, and choose "Unrestricted" so reminders are not paused.'>
              <SecondaryButton label="Open phone settings" icon="settings-outline" onPress={() => Linking.openSettings()} />
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: batteryConfirmed }}
                onPress={() => setBatteryConfirmed((v) => !v)}
                style={styles.checkbox}
              >
                <Ionicons name={batteryConfirmed ? "checkbox" : "square-outline"} size={28} color={colors.primary} />
                <Text style={type.body}>I've set battery use to Unrestricted</Text>
              </Pressable>
            </CheckItem>
          )}
        </>
      )}

      <PrimaryButton label="Start the study" icon="checkmark-circle-outline" disabled={!allOk} onPress={() => updateParticipant({ compatibilityCheckedAt: Date.now() })} />
      {!allOk && <Text style={type.bodyMuted}>Finish the steps above to continue.</Text>}
    </Screen>
  );
}

function CheckItem({ ok, title, detail, children }: { ok: boolean; title: string; detail: string; children?: React.ReactNode }) {
  return (
    <Card style={styles.item}>
      <View style={styles.itemHeader}>
        <Ionicons name={ok ? "checkmark-circle" : "alert-circle"} size={28} color={ok ? colors.safe : colors.warning} />
        <View style={styles.itemText}>
          <Text style={type.subtitle}>{title}</Text>
          <Text style={type.bodyMuted}>{ok ? "Ready" : detail}</Text>
        </View>
      </View>
      {children}
    </Card>
  );
}

const styles = StyleSheet.create({
  item: { gap: spacing.md },
  itemHeader: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  itemText: { flex: 1 },
  error: { color: colors.danger, fontSize: 18 },
  checkbox: { minHeight: minTouchTarget, flexDirection: "row", alignItems: "center", gap: spacing.sm, borderRadius: radii.sm },
});
