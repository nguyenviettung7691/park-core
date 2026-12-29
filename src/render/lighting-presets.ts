import type { Vec3Data } from '../contracts';
import {
  fogFarM,
  type Conditions,
  type TimeOfDay,
  type Weather,
} from '../world/weather/conditions';

export interface LightingState {
  /** Unit vector pointing from the sun (or moon) to the ground. */
  readonly sunDirection: Vec3Data;
  readonly sunColor: number;
  readonly sunIntensity: number;
  readonly skyColor: number;
  readonly groundColor: number;
  readonly hemiIntensity: number;
  readonly background: number;
  readonly fogColor: number;
  readonly fogFarM: number | null;
  /** Fraction for LitMaterials.setEmissiveFloor. */
  readonly dashboardEmissive: number;
  /** How dark the ground is under a car (car-shadows.ts): 0 for not at all, 1 for black. */
  readonly carShadow: number;
  /** How much the light under a map's lamp shows (lamp-light.ts): 1 at night, less the brighter it is. */
  readonly lampLight: number;
}

interface TimePreset {
  /** Sun elevation above the horizon in degrees (night: moon). */
  readonly elevationDeg: number;
  /** Compass heading of the sun in degrees; 0 = from +z, 90 = from +x. */
  readonly azimuthDeg: number;
  readonly sunColor: number;
  readonly sunIntensity: number;
  readonly skyColor: number;
  readonly groundColor: number;
  readonly hemiIntensity: number;
  readonly background: number;
  readonly dashboardEmissive: number;
  readonly carShadow: number;
  readonly lampLight: number;
}

// Tuned by eye on all six maps. Units are "flat colour" (weather-scene scales by pi): on a
// horizontal face noon gives hemiIntensity + sunIntensity * sin(elevation) ~= 1. The light
// ground colours keep vertical faces, the cockpit and the pedestrian readable in daylight.
const TIME_PRESETS: Record<TimeOfDay, TimePreset> = {
  daybreak: {
    elevationDeg: 12, azimuthDeg: 100, sunColor: 0xffb98a, sunIntensity: 0.45,
    skyColor: 0xb8c4e0, groundColor: 0x8a8490, hemiIntensity: 0.45,
    background: 0xf2c9a8, dashboardEmissive: 0.02, carShadow: 0.5, lampLight: 0.6,
  },
  daytime: {
    elevationDeg: 45, azimuthDeg: 120, sunColor: 0xfff4e0, sunIntensity: 0.5,
    skyColor: 0xcfe6ff, groundColor: 0xb8b4ac, hemiIntensity: 0.6,
    background: 0xbfe0f5, dashboardEmissive: 0, carShadow: 0.6, lampLight: 0.35,
  },
  noon: {
    elevationDeg: 72, azimuthDeg: 150, sunColor: 0xfffaf0, sunIntensity: 0.5,
    skyColor: 0xdbeeff, groundColor: 0xc8c4bc, hemiIntensity: 0.55,
    background: 0xbfe0f5, dashboardEmissive: 0, carShadow: 0.6, lampLight: 0.35,
  },
  afternoon: {
    elevationDeg: 38, azimuthDeg: 220, sunColor: 0xffe6bf, sunIntensity: 0.45,
    skyColor: 0xc8dcf0, groundColor: 0xb0aaa0, hemiIntensity: 0.55,
    background: 0xb4d4ea, dashboardEmissive: 0, carShadow: 0.6, lampLight: 0.35,
  },
  sunset: {
    elevationDeg: 8, azimuthDeg: 255, sunColor: 0xff8a4a, sunIntensity: 0.4,
    skyColor: 0xc89aa8, groundColor: 0x6a5e66, hemiIntensity: 0.4,
    background: 0xe8946a, dashboardEmissive: 0.02, carShadow: 0.5, lampLight: 0.6,
  },
  night: {
    elevationDeg: 35, azimuthDeg: 200, sunColor: 0x8aa4d8, sunIntensity: 0.12,
    skyColor: 0x1c2848, groundColor: 0x0c0e18, hemiIntensity: 0.14,
    background: 0x0a1020, dashboardEmissive: 0.05, carShadow: 0.35, lampLight: 1,
  },
};

interface WeatherModifier {
  /** Share of the sun's intensity moved into the hemisphere light. */
  readonly sunToHemi: number;
  /** Overall scale on sun and hemisphere intensity after the move. */
  readonly brightness: number;
  /** 0..1 blend of sky/background towards grey. */
  readonly grey: number;
  /** 0..1 blend of sky/background towards black. */
  readonly darken: number;
  /** What is left of a car's shadow: the less light comes from the sun, the softer it is. */
  readonly carShadow: number;
}

const WEATHER_MODIFIERS: Record<Weather, WeatherModifier> = {
  clear: { sunToHemi: 0, brightness: 1, grey: 0, darken: 0, carShadow: 1 },
  cloudy: { sunToHemi: 0.6, brightness: 0.95, grey: 0.5, darken: 0.1, carShadow: 0.9 },
  fog: { sunToHemi: 0.7, brightness: 0.9, grey: 0.7, darken: 0.05, carShadow: 0.6 },
  'light-rain': { sunToHemi: 0.7, brightness: 0.8, grey: 0.6, darken: 0.2, carShadow: 0.75 },
  'heavy-rain': { sunToHemi: 0.8, brightness: 0.65, grey: 0.7, darken: 0.35, carShadow: 0.65 },
  storm: { sunToHemi: 0.9, brightness: 0.5, grey: 0.75, darken: 0.5, carShadow: 0.55 },
};

const GREY = 0x9aa0a6;

function mix(a: number, b: number, t: number): number {
  const channel = (shift: number) => {
    const ca = (a >> shift) & 0xff;
    const cb = (b >> shift) & 0xff;
    return Math.round(ca + (cb - ca) * t);
  };
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

/** Perceived brightness 0..1 of a 0xRRGGBB colour. */
export function luminance(color: number): number {
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/**
 * Greys and darkens a sky colour for bad weather. The grey target is scaled by
 * the colour's own luminance so a dark sky (night, dusk) stays dark: bad
 * weather never brightens the sky.
 */
function weatherSky(color: number, m: WeatherModifier): number {
  const lum = luminance(color);
  const grey = mix(0x000000, GREY, Math.min(1, lum));
  return mix(mix(color, grey, m.grey), 0x000000, m.darken);
}

function sunDirectionFor(elevationDeg: number, azimuthDeg: number): Vec3Data {
  const el = (elevationDeg * Math.PI) / 180;
  const az = (azimuthDeg * Math.PI) / 180;
  // Vector towards the sun, then negated: from the sun to the ground.
  return [-Math.cos(el) * Math.sin(az), -Math.sin(el), -Math.cos(el) * Math.cos(az)];
}

/** Lighting inside garages and car park decks: no sun, no fog, flat ambient. */
export const INDOOR_LIGHTING: LightingState = Object.freeze({
  sunDirection: Object.freeze([0, -1, 0] as const),
  sunColor: 0xffffff,
  sunIntensity: 0,
  skyColor: 0xf2f0ea,
  groundColor: 0xc8c4bc,
  hemiIntensity: 1,
  background: 0x2a2c30,
  fogColor: 0x2a2c30,
  fogFarM: null,
  dashboardEmissive: 0,
  carShadow: 0.6,
  lampLight: 0.35,
});

export function lightingFor(conditions: Conditions, covered: boolean): LightingState {
  if (covered) return INDOOR_LIGHTING;
  const t = TIME_PRESETS[conditions.timeOfDay];
  const m = WEATHER_MODIFIERS[conditions.weather];
  const moved = t.sunIntensity * m.sunToHemi;
  const background = weatherSky(t.background, m);
  return {
    sunDirection: sunDirectionFor(t.elevationDeg, t.azimuthDeg),
    sunColor: t.sunColor,
    sunIntensity: (t.sunIntensity - moved) * m.brightness,
    skyColor: weatherSky(t.skyColor, m),
    groundColor: t.groundColor,
    hemiIntensity: (t.hemiIntensity + moved) * m.brightness,
    background,
    fogColor: background,
    fogFarM: fogFarM(conditions.weather),
    dashboardEmissive: t.dashboardEmissive,
    carShadow: t.carShadow * m.carShadow,
    lampLight: t.lampLight,
  };
}
