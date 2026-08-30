import { useEffect, useRef, useState } from "react";
import * as Location from "expo-location";
import { Accelerometer } from "expo-sensors";
import { AccelSample, windowFeatures } from "../ml/features";

export interface LocationState {
  status: "idle" | "requesting" | "granted" | "denied" | "error";
  coords: { latitude: number; longitude: number; accuracy: number | null } | null;
  error?: string;
}

/** Requests foreground location permission and streams position updates. */
export function useLocation(timeIntervalMs = 5000): LocationState {
  const [state, setState] = useState<LocationState>({ status: "idle", coords: null });

  useEffect(() => {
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
  }, [timeIntervalMs]);

  return state;
}

const WINDOW_MS = 2000;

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
export function useAccelerometerWindow(updateIntervalMs = 100): AccelWindowState {
  const bufferRef = useRef<{ sample: AccelSample; t: number }[]>([]);
  const [state, setState] = useState<AccelWindowState>({
    latest: null,
    windowReady: false,
    features: null,
  });

  useEffect(() => {
    Accelerometer.setUpdateInterval(updateIntervalMs);
    const sub = Accelerometer.addListener(({ x, y, z }) => {
      const now = Date.now();
      bufferRef.current.push({ sample: { x, y, z }, t: now });
      bufferRef.current = bufferRef.current.filter((entry) => now - entry.t <= WINDOW_MS);

      const windowReady = bufferRef.current.length >= 2;
      const features = windowReady
        ? windowFeatures(bufferRef.current.map((entry) => entry.sample))
        : null;

      setState({ latest: { x, y, z }, windowReady, features });
    });

    return () => sub.remove();
  }, [updateIntervalMs]);

  return state;
}
