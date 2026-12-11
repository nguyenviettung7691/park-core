import type { MessageKey, VehicleTelemetry } from '../../contracts';
import { rainStrength, type Conditions } from './conditions';

/** The one hint worth showing now: lights in the dark or fog, wipers in rain; nothing when covered. */
export function weatherHint(
  conditions: Conditions,
  covered: boolean,
  t: Pick<VehicleTelemetry, 'headlights' | 'wipers'>,
): MessageKey | null {
  if (covered) return null;
  const dark = conditions.timeOfDay === 'night' || conditions.weather === 'fog';
  if (dark && !t.headlights) return 'headlightsHint';
  if (rainStrength(conditions.weather) > 0 && !t.wipers) return 'wipersHint';
  return null;
}
