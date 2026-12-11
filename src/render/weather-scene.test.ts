import {
  DirectionalLight, Fog, Group, HemisphereLight, PerspectiveCamera, Scene, SpotLight, type Object3D,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { EnvironmentId, VehicleTelemetry } from '../contracts';
import type { Conditions } from '../world/weather/conditions';
import { profiles } from '../vehicle/profiles';
import { lightingFor } from './lighting-presets';
import { createWeatherScene, rainCountFor } from './weather-scene';

function telemetry(headlights = false): VehicleTelemetry {
  const pose = { positionM: [0, 0.52, 0] as const, rotation: [0, 0, 0, 1] as const };
  return {
    simulationTimeS: 0, vehicleId: 'sedan', pose, headingRad: 0, signedSpeedMps: 0,
    totalSpeedMps: 0, angularSpeedRadps: 0, steeringWheelRad: 0, frontWheelAnglesRad: [0, 0],
    gear: 'D', parkingBrake: false, headlights, wipers: false, indicator: 'off', brake: 0,
  };
}

function setup(environmentId: EnvironmentId, conditions: Conditions, random?: () => number) {
  const scene = new Scene();
  const vehicle = new Group();
  vehicle.position.set(0, 0.52, 0);
  scene.add(vehicle);
  const lit = { setEmissiveFloor: vi.fn() };
  const weather = createWeatherScene({
    scene, vehicle, lit, environmentId, conditions, rainCount: 1200,
    profile: profiles.sedan, random,
  });
  const camera = new PerspectiveCamera();
  scene.add(camera);
  return { scene, vehicle, lit, weather, camera };
}

function lights(root: Object3D) {
  const found: Object3D[] = [];
  root.traverse((node) => { if ((node as { isLight?: boolean }).isLight) found.push(node); });
  return found;
}

function find<T extends Object3D>(root: Object3D, name: string): T {
  const node = root.getObjectByName(name);
  if (!node) throw new Error(`Missing ${name}`);
  return node as T;
}

describe('createWeatherScene', () => {
  it('adds exactly four lights', () => {
    const { scene } = setup('roadside', { timeOfDay: 'noon', weather: 'clear' });
    const found = lights(scene);
    expect(found).toHaveLength(4);
    expect(found.filter((l) => l instanceof HemisphereLight)).toHaveLength(1);
    expect(found.filter((l) => l instanceof DirectionalLight)).toHaveLength(1);
    expect(found.filter((l) => l instanceof SpotLight)).toHaveLength(2);
  });

  it('uses indoor lighting with no fog and no rain inside the garage at night in a storm', () => {
    const { scene, weather, camera, lit } = setup('garage', { timeOfDay: 'night', weather: 'storm' });
    camera.position.set(0, 1.2, 0);
    camera.updateMatrixWorld();
    weather.beforeView(camera);
    weather.update(1 / 60, telemetry(), camera);
    expect(scene.fog).toBeNull();
    expect(find<DirectionalLight>(scene, 'weather-sun').intensity).toBe(0);
    expect(find(scene, 'weather-rain').visible).toBe(false);
    expect(lit.setEmissiveFloor).toHaveBeenLastCalledWith(0);
  });

  it('fogs the roadside at 25 m in fog and shows no rain', () => {
    const { scene, weather, camera } = setup('roadside', { timeOfDay: 'noon', weather: 'fog' });
    camera.position.set(0, 1.2, 0);
    camera.updateMatrixWorld();
    weather.beforeView(camera);
    weather.update(1 / 60, telemetry(), camera);
    expect(scene.fog).toBeInstanceOf(Fog);
    expect((scene.fog as Fog).far).toBe(25);
    expect(find(scene, 'weather-rain').visible).toBe(false);
  });

  it('shows rain outdoors in heavy rain', () => {
    const { scene, weather, camera } = setup('roadside', { timeOfDay: 'daytime', weather: 'heavy-rain' });
    camera.position.set(3, 1.2, -4);
    camera.updateMatrixWorld();
    weather.update(1 / 60, telemetry(), camera);
    weather.beforeView(camera);
    expect(find(scene, 'weather-rain').visible).toBe(true);
  });

  it('turns the headlights on and off with telemetry and parents them to the vehicle', () => {
    const { scene, vehicle, weather, camera } = setup('roadside', { timeOfDay: 'night', weather: 'clear' });
    const spots = lights(scene).filter((l): l is SpotLight => l instanceof SpotLight);
    for (const spot of spots) {
      expect(spot.parent).toBe(vehicle);
      expect(spot.target.parent).toBe(vehicle);
      // Front of the car is -z; the target is ahead and below the lamp.
      expect(spot.target.position.z).toBeLessThan(spot.position.z);
      expect(spot.target.position.y).toBeLessThan(spot.position.y);
    }
    weather.update(1 / 60, telemetry(true), camera);
    expect(spots.every((s) => s.visible)).toBe(true);
    weather.update(1 / 60, telemetry(false), camera);
    expect(spots.every((s) => !s.visible)).toBe(true);
  });

  it('flashes lightning in a storm within 20 s', () => {
    const conditions: Conditions = { timeOfDay: 'night', weather: 'storm' };
    const { scene, weather, camera } = setup('roadside', conditions, () => 0.5);
    camera.position.set(0, 1.2, 0);
    camera.updateMatrixWorld();
    const base = lightingFor(conditions, false).hemiIntensity;
    const hemi = find<HemisphereLight>(scene, 'weather-hemi');
    let flashed = false;
    for (let i = 0; i < 20 * 60 && !flashed; i += 1) {
      weather.update(1 / 60, telemetry(), camera);
      weather.beforeView(camera);
      if (hemi.intensity > base + 1e-6) flashed = true;
    }
    expect(flashed).toBe(true);
  });

  it('removes everything it added on dispose', () => {
    const { scene, vehicle, weather, camera } = setup('roadside', { timeOfDay: 'noon', weather: 'storm' });
    weather.beforeView(camera);
    weather.dispose();
    expect(lights(scene)).toHaveLength(0);
    expect(scene.getObjectByName('weather-rain')).toBeUndefined();
    expect(scene.fog).toBeNull();
    expect(scene.children).toEqual([vehicle, camera]);
    expect(vehicle.children).toHaveLength(0);
  });
});

describe('rainCountFor', () => {
  it('scales the streak count with the graphics preset', () => {
    expect(rainCountFor('high')).toBe(6000);
    expect(rainCountFor('balanced')).toBe(3000);
    expect(rainCountFor('performance')).toBe(1200);
    expect(rainCountFor('custom')).toBe(3000);
  });
});
