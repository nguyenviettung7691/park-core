import type { EnvironmentId } from '../contracts';
import { vi } from '../messages';
import type { TimeOfDay, Weather } from '../world/weather/conditions';

export const MAP_NAMES: Readonly<Record<EnvironmentId, string>> = {
  garage: vi.mapGarage, roadside: vi.mapRoadside, alley: vi.mapAlley,
  'two-way': vi.mapTwoWay, park: vi.mapPark, carpark: vi.mapCarpark,
};
export const TIME_NAMES: Readonly<Record<TimeOfDay, string>> = {
  daybreak: vi.timeDaybreak, daytime: vi.timeDaytime, noon: vi.timeNoon,
  afternoon: vi.timeAfternoon, sunset: vi.timeSunset, night: vi.timeNight,
};
export const WEATHER_NAMES: Readonly<Record<Weather, string>> = {
  clear: vi.weatherClear, cloudy: vi.weatherCloudy, fog: vi.weatherFog,
  'light-rain': vi.weatherLightRain, 'heavy-rain': vi.weatherHeavyRain, storm: vi.weatherStorm,
};
