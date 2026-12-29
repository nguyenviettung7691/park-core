import { describe, expect, it } from 'vitest';
import {
  fogFarM, gripMultiplier, isTimeOfDay, isWeather, npcHeadlightsOn, outdoorLampsOn, rainStrength,
  TIMES_OF_DAY, WEATHERS,
} from './conditions';

describe('conditions', () => {
  it('lists six times of day and six weathers in menu order', () => {
    expect(TIMES_OF_DAY.length).toBe(6);
    expect(TIMES_OF_DAY[0]).toBe('daybreak');
    expect(WEATHERS.length).toBe(6);
    expect(WEATHERS[0]).toBe('clear');
  });

  it('guards values', () => {
    expect(isWeather('snow')).toBe(false);
    expect(isWeather('storm')).toBe(true);
    expect(isTimeOfDay('night')).toBe(true);
    expect(isTimeOfDay(3)).toBe(false);
  });

  it('reduces grip only when uncovered', () => {
    expect(gripMultiplier('light-rain', false)).toBe(0.75);
    expect(gripMultiplier('heavy-rain', false)).toBe(0.6);
    expect(gripMultiplier('storm', false)).toBe(0.55);
    expect(gripMultiplier('storm', true)).toBe(1);
    expect(gripMultiplier('fog', false)).toBe(1);
  });

  it('gives fog distances', () => {
    expect(fogFarM('fog')).toBe(25);
    expect(fogFarM('storm')).toBe(40);
    expect(fogFarM('heavy-rain')).toBe(60);
    expect(fogFarM('light-rain')).toBe(120);
    expect(fogFarM('clear')).toBeNull();
  });

  it('gives rain strength', () => {
    expect(rainStrength('clear')).toBe(0);
    expect(rainStrength('cloudy')).toBe(0);
    expect(rainStrength('fog')).toBe(0);
    expect(rainStrength('light-rain')).toBe(0.35);
    expect(rainStrength('heavy-rain')).toBe(0.7);
    expect(rainStrength('storm')).toBe(1);
  });

  it('turns NPC headlights on at night, dawn and dusk, in murk, and under cover', () => {
    expect(npcHeadlightsOn({ timeOfDay: 'noon', weather: 'clear' }, false)).toBe(false);
    expect(npcHeadlightsOn({ timeOfDay: 'night', weather: 'clear' }, false)).toBe(true);
    expect(npcHeadlightsOn({ timeOfDay: 'sunset', weather: 'clear' }, false)).toBe(true);
    expect(npcHeadlightsOn({ timeOfDay: 'daybreak', weather: 'clear' }, false)).toBe(true);
    expect(npcHeadlightsOn({ timeOfDay: 'noon', weather: 'fog' }, false)).toBe(true);
    expect(npcHeadlightsOn({ timeOfDay: 'noon', weather: 'light-rain' }, false)).toBe(true);
    expect(npcHeadlightsOn({ timeOfDay: 'noon', weather: 'clear' }, true)).toBe(true);
    expect(npcHeadlightsOn({ timeOfDay: 'afternoon', weather: 'cloudy' }, false)).toBe(false);
  });

  it('switches lamps in the open on in low light, fog, heavy rain and storm, and not for light rain', () => {
    for (const timeOfDay of TIMES_OF_DAY) for (const weather of WEATHERS) {
      const dark = ['night', 'sunset', 'daybreak'].includes(timeOfDay) || ['fog', 'heavy-rain', 'storm'].includes(weather);
      expect(outdoorLampsOn({ timeOfDay, weather }), `${timeOfDay}, ${weather}`).toBe(dark);
    }
  });
});
