import { classifyActivity } from "../ml/models";
import { isAtHome, Coordinate } from "../services/home";
import { ReminderContext } from "./types";

/**
 * Context Detection Module (Ch.III Section G.2). Assembles the real-time
 * feature vector from the latest available GPS fix, accelerometer window,
 * and system clock. This module doesn't read sensors itself -- it takes
 * the latest values already streamed by the sensors.ts hooks (which own
 * the platform-specific GPS/accelerometer access) and derives the
 * contextual fields the rule engine and classifier both need.
 */

export interface SensorSnapshot {
  coords: Coordinate | null;
  accelFeatures: number[] | null;
}

export interface DetectedContext {
  context: ReminderContext;
  activityProbability: number | null;
}

export function detectContext(
  snapshot: SensorSnapshot,
  home: Coordinate | null,
  recentAdherenceRate: number,
  now = new Date()
): DetectedContext {
  const locationHome = snapshot.coords ? isAtHome(snapshot.coords, home) : false;
  const classified = snapshot.accelFeatures ? classifyActivity(snapshot.accelFeatures) : null;

  return {
    context: {
      locationHome,
      activity: classified?.activity ?? "stationary",
      hour: now.getHours() + now.getMinutes() / 60,
      dayOfWeek: now.getDay(),
      recentAdherenceRate,
    },
    activityProbability: classified?.probability ?? null,
  };
}
