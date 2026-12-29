import { describe, expect, it } from 'vitest';
import {
  fogFarM,
  TIMES_OF_DAY,
  WEATHERS,
  type Conditions,
  type TimeOfDay,
  type Weather,
} from '../world/weather/conditions';
import { INDOOR_LIGHTING, lightingFor, luminance } from './lighting-presets';

const sun = (timeOfDay: TimeOfDay) => lightingFor({ timeOfDay, weather: 'clear' }, false).sunIntensity;

describe('lightingFor', () => {
  it('orders sun intensity noon > afternoon > sunset > night', () => {
    expect(sun('noon')).toBeGreaterThan(sun('afternoon'));
    expect(sun('afternoon')).toBeGreaterThan(sun('sunset'));
    expect(sun('sunset')).toBeGreaterThan(sun('night'));
  });

  it('keeps night sun (moon) dim', () => {
    expect(sun('night')).toBeLessThan(0.2);
  });

  it('makes storm darker overall than clear at the same time', () => {
    for (const timeOfDay of TIMES_OF_DAY) {
      const clear = lightingFor({ timeOfDay, weather: 'clear' }, false);
      const storm = lightingFor({ timeOfDay, weather: 'storm' }, false);
      expect(storm.hemiIntensity + storm.sunIntensity).toBeLessThan(
        clear.hemiIntensity + clear.sunIntensity,
      );
    }
  });

  it('moves part of the sun into the hemisphere when cloudy', () => {
    const clear = lightingFor({ timeOfDay: 'noon', weather: 'clear' }, false);
    const cloudy = lightingFor({ timeOfDay: 'noon', weather: 'cloudy' }, false);
    expect(cloudy.sunIntensity).toBeLessThan(clear.sunIntensity);
    expect(cloudy.hemiIntensity).toBeGreaterThan(clear.hemiIntensity);
  });

  it('uses fogFarM outdoors and null when covered', () => {
    for (const timeOfDay of TIMES_OF_DAY) {
      for (const weather of WEATHERS) {
        expect(lightingFor({ timeOfDay, weather }, false).fogFarM).toBe(fogFarM(weather));
        expect(lightingFor({ timeOfDay, weather }, true).fogFarM).toBeNull();
      }
    }
  });

  it('fog colour matches background', () => {
    for (const timeOfDay of TIMES_OF_DAY) {
      for (const weather of WEATHERS) {
        const s = lightingFor({ timeOfDay, weather }, false);
        expect(s.fogColor).toBe(s.background);
      }
    }
  });

  it('returns INDOOR_LIGHTING when covered for all 36 combinations', () => {
    let count = 0;
    for (const timeOfDay of TIMES_OF_DAY) {
      for (const weather of WEATHERS) {
        const c: Conditions = { timeOfDay, weather };
        expect(lightingFor(c, true)).toEqual(INDOOR_LIGHTING);
        count++;
      }
    }
    expect(count).toBe(36);
    expect(INDOOR_LIGHTING.fogFarM).toBeNull();
    expect(INDOOR_LIGHTING.sunIntensity).toBe(0);
  });

  it('points the sun steeply down at noon and low at sunset', () => {
    const noon = lightingFor({ timeOfDay: 'noon', weather: 'clear' }, false);
    const sunset = lightingFor({ timeOfDay: 'sunset', weather: 'clear' }, false);
    expect(noon.sunDirection[1]).toBeLessThan(-0.8);
    expect(sunset.sunDirection[1]).toBeGreaterThan(-0.3);
  });

  it('gives unit sun directions', () => {
    for (const timeOfDay of TIMES_OF_DAY) {
      const [x, y, z] = lightingFor({ timeOfDay, weather: 'clear' }, false).sunDirection;
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 5);
    }
  });

  it('lifts dashboard emissive at night and dusk/dawn only', () => {
    const e = (timeOfDay: TimeOfDay) =>
      lightingFor({ timeOfDay, weather: 'clear' }, false).dashboardEmissive;
    expect(e('night')).toBe(0.05);
    expect(e('sunset')).toBe(0.02);
    expect(e('daybreak')).toBe(0.02);
    expect(e('noon')).toBe(0);
  });

  it('keeps noon/clear close to flat full colour on a horizontal face', () => {
    const s = lightingFor({ timeOfDay: 'noon', weather: 'clear' }, false);
    const horizontal = s.hemiIntensity + s.sunIntensity * -s.sunDirection[1];
    expect(horizontal).toBeGreaterThan(0.9);
    expect(horizontal).toBeLessThan(1.15);
  });

  it('makes the shadow under a car fainter at night, in fog and in rain, and never takes it away', () => {
    const shadow = (timeOfDay: TimeOfDay, weather: Weather) => lightingFor({ timeOfDay, weather }, false).carShadow;
    for (const weather of WEATHERS) {
      for (const timeOfDay of TIMES_OF_DAY) if (timeOfDay !== 'night') {
        expect(shadow('night', weather)).toBeLessThan(shadow(timeOfDay, weather));
      }
    }
    for (const timeOfDay of TIMES_OF_DAY) {
      for (const weather of ['fog', 'light-rain', 'heavy-rain', 'storm'] as const) {
        expect(shadow(timeOfDay, weather)).toBeLessThan(shadow(timeOfDay, 'clear'));
      }
      expect(shadow(timeOfDay, 'heavy-rain')).toBeLessThan(shadow(timeOfDay, 'light-rain'));
      expect(shadow(timeOfDay, 'storm')).toBeLessThan(shadow(timeOfDay, 'heavy-rain'));
      expect(shadow(timeOfDay, 'storm')).toBeGreaterThan(0.1);
    }
    // Under a deck the lamps shine, whatever the weather is outside.
    expect(INDOOR_LIGHTING.carShadow).toBe(shadow('noon', 'clear'));
  });

  it('lets the light under a lamp show most at night, less at dusk and least where it is bright', () => {
    const light = (timeOfDay: TimeOfDay, weather: Weather = 'clear') => lightingFor({ timeOfDay, weather }, false).lampLight;
    expect(light('night')).toBe(1);
    for (const dusk of ['sunset', 'daybreak'] as const) {
      expect(light(dusk)).toBeLessThan(light('night'));
      expect(light(dusk)).toBeGreaterThan(light('noon', 'fog'));
    }
    expect(light('noon', 'fog')).toBeGreaterThan(0.1);
    // Tubes under a deck shine at noon as at night.
    expect(INDOOR_LIGHTING.lampLight).toBe(light('noon'));
  });

  it('never brightens the sky or background in bad weather', () => {
    for (const timeOfDay of TIMES_OF_DAY) {
      const clear = lightingFor({ timeOfDay, weather: 'clear' }, false);
      for (const weather of WEATHERS) {
        const s = lightingFor({ timeOfDay, weather }, false);
        expect(luminance(s.background)).toBeLessThanOrEqual(luminance(clear.background) * 1.1);
        expect(luminance(s.skyColor)).toBeLessThanOrEqual(luminance(clear.skyColor) * 1.1);
      }
    }
  });

  it('keeps night backgrounds dark in every weather', () => {
    for (const weather of WEATHERS) {
      const s = lightingFor({ timeOfDay: 'night', weather }, false);
      expect(luminance(s.background)).toBeLessThan(0.15);
    }
  });

  it('freezes INDOOR_LIGHTING', () => {
    expect(Object.isFrozen(INDOOR_LIGHTING)).toBe(true);
    expect(Object.isFrozen(INDOOR_LIGHTING.sunDirection)).toBe(true);
  });
});
