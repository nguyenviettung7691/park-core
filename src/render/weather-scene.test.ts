import {
  Color, DirectionalLight, Fog, Group, HemisphereLight, OrthographicCamera, PerspectiveCamera, Scene,
  SpotLight, Vector3,
  type LineSegments, type Object3D,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { EnvironmentId, VehicleTelemetry } from '../contracts';
import { OVERHEAD_EXCLUDED_LAYER } from '../runtime-types';
import type { Conditions } from '../world/weather/conditions';
import { profiles } from '../vehicle/profiles';
import { CARPARK_FLOORS_Y } from '../world/maps/carpark';
import { lightingFor } from './lighting-presets';
import { loadVehicleGlb } from '../test/vehicle-glb';
import { createCabinVolume, readGlassPanes } from './cabin-glass';
import { createWeatherScene, rainCountFor } from './weather-scene';

function telemetry(headlights = false): VehicleTelemetry {
  const pose = { positionM: [0, 0.52, 0] as const, rotation: [0, 0, 0, 1] as const };
  return {
    simulationTimeS: 0, vehicleId: 'sedan', pose, headingRad: 0, signedSpeedMps: 0,
    totalSpeedMps: 0, angularSpeedRadps: 0, steeringWheelRad: 0, frontWheelAnglesRad: [0, 0],
    gear: 'D', parkingBrake: false, headlights, wipers: false, ignition: true, seatbelt: false, hazard: false, indicator: 'off', brake: 0,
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

/** No visible fog: none at all, or pushed out of reach. */
function fogHidden(scene: Scene): boolean {
  const fog = scene.fog as Fog | null;
  return fog === null || fog.near >= 1e5;
}

const CARPARK_INSIDE: [number, number, number] = [0, CARPARK_FLOORS_Y[1] + 1.2, 0];
const CARPARK_ROOF: [number, number, number] = [0, CARPARK_FLOORS_Y[2] + 1.2, 0];

describe('createWeatherScene', () => {
  it('keeps one fog for the session and only pushes it out under cover', () => {
    const { scene, weather, camera } = setup('carpark', { timeOfDay: 'noon', weather: 'storm' });
    camera.position.set(...CARPARK_ROOF);
    camera.updateMatrixWorld();
    weather.beforeView(camera);
    const fog = scene.fog as Fog;
    expect(fog).toBeInstanceOf(Fog);
    expect(fog.far).toBe(40);
    camera.position.set(...CARPARK_INSIDE);
    camera.updateMatrixWorld();
    weather.beforeView(camera);
    expect(scene.fog).toBe(fog);
    expect(fogHidden(scene)).toBe(true);
    camera.position.set(...CARPARK_ROOF);
    camera.updateMatrixWorld();
    weather.beforeView(camera);
    expect(scene.fog).toBe(fog);
    expect(fog.far).toBe(40);
    expect(fog.near).toBeLessThan(40);
  });

  it('scales preset intensities by pi so 1 reads as flat full colour on Lambert', () => {
    const conditions: Conditions = { timeOfDay: 'noon', weather: 'clear' };
    const { scene, weather, camera } = setup('roadside', conditions);
    weather.beforeView(camera);
    const state = lightingFor(conditions, false);
    expect(find<HemisphereLight>(scene, 'weather-hemi').intensity).toBeCloseTo(state.hemiIntensity * Math.PI, 6);
    expect(find<DirectionalLight>(scene, 'weather-sun').intensity).toBeCloseTo(state.sunIntensity * Math.PI, 6);
  });

  it('keeps the outdoor sky as the background under cover, seen beyond the parapets', () => {
    const conditions: Conditions = { timeOfDay: 'sunset', weather: 'clear' };
    const { scene, weather, camera } = setup('carpark', conditions);
    camera.position.set(...CARPARK_INSIDE);
    camera.updateMatrixWorld();
    weather.beforeView(camera);
    expect((scene.background as Color).getHex()).toBe(lightingFor(conditions, false).background);
  });

  it('leaves the fog unset in weather without fog', () => {
    const { scene, weather, camera } = setup('carpark', { timeOfDay: 'noon', weather: 'cloudy' });
    camera.position.set(...CARPARK_ROOF);
    camera.updateMatrixWorld();
    weather.beforeView(camera);
    expect(scene.fog).toBeNull();
  });

  it('leaves the rain out of the round mirrors, whose small pictures it would fill (#202)', () => {
    const { scene, weather, camera } = setup('carpark', { timeOfDay: 'night', weather: 'storm' });
    const rain = find<LineSegments>(scene, 'weather-rain');
    camera.position.set(...CARPARK_ROOF);
    camera.updateMatrixWorld();
    const shown = (name: string) => {
      camera.name = name;
      weather.beforeView(camera);
      return rain.visible;
    };
    expect(['driver-camera', 'round-mirror-camera', 'mirror-rear-camera'].map(shown)).toEqual([true, false, true]);
  });

  it('keeps the rain falling while the main camera is under cover', () => {
    const { scene, weather, camera } = setup('carpark', { timeOfDay: 'noon', weather: 'heavy-rain' });
    camera.position.set(...CARPARK_INSIDE);
    camera.updateMatrixWorld();
    const rain = find<LineSegments>(scene, 'weather-rain');
    weather.update(1 / 60, telemetry(), camera);
    const before = Float32Array.from(rain.geometry.getAttribute('position').array);
    weather.update(1 / 60, telemetry(), camera);
    const after = rain.geometry.getAttribute('position').array;
    expect(after).not.toEqual(before);
  });

  it('places the sun from the outdoor preset even after a covered pass', () => {
    const conditions: Conditions = { timeOfDay: 'noon', weather: 'clear' };
    const { scene, weather, camera } = setup('carpark', conditions);
    camera.position.set(...CARPARK_INSIDE);
    camera.updateMatrixWorld();
    weather.beforeView(camera);
    weather.update(1 / 60, telemetry(), camera);
    const sun = find<DirectionalLight>(scene, 'weather-sun');
    const direction = sun.target.position.clone().sub(sun.position).normalize();
    const [dx, dy, dz] = lightingFor(conditions, false).sunDirection;
    expect(direction.x).toBeCloseTo(dx, 5);
    expect(direction.y).toBeCloseTo(dy, 5);
    expect(direction.z).toBeCloseTo(dz, 5);
  });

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
    expect(fogHidden(scene)).toBe(true);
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
    const rain = find(scene, 'weather-rain');
    expect(rain.visible).toBe(true);
    // Not in the 360° picture, whose cameras sit so low that drops close by would be long streaks (#165).
    expect(rain.layers.mask).toBe(1 << OVERHEAD_EXCLUDED_LAYER);
  });

  it('hides the sun on a map that is wholly indoors', () => {
    const garage = setup('garage', { timeOfDay: 'noon', weather: 'clear' });
    const sunOf = (root: Object3D) => lights(root).find((l) => l instanceof DirectionalLight)!;
    expect(sunOf(garage.scene).visible).toBe(false);
    const roadside = setup('roadside', { timeOfDay: 'noon', weather: 'clear' });
    expect(sunOf(roadside.scene).visible).toBe(true);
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
    // Off headlights are hidden, not just dimmed: a hidden light drops out of every lit shader,
    // which matters most on software rendering, where two spots cost more than all other lighting.
    expect(spots.every((s) => !s.visible)).toBe(true);
    weather.update(1 / 60, telemetry(true), camera);
    expect(spots.every((s) => s.visible && s.intensity > 0)).toBe(true);
    weather.update(1 / 60, telemetry(false), camera);
    expect(spots.every((s) => !s.visible)).toBe(true);
  });

  it('lights the overhead pass by the car position and keeps fog out of it', () => {
    const conditions: Conditions = { timeOfDay: 'noon', weather: 'fog' };
    const { scene, weather, camera } = setup('roadside', conditions);
    const overhead = new OrthographicCamera();
    overhead.position.set(0, 20.6, 0);
    scene.add(overhead);
    overhead.updateMatrixWorld();
    weather.beforeView(overhead);
    const outdoor = lightingFor(conditions, false);
    expect(fogHidden(scene)).toBe(true);
    expect(find<DirectionalLight>(scene, 'weather-sun').intensity).toBeCloseTo(outdoor.sunIntensity * Math.PI, 6);
    // The driver's pass right after still sees the fog.
    camera.position.set(0, 1.2, 0);
    camera.updateMatrixWorld();
    weather.beforeView(camera);
    expect((scene.fog as Fog).far).toBe(25);
    expect((scene.fog as Fog).near).toBeLessThan(25);

    // In the car park the overhead camera is above the roof, but the car on L1 is lit indoors.
    const park = setup('carpark', { timeOfDay: 'noon', weather: 'clear' });
    park.vehicle.position.set(0, CARPARK_FLOORS_Y[1] + 0.52, 0);
    park.vehicle.updateMatrixWorld();
    const above = new OrthographicCamera();
    above.position.set(0, CARPARK_FLOORS_Y[1] + 20.6, 0);
    park.scene.add(above);
    above.updateMatrixWorld();
    park.weather.beforeView(above);
    expect(find<DirectionalLight>(park.scene, 'weather-sun').intensity).toBe(0);
  });

  it('allocates no rain streaks in the garage, which is wholly covered', () => {
    const { scene, weather, camera } = setup('garage', { timeOfDay: 'noon', weather: 'heavy-rain' });
    weather.update(1 / 60, telemetry(), camera);
    expect(find<LineSegments>(scene, 'weather-rain').geometry.getAttribute('position').count).toBe(0);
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

describe('rain and the cabin (#116)', () => {
  /** Streaks whose both ends are drawn, as vehicle-local segments, after a step in a storm. */
  async function streaks(yaw: number) {
    // Seeded, and denser than any preset, so the same streaks fall on every run.
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const scene = new Scene();
    const vehicle = await loadVehicleGlb('sedan');
    vehicle.position.set(3, 0.52, -4);
    vehicle.rotation.y = yaw;
    scene.add(vehicle);
    scene.updateMatrixWorld(true);
    const weather = createWeatherScene({
      scene, vehicle, lit: { setEmissiveFloor: vi.fn() }, environmentId: 'roadside',
      conditions: { timeOfDay: 'noon', weather: 'storm' }, rainCount: 30_000, profile: profiles.sedan, random,
    });
    const camera = new PerspectiveCamera();
    camera.position.set(3, 1.2, -4);
    camera.updateMatrixWorld();
    const position = find<LineSegments>(scene, 'weather-rain').geometry.getAttribute('position');
    const drawn: [Vector3, Vector3][] = [];
    let hidden = 0;
    for (let step = 0; step < 8; step++) {
      weather.update(1 / 30, telemetry(), camera);
      for (let i = 0; i < position.count; i += 2) {
        const a = new Vector3().fromBufferAttribute(position, i);
        const b = new Vector3().fromBufferAttribute(position, i + 1);
        if (a.equals(b)) hidden += 1;
        else drawn.push([vehicle.worldToLocal(a), vehicle.worldToLocal(b)]);
      }
    }
    return { drawn, hidden, cabin: createCabinVolume(profiles.sedan, readGlassPanes(vehicle)) };
  }

  it.each([0, 0.9])('draws no streak inside the car and keeps the rest (yaw %s)', async (yaw) => {
    const { drawn, hidden, cabin } = await streaks(yaw);
    expect(hidden).toBeGreaterThan(0);
    expect(drawn.filter(([a, b]) => cabin.crossedBy(a, b))).toHaveLength(0);
    // The cabin is a sliver of the 30 x 20 x 30 m rain box: nearly all the rain stays.
    expect(hidden / (hidden + drawn.length)).toBeLessThan(0.005);
    const overBonnet = drawn.filter(([a]) => Math.abs(a.x) < 0.8 && a.z > -2.2 && a.z < -1.75
      && a.y > 0.4 && a.y < 1.2);
    expect(overBonnet.length).toBeGreaterThan(0);
  });
});
