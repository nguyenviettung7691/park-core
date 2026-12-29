export type TimeOfDay = 'daybreak' | 'daytime' | 'noon' | 'afternoon' | 'sunset' | 'night';
export type Weather = 'clear' | 'cloudy' | 'fog' | 'light-rain' | 'heavy-rain' | 'storm';

export interface Conditions {
  readonly timeOfDay: TimeOfDay;
  readonly weather: Weather;
}

export const TIMES_OF_DAY: readonly TimeOfDay[] = [
  'daybreak', 'daytime', 'noon', 'afternoon', 'sunset', 'night',
];
export const WEATHERS: readonly Weather[] = [
  'clear', 'cloudy', 'fog', 'light-rain', 'heavy-rain', 'storm',
];

export function isTimeOfDay(value: unknown): value is TimeOfDay {
  return typeof value === 'string' && (TIMES_OF_DAY as readonly string[]).includes(value);
}

export function isWeather(value: unknown): value is Weather {
  return typeof value === 'string' && (WEATHERS as readonly string[]).includes(value);
}

/** Tyre grip scale; covered areas (garages, car park decks) stay dry. */
export function gripMultiplier(weather: Weather, covered: boolean): number {
  if (covered) return 1;
  switch (weather) {
    case 'light-rain': return 0.75;
    case 'heavy-rain': return 0.6;
    case 'storm': return 0.55;
    default: return 1;
  }
}

/** Distance in metres at which fog fully hides the scene, or null for no fog. */
export function fogFarM(weather: Weather): number | null {
  switch (weather) {
    case 'fog': return 25;
    case 'storm': return 40;
    case 'heavy-rain': return 60;
    case 'light-rain': return 120;
    default: return null;
  }
}

export function rainStrength(weather: Weather): number {
  switch (weather) {
    case 'light-rain': return 0.35;
    case 'heavy-rain': return 0.7;
    case 'storm': return 1;
    default: return 0;
  }
}

/** NPC cars run headlamps in low light, in murky weather, and always under cover. */
export function npcHeadlightsOn(conditions: Conditions, covered: boolean): boolean {
  if (covered) return true;
  switch (conditions.timeOfDay) {
    case 'night': case 'sunset': case 'daybreak': return true;
    default: break;
  }
  switch (conditions.weather) {
    case 'fog': case 'light-rain': case 'heavy-rain': case 'storm': return true;
    default: return false;
  }
}

/**
 * Lamps in the open are on in low light and in weather that is as dark. Unlike drivers, nobody switches them on
 * for light rain. Lamps under a roof are always on.
 */
export function outdoorLampsOn(conditions: Conditions): boolean {
  switch (conditions.timeOfDay) {
    case 'night': case 'sunset': case 'daybreak': return true;
    default: break;
  }
  switch (conditions.weather) {
    case 'fog': case 'heavy-rain': case 'storm': return true;
    default: return false;
  }
}
