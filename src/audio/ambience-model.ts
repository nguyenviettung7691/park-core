/**
 * Pure maths for weather, time-of-day and map ambience: bed levels and one-shot schedules. No
 * Web Audio nodes here. Both functions write into a caller-supplied `out`; unknown or non-finite
 * input yields silence (all-zero levels, all-null plan), never a throw or a NaN.
 */
import type { EnvironmentId } from '../contracts';
import {
  isTimeOfDay, isWeather, rainStrength, type Conditions, type TimeOfDay, type Weather,
} from '../world/weather/conditions';
import { SHELTER_GATE_SCALE, SHELTER_OUTDOOR_SCALE } from './mix';

export interface AmbienceFrame {
  readonly environmentId: EnvironmentId;
  readonly conditions: Conditions;
  readonly covered: boolean;
  /**
   * How near the street the car is under cover, 0..1 (`nearOutside` in covered.ts). Absent counts
   * as 0 for shelter; the basement's own sounds play only where it is given.
   */
  readonly nearOutside?: number;
}

/** Each 0..1 and finite; the voices multiply these by their peak gains. */
export interface AmbienceLevels {
  rain: number;
  wind: number;
  air: number;
  market: number;
  room: number;
  traffic: number;
  fans: number;
}

export type GapRange = readonly [minS: number, maxS: number] | null;

export interface OneShotPlan {
  thunder: GapRange;
  thunderLevel: number;
  rooster: GapRange;
  birds: GapRange;
  barks: GapRange;
  horns: GapRange;
  motorbikes: GapRange;
  vendor: GapRange;
  echoBikes: GapRange;
  squeaks: GapRange;
  doors: GapRange;
  chimes: GapRange;
  drips: GapRange;
}

/** Room tone level in a garage or carpark when the car is not under cover. */
const ROOM_OPEN_LEVEL = 0.3;

const THUNDER_STORM: GapRange = [10, 30];
const THUNDER_HEAVY: GapRange = [45, 90];
const ROOSTER_GAP: GapRange = [40, 90];
const BIRD_GAP: GapRange = [6, 18];
/** Birds thin out in rain. */
const BIRD_GAP_RAIN: GapRange = [15, 40];
const BARK_GAP_DAY: GapRange = [20, 60];
const BARK_GAP_NIGHT: GapRange = [12, 30];
const HORN_GAP_DAY: GapRange = [25, 70];
const HORN_GAP_NIGHT: GapRange = [90, 180];
const MOTORBIKE_GAP: GapRange = [12, 35];
/** Fewer motorbikes at night and in heavy rain or storm. */
const MOTORBIKE_GAP_QUIET: GapRange = [40, 90];
const VENDOR_GAP: GapRange = [45, 110];
const ECHO_BIKE_GAP_DAY: GapRange = [20, 50];
const ECHO_BIKE_GAP_NIGHT: GapRange = [60, 120];
const SQUEAK_GAP_DAY: GapRange = [30, 80];
const SQUEAK_GAP_NIGHT: GapRange = [120, 240];
const DOOR_GAP_DAY: GapRange = [25, 70];
const DOOR_GAP_NIGHT: GapRange = [90, 180];
const CHIME_GAP_DAY: GapRange = [40, 90];
const CHIME_GAP_NIGHT: GapRange = [120, 240];
const DRIP_GAP: GapRange = [8, 25];
/** Share of the basement's own sounds lost by street level. */
const INDOOR_FADE = 0.7;
/** Shop-street chatter that carries on through heavy rain or storm. */
const STREET_MARKET_WET_LEVEL = 0.3;

function isEnvironment(value: unknown): value is EnvironmentId {
  switch (value) {
    case 'roadside': case 'garage': case 'alley': case 'two-way': case 'park': case 'carpark':
      return true;
    default:
      return false;
  }
}

/** How open the map is to wind: 1 outdoors, less in narrow or enclosed maps. */
function openness(environmentId: EnvironmentId): number {
  switch (environmentId) {
    case 'alley': return 0.5;
    case 'garage': case 'carpark': return 0.3;
    default: return 1;
  }
}

function windByWeather(weather: Weather): number {
  switch (weather) {
    case 'clear': return 0.1;
    case 'cloudy': return 0.2;
    case 'fog': return 0.05;
    case 'light-rain': return 0.25;
    case 'heavy-rain': return 0.45;
    case 'storm': return 1;
  }
}

/** Heavy rain or storm, the same weathers that bring thunder. */
function downpour(weather: Weather): boolean {
  return weather === 'heavy-rain' || weather === 'storm';
}

function trafficByTime(timeOfDay: TimeOfDay): number {
  switch (timeOfDay) {
    case 'daytime': case 'noon': case 'afternoon': return 1;
    case 'daybreak': case 'sunset': return 0.7;
    case 'night': return 0.35;
  }
}

/** Murmur of people: the two-way market, and the roadside shops, which rain thins out. */
function marketLevel(environmentId: EnvironmentId, { weather, timeOfDay }: Conditions): number {
  if (timeOfDay === 'night') return 0;
  if (environmentId === 'two-way') return 1;
  if (environmentId === 'roadside') return downpour(weather) ? STREET_MARKET_WET_LEVEL : 1;
  return 0;
}

function airByTime(timeOfDay: TimeOfDay): number {
  switch (timeOfDay) {
    case 'daytime': case 'noon': case 'afternoon': return 1;
    case 'daybreak': case 'sunset': return 0.6;
    case 'night': return 0.3;
  }
}

/** True when the frame is something we know how to play; anything else is silence. */
function valid(frame: AmbienceFrame): boolean {
  const conditions = frame?.conditions;
  return isEnvironment(frame?.environmentId) && typeof frame.covered === 'boolean' &&
    isWeather(conditions?.weather) && isTimeOfDay(conditions?.timeOfDay) &&
    (frame.nearOutside === undefined || Number.isFinite(frame.nearOutside));
}

function nearStreet({ nearOutside }: AmbienceFrame): number {
  return nearOutside !== undefined && Number.isFinite(nearOutside)
    ? Math.min(1, Math.max(0, nearOutside)) : 0;
}

/** How much of the outdoors is heard: all of it in the open, more under cover near the street. */
export function shelterScale(frame: AmbienceFrame): number {
  if (frame.covered !== true) return 1;
  return SHELTER_OUTDOOR_SCALE + (SHELTER_GATE_SCALE - SHELTER_OUTDOOR_SCALE) * nearStreet(frame);
}

/** How much of the basement's own sounds is heard: all of it below, less near the street. */
export function indoorScale(frame: AmbienceFrame): number {
  return 1 - INDOOR_FADE * nearStreet(frame);
}

/** The basement's own sounds play only in a frame that says how high the car is. */
function basementHeard(frame: AmbienceFrame): boolean {
  return frame.environmentId === 'garage' && frame.nearOutside !== undefined;
}

export function ambienceLevels(frame: AmbienceFrame, out: AmbienceLevels): AmbienceLevels {
  out.rain = 0; out.wind = 0; out.air = 0; out.market = 0; out.room = 0; out.traffic = 0;
  out.fans = 0;
  if (!valid(frame)) return out;
  const { weather, timeOfDay } = frame.conditions;
  const env = frame.environmentId;
  const shelter = shelterScale(frame);
  const inBasement = basementHeard(frame);
  out.rain = rainStrength(weather) * shelter;
  out.wind = windByWeather(weather) * openness(env) * shelter;
  out.air = airByTime(timeOfDay) * shelter;
  out.market = marketLevel(env, frame.conditions) * shelter;
  out.traffic = env === 'roadside' || inBasement ? trafficByTime(timeOfDay) * shelter : 0;
  // The enclosed hum is full under cover and faint where the driver is out in the open.
  out.room = env === 'garage' || env === 'carpark' ? (frame.covered ? 1 : ROOM_OPEN_LEVEL) : 0;
  out.fans = inBasement ? indoorScale(frame) : 0;
  return out;
}

export function oneShotPlan(frame: AmbienceFrame, out: OneShotPlan): OneShotPlan {
  out.thunder = null; out.thunderLevel = 0; out.rooster = null; out.birds = null; out.barks = null;
  out.horns = null; out.motorbikes = null; out.vendor = null;
  out.echoBikes = null; out.squeaks = null; out.doors = null; out.chimes = null; out.drips = null;
  if (!valid(frame)) return out;
  const { weather, timeOfDay } = frame.conditions;
  const env = frame.environmentId;
  if (weather === 'storm') {
    out.thunder = THUNDER_STORM;
    out.thunderLevel = 1;
  } else if (weather === 'heavy-rain') {
    out.thunder = THUNDER_HEAVY;
    out.thunderLevel = 0.6;
  }
  if (timeOfDay === 'daybreak') out.rooster = ROOSTER_GAP;
  if ((env === 'park' || env === 'roadside') && timeOfDay !== 'night' && weather !== 'storm') {
    out.birds = weather === 'light-rain' || weather === 'heavy-rain' ? BIRD_GAP_RAIN : BIRD_GAP;
  }
  if (env === 'alley' && weather !== 'storm') {
    out.barks = timeOfDay === 'night' ? BARK_GAP_NIGHT : BARK_GAP_DAY;
  }
  if (env === 'roadside') {
    const night = timeOfDay === 'night';
    out.horns = night ? HORN_GAP_NIGHT : HORN_GAP_DAY;
    out.motorbikes = night || downpour(weather) ? MOTORBIKE_GAP_QUIET : MOTORBIKE_GAP;
    if (!night && rainStrength(weather) === 0) out.vendor = VENDOR_GAP;
  }
  if (basementHeard(frame)) {
    const night = timeOfDay === 'night';
    out.echoBikes = night ? ECHO_BIKE_GAP_NIGHT : ECHO_BIKE_GAP_DAY;
    out.squeaks = night ? SQUEAK_GAP_NIGHT : SQUEAK_GAP_DAY;
    out.doors = night ? DOOR_GAP_NIGHT : DOOR_GAP_DAY;
    out.chimes = night ? CHIME_GAP_NIGHT : CHIME_GAP_DAY;
    out.drips = DRIP_GAP;
  }
  return out;
}

/** Seconds until the next one-shot; Infinity when the kind is not scheduled. */
export function nextGapS(range: GapRange, random: () => number): number {
  if (range === null) return Infinity;
  const r = random();
  const t = Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 0;
  return range[0] + (range[1] - range[0]) * t;
}

/** Barks per outburst, 2 to 4. */
export function barkCount(random: () => number): number {
  const r = random();
  const t = Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 0;
  return 2 + Math.min(2, Math.floor(t * 3));
}
