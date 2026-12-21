import React, { useCallback, useState } from "react";
import { View, Text, StyleSheet, Alert, Linking } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import Card from "../components/Card";
import Screen from "../components/Screen";
import MiniMap from "../components/MiniMap";
import { PrimaryButton, SecondaryButton } from "../components/Buttons";
import { colors, spacing, type } from "../theme";
import IconBubble from "../components/IconBubble";
import { useStudy } from "../study/StudyContext";
import { getHomeCoordinate, setHomeCoordinate, isAtHome, haversineMeters, Coordinate } from "../services/home";

export default function LocationScreen() {
  const { location } = useStudy();
  const [home, setHome] = useState<Coordinate | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  useFocusEffect(useCallback(() => {
    getHomeCoordinate().then(setHome).catch(() => setMessage("We could not load your saved home. Please try again."));
  }, []));
  async function saveHome() {
    if (!location.coords) return;
    setSaving(true);
    try {
      const coord = { latitude: location.coords.latitude, longitude: location.coords.longitude };
      await setHomeCoordinate(coord);
      setHome(coord);
      setMessage("Your home has been saved.");
    } catch { setMessage("Home could not be saved. Please try again."); }
    finally { setSaving(false); }
  }
  function confirmHome() {
    Alert.alert(home ? "Change your home?" : "Are you at home?", "Your current location will be saved as home.", [
      { text: "Cancel", style: "cancel" }, { text: "Save home", onPress: saveHome },
    ]);
  }
  async function openLink(url: string) {
    try { await Linking.openURL(url); }
    catch { setMessage("We could not open Maps. Please try again."); }
  }
  const atHome = location.coords && home ? isAtHome(location.coords, home) : null;
  const distance = location.coords && home ? haversineMeters(location.coords, home) : null;
  const title = location.status === "denied" ? "Allow location access" : location.status === "error" ? "Location unavailable" : !home ? "Let's save your home" : !location.coords ? "Finding your location..." : atHome ? "You're near home" : "You're away from home";
  return (
    <Screen>
      <View style={styles.header}>
        <IconBubble name="location" tone="sky" size={56} />
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={type.greeting}>My place</Text>
          <Text style={type.bodyMuted}>A familiar place, one tap away</Text>
        </View>
      </View>
      <Card style={styles.statusCard}>
        {location.status === "denied" || location.status === "error"
          ? <View style={styles.iconWrap}><Ionicons name={atHome ? "home" : "location"} size={44} color={colors.primary} /></View>
          : <MiniMap
              current={location.coords}
              home={home}
              height={230}
              accessibilityLabel="Map of your location and home. Tap to open in Maps."
              onPress={location.coords ? () => openLink(`https://www.google.com/maps/search/?api=1&query=${location.coords!.latitude}%2C${location.coords!.longitude}`) : undefined}
            />}
        <Text style={[type.title, styles.center]}>{title}</Text>
        <Text style={[type.bodyMuted, styles.center]}>
          {location.status === "denied" ? "Allow location in your phone settings to see how far you are from home."
            : location.status === "error" ? "Check that your phone's location is turned on, then return to this screen."
            : !home ? "When you're at home, save this place so it's easy to find again."
            : distance !== null ? `About ${distance < 1000 ? `${Math.round(distance)} metres` : `${(distance / 1000).toFixed(1)} km`} from your saved home.`
            : "Waiting for your phone's location. This may take a moment."}
        </Text>
        {(location.status === "denied" || location.status === "error") && <PrimaryButton label="Open phone settings" icon="settings-outline" onPress={() => { Linking.openSettings().catch(() => setMessage("Please open your phone settings manually.")); }} />}
        {location.coords && <PrimaryButton label="View my location in Maps" icon="map-outline" onPress={() => openLink(`https://www.google.com/maps/search/?api=1&query=${location.coords!.latitude}%2C${location.coords!.longitude}`)} />}
      </Card>
      <Card>
        <View style={styles.homeHeading}><IconBubble name="home" tone="mint" size={48} /><Text style={type.title}>My home</Text></View>
        <Text style={[type.bodyMuted, styles.description]}>{home ? "Your home location is saved. Open Maps for directions when you need them." : "Stand at home, then tap Save my home below."}</Text>
        {home && <PrimaryButton label="Directions to home" icon="navigate-outline" onPress={() => openLink(`https://www.google.com/maps/dir/?api=1&destination=${home.latitude}%2C${home.longitude}`)} style={styles.action} />}
        <SecondaryButton label={saving ? "Saving home..." : home ? "Change home to this place" : "Save my home"} icon="home-outline" onPress={confirmHome} disabled={!location.coords || saving} style={styles.action} />
        {!location.coords && location.status !== "denied" && location.status !== "error" && <Text accessibilityLiveRegion="polite" style={[type.bodyMuted, styles.description]}>Waiting for your phone's location before you can save home.</Text>}
      </Card>
      {!!message && <Text accessibilityLiveRegion="polite" style={type.body}>{message}</Text>}
      <Text style={type.bodyMuted}>Location is an estimate and may be less accurate indoors.</Text>
    </Screen>
  );
}
const styles = StyleSheet.create({
  statusCard: { gap: spacing.md, backgroundColor: colors.primarySoft, borderColor: colors.primarySoft },
  iconWrap: { width: 88, height: 88, borderRadius: 44, alignSelf: "center", alignItems: "center", justifyContent: "center", backgroundColor: colors.surface },
  center: { textAlign: "center" },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.xs },
  homeHeading: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  description: { marginTop: spacing.md },
  action: { marginTop: spacing.md },
});
