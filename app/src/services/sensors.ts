import { useEffect, useRef, useState } from "react";
import * as Location from "expo-location";
import { Accelerometer } from "expo-sensors";
import { AccelSample, windowFeatures } from "../ml/features";

export interface LocationState {
  status: "idle" | "requesting" | "granted" | "denied" | "error";
  coords: { latitude: number; longitude: number; accuracy: number | null } | null;
  error?: string;
}

/**
 * Requests foreground location permission and streams position updates.
 * With `enabled` false (fixed-time version, not yet enrolled, or withdrawn)
 * it never requests permission and streams nothing (Ch.III D.1: the control
 * version "does not request location or motion permissions").
 */
export function useLocation(timeIntervalMs = 5000, enabled = true): LocationState {
  const [state, setState] = useState<LocationState>({ status: "idle", coords: null });

  useEffect(() => {
    if (!enabled) {
      setState({ status: "idle", coords: null });
      return;
    }
    let subscription: Location.LocationSubscription | null = null;
    let cancelled = false;

    (async () => {
      setState((s) => ({ ...s, status: "requesting" }));
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (cancelled) return;
      if (status !== "granted") {
        setState({ status: "denied", coords: null, error: "Location permission denied" });
        return;
      }
      subscription = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: timeIntervalMs, distanceInterval: 5 },
        (loc) => {
          setState({
            status: "granted",
            coords: {
              latitude: loc.coords.latitude,
              longitude: loc.coords.longitude,
              accuracy: loc.coords.accuracy,
            },
          });
        }
      );
    })().catch((err) => {
      if (!cancelled) setState({ status: "error", coords: null, error: String(err) });
    });

    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [timeIntervalMs, enabled]);

  return state;
}

const WINDOW_MS = 2000;
const PUBLISH_MS = 500;
const MIN_WINDOW_SAMPLES = 20;

export interface AccelWindowState {
  latest: AccelSample | null;
  windowReady: boolean;
  features: number[] | null;
}

/**
 * Rolling 2-second buffer of accelerometer samples, matching the window
 * length used to train the activity model (ml/scripts/preprocess_activity_data.py).
 * The actual sample rate is whatever the OS/device delivers -- not a
 * guaranteed 50Hz like the training data -- see thesis limitations notes.
 */
export function useAccelerometerWindow(updateIntervalMs = 100, enabled = true): AccelWindowState {
  const bufferRef = useRef<{ sample: AccelSample; t: number }[]>([]);
  const [state, setState] = useState<AccelWindowState>({
    latest: null,
    windowReady: false,
    features: null,
  });

  useEffect(() => {
    if (!enabled) {
      bufferRef.current = [];
      setState({ latest: null, windowReady: false, features: null });
      return;
    }
    Accelerometer.setUpdateInterval(updateIntervalMs);
    let lastPublish = 0;
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      const now = Date.now();
      bufferRef.current.push({ sample: { x, y, z }, t: now });
      bufferRef.current = bufferRef.current.filter((entry) => now - entry.t <= WINDOW_MS);

      // Publish at most every PUBLISH_MS: at 50 Hz, a state update per sample would
      // re-render the whole app 50 times a second.
      if (now - lastPublish < PUBLISH_MS) return;
      lastPublish = now;
      // Classify only a (nearly) full 2 s window, as in training; a few samples just
      // after the app opens would otherwise read as "stationary".
      const span = bufferRef.current.length ? now - bufferRef.current[0].t : 0;
      const windowReady = bufferRef.current.length >= MIN_WINDOW_SAMPLES && span >= WINDOW_MS * 0.75;
      const features = windowReady
        ? windowFeatures(bufferRef.current.map((entry) => entry.sample))
        : null;

      setState({ latest: { x, y, z }, windowReady, features });
    });

    return () => sub.remove();
  }, [updateIntervalMs, enabled]);

  return state;
}

/** Motion-permission request (iOS Core Motion prompt); Android grants accelerometer access without a prompt. */
export async function requestMotionPermission(): Promise<boolean> {
  try {
    return (await Accelerometer.requestPermissionsAsync()).granted;
  } catch {
    return true;
  }
}

export async function getLocationPermissionGranted(): Promise<boolean> {
  return (await Location.getForegroundPermissionsAsync()).granted;
}

export async function requestLocationPermission(): Promise<boolean> {
  return (await Location.requestForegroundPermissionsAsync()).granted;
}
