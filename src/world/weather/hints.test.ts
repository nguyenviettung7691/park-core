import { expect, it } from 'vitest';
import { weatherHint } from './hints';

const off = { headlights: false, wipers: false };

it('hints at headlights outdoors at night with lights off', () => {
  expect(weatherHint({ timeOfDay: 'night', weather: 'clear' }, false, off)).toBe('headlightsHint');
});
it('hints at headlights in fog by day', () => {
  expect(weatherHint({ timeOfDay: 'noon', weather: 'fog' }, false, off)).toBe('headlightsHint');
});
it('gives no hint when covered', () => {
  expect(weatherHint({ timeOfDay: 'night', weather: 'storm' }, true, off)).toBeNull();
});
it('hints at wipers in light rain once the lights are on', () => {
  expect(weatherHint({ timeOfDay: 'night', weather: 'light-rain' }, false,
    { headlights: true, wipers: false })).toBe('wipersHint');
});
it('gives no hint at noon in clear weather', () => {
  expect(weatherHint({ timeOfDay: 'noon', weather: 'clear' }, false, off)).toBeNull();
});
it('gives no hint once lights and wipers are on', () => {
  expect(weatherHint({ timeOfDay: 'night', weather: 'storm' }, false,
    { headlights: true, wipers: true })).toBeNull();
});
