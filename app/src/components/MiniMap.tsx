import React, { useMemo } from "react";
import { View, Text, StyleSheet, Pressable, StyleProp, ViewStyle, Platform } from "react-native";
import MapView, { Marker, Circle } from "react-native-maps";
import { Ionicons } from "@expo/vector-icons";
import OpenFreeMap from "./OpenFreeMap";
import { colors, fonts, radii, spacing } from "../theme";
import { Coordinate, HOME_RADIUS_METERS, haversineMeters } from "../services/home";

/**
 * A small, static map preview showing the user's position and saved home.
 * Gestures are disabled on purpose: an embedded map that pans when the
 * user tries to scroll the page is confusing and adds interaction steps. Tapping it calls
 * onPress (e.g. open the full My place screen or the Maps app).
 */
export default function MiniMap({
  current,
  home,
  height = 180,
  onPress,
  accessibilityLabel = "Map of your location and home",
  style,
}: {
  current: Coordinate | null;
  home: Coordinate | null;
  height?: number;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const region = useMemo(() => regionFor(current, home), [
    current?.latitude, current?.longitude, home?.latitude, home?.longitude,
  ]);

  if (!region) {
    return (
      <View style={[styles.frame, styles.placeholder, { height }, style]}>
        <Ionicons name="map-outline" size={32} color={colors.textSecondary} />
        <Text style={styles.placeholderText}>Finding your location...</Text>
      </View>
    );
  }

  // Android: react-native-maps needs a Google Maps API key (without one the
  // app crashes when a map mounts), so Android uses the free, keyless
  // OpenFreeMap street map instead.
  const map = Platform.OS === "android" ? (
    <OpenFreeMap current={current} home={home} />
  ) : (
    <MapView
      style={StyleSheet.absoluteFill}
      region={region}
      scrollEnabled={false}
      zoomEnabled={false}
      rotateEnabled={false}
      pitchEnabled={false}
      toolbarEnabled={false}
      showsUserLocation={false}
      pointerEvents="none"
    >
      {home && (
        <>
          <Circle
            center={home}
            radius={HOME_RADIUS_METERS}
            strokeColor={colors.safe}
            fillColor="rgba(35, 107, 66, 0.15)"
            strokeWidth={2}
          />
          <Marker coordinate={home} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
            <View style={[styles.pin, { backgroundColor: colors.safe }]}>
              <Ionicons name="home" size={18} color={colors.textOnPrimary} />
            </View>
          </Marker>
        </>
      )}
      {current && (
        <Marker coordinate={current} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
          <View style={styles.youDotHalo}>
            <View style={styles.youDot} />
          </View>
        </Marker>
      )}
    </MapView>
  );

  const content = (
    <>
      {map}
      {current && home && (
        <View style={styles.legend} pointerEvents="none">
          <View style={styles.legendItem}>
            <View style={[styles.legendSwatch, { backgroundColor: colors.primary }]} />
            <Text style={styles.legendText}>You</Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendSwatch, { backgroundColor: colors.safe }]} />
            <Text style={styles.legendText}>Home</Text>
          </View>
        </View>
      )}
    </>
  );

  // Without onPress, render a plain View so taps fall through to a parent
  // Pressable (e.g. the Home screen's location card).
  if (!onPress) {
    return (
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={accessibilityLabel}
        pointerEvents="none"
        style={[styles.frame, { height }, style]}
      >
        {content}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      style={[styles.frame, { height }, style]}
    >
      {content}
    </Pressable>
  );
}

/** Frame both points (with padding), or centre on whichever one exists. */
function regionFor(current: Coordinate | null, home: Coordinate | null) {
  const points = [current, home].filter((p): p is Coordinate => !!p);
  if (points.length === 0) return null;
  const lats = points.map((p) => p.latitude);
  const lons = points.map((p) => p.longitude);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats);
  const minLon = Math.min(...lons), maxLon = Math.max(...lons);
  // ~0.005 deg is roughly a few city blocks: close enough to recognise the street.
  const MIN_DELTA = 0.005;
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLon + maxLon) / 2,
    latitudeDelta: Math.max((maxLat - minLat) * 1.6, MIN_DELTA),
    longitudeDelta: Math.max((maxLon - minLon) * 1.6, MIN_DELTA),
  };
}

const styles = StyleSheet.create({
  frame: {
    borderRadius: radii.md,
    overflow: "hidden",
    backgroundColor: colors.chipNeutral,
  },
  placeholder: { alignItems: "center", justifyContent: "center", gap: spacing.sm },
  placeholderText: { fontSize: 16, color: colors.textSecondary },
  schematic: { alignItems: "center", justifyContent: "center", backgroundColor: "#EEF4EC" },
  ring: {
    alignItems: "center", justifyContent: "center",
    borderWidth: 2, borderColor: colors.safe, backgroundColor: "rgba(35, 107, 66, 0.15)",
  },
  schematicLabel: {
    position: "absolute", right: spacing.sm, top: spacing.sm,
    fontSize: 14, fontFamily: fonts.medium, color: colors.textPrimary,
    backgroundColor: "rgba(255,255,255,0.92)", paddingHorizontal: spacing.sm, paddingVertical: 2,
    borderRadius: radii.pill, overflow: "hidden",
  },
  pin: {
    width: 34, height: 34, borderRadius: 17,
    alignItems: "center", justifyContent: "center",
    borderWidth: 3, borderColor: colors.surface,
  },
  youDotHalo: {
    width: 30, height: 30, borderRadius: 15,
    backgroundColor: "rgba(36, 88, 166, 0.25)",
    alignItems: "center", justifyContent: "center",
  },
  youDot: {
    width: 16, height: 16, borderRadius: 8,
    backgroundColor: colors.primary, borderWidth: 3, borderColor: colors.surface,
  },
  legend: {
    position: "absolute", left: spacing.sm, bottom: spacing.sm,
    flexDirection: "row", gap: spacing.md,
    backgroundColor: "rgba(255,255,255,0.92)",
    paddingHorizontal: spacing.md, paddingVertical: spacing.xs,
    borderRadius: radii.pill,
  },
  legendItem: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  legendSwatch: { width: 12, height: 12, borderRadius: 6 },
  legendText: { fontSize: 16, fontFamily: fonts.medium, color: colors.textPrimary },
});
