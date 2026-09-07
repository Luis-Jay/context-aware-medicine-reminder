import AsyncStorage from "@react-native-async-storage/async-storage";

const HOME_KEY = "medreminder.homeCoordinate";
export const HOME_RADIUS_METERS = 100;

export interface Coordinate {
  latitude: number;
  longitude: number;
}

export async function getHomeCoordinate(): Promise<Coordinate | null> {
  const raw = await AsyncStorage.getItem(HOME_KEY);
  return raw ? (JSON.parse(raw) as Coordinate) : null;
}

export async function setHomeCoordinate(coord: Coordinate): Promise<void> {
  await AsyncStorage.setItem(HOME_KEY, JSON.stringify(coord));
}

export function haversineMeters(a: Coordinate, b: Coordinate): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function isAtHome(
  current: Coordinate,
  home: Coordinate | null,
  radiusMeters = HOME_RADIUS_METERS
): boolean {
  if (!home) return false;
  return haversineMeters(current, home) <= radiusMeters;
}
