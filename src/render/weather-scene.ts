import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  DynamicDrawUsage,
  Fog,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Object3D,
  Matrix4,
  SpotLight,
  Vector3,
  type Camera,
  type Scene,
} from 'three';
import type { EnvironmentId, VehicleProfile, VehicleTelemetry } from '../contracts';
import type { GraphicsPreset } from '../views/graphics-settings';
import { OVERHEAD_EXCLUDED_LAYER } from '../runtime-types';
import { rainStrength, type Conditions } from '../world/weather/conditions';
import { coversWholeMap, isCovered } from '../world/weather/covered';
import { createCabinVolume, readGlassPanes } from './cabin-glass';
import { lightingFor, type LightingState } from './lighting-presets';
import type { LitMaterials } from './lit-materials';

export interface WeatherSceneOptions {
  readonly scene: Scene;
  readonly vehicle: Object3D;
  readonly lit: LitMaterials;
  readonly environmentId: EnvironmentId;
  readonly conditions: Conditions;
  /**
   * Rain streak count at full strength, from {@link rainCountFor}. Fixed for the drive: the buffer
   * is sized once here, so a graphics preset change applies from the next drive.
   */
  readonly rainCount: number;
  /** Places the headlights at the front corners of the body, and bounds the dry cabin. */
  readonly profile: VehicleProfile;
  /** Lightning timing; defaults to Math.random. */
  readonly random?: () => number;
}

export interface WeatherScene {
  /** The learner's two headlight spots, for pre-compiling light-count shader variants. */
  readonly headlights: readonly SpotLight[];
  /** Applies covered or outdoor lighting, fog and sky for the pass rendered from `camera`. */
  beforeView(camera: Camera): void;
  /** What `beforeView` last applied. */
  readonly lighting: LightingState;
  /** Moves the rain with the camera, follows the headlight switch and runs storm lightning. */
  update(dtS: number, telemetry: VehicleTelemetry, camera: Camera): void;
  dispose(): void;
}

const RAIN_COUNTS: Record<GraphicsPreset, number> = {
  high: 6000, balanced: 3000, performance: 1200, custom: 3000,
};

export function rainCountFor(preset: GraphicsPreset): number {
  return RAIN_COUNTS[preset];
}

const HEADLIGHT_HEIGHT_M = 0.65;
const HEADLIGHT_INSET_M = 0.2;
const HEADLIGHT_AIM_DOWN_RAD = (3 * Math.PI) / 180;
const HEADLIGHT_AIM_M = 10;
const HEADLIGHT_COLOR = 0xfff2dc;
const HEADLIGHT_INTENSITY = 400;
const HEADLIGHT_DISTANCE_M = 40;
const HEADLIGHT_ANGLE_RAD = 0.45;
const HEADLIGHT_PENUMBRA = 0.4;

const SUN_DISTANCE_M = 50;
/**
 * Presets are in "flat colour" units (1 = the unlit look). three.js lights are physical: a
 * Lambert face reflects irradiance / pi, so scale by pi to match.
 */
const LIGHT_SCALE = Math.PI;

// Rain streaks live in a box centred on the camera; streaks leaving it wrap to the other side.
const RAIN_HALF_WIDTH_M = 15;
const RAIN_HALF_HEIGHT_M = 10;
const RAIN_FALL_MPS = 9;
const RAIN_STREAK_M = 0.45;
/** Streaks further than this from the car, on any axis, cannot reach its cabin. */
const CABIN_REACH_M = 4;
const STORM_TILT_RAD = (15 * Math.PI) / 180;

const FLASH_MIN_S = 8;
const FLASH_MAX_S = 20;
const FLASH_DURATION_S = 0.12;
const FLASH_GAIN = 4;
const FOG_NEAR_FRACTION = 0.1;
/** Under cover the fog stays set (same shader programs) but is pushed out of reach. */
const FOG_HIDDEN_M = 1e6;

function wrap(value: number, centre: number, half: number): number {
  const span = half * 2;
  const offset = value - centre + half;
  return centre - half + (offset - Math.floor(offset / span) * span);
}

export function createWeatherScene(options: WeatherSceneOptions): WeatherScene {
  const { scene, vehicle, lit, environmentId, conditions, profile } = options;
  const random = options.random ?? Math.random;
  const outdoor = lightingFor(conditions, false);
  const indoor = lightingFor(conditions, true);
  const strength = rainStrength(conditions.weather);
  const isStorm = conditions.weather === 'storm';

  const hemi = new HemisphereLight();
  hemi.name = 'weather-hemi';
  const sun = new DirectionalLight();
  sun.name = 'weather-sun';
  const sunTarget = new Object3D();
  sunTarget.name = 'weather-sun-target';
  sun.target = sunTarget;
  // Indoors the sun's intensity is 0 anyway; on a map that is wholly indoors (the garage) hide it
  // for the whole drive so it costs nothing per pixel. Per-session, so no shader churn.
  sun.visible = !coversWholeMap(environmentId);
  scene.add(hemi, sun, sunTarget);

  const background = new Color();
  const fogFar = outdoor.fogFarM;
  const fog = fogFar === null ? null : new Fog(outdoor.fogColor, fogFar * FOG_NEAR_FRACTION, fogFar);
  const previousBackground = scene.background;
  // The sky is outside: covered decks and the garage see it through their openings too.
  background.setHex(outdoor.background);
  scene.background = background;
  // Set once for the session: toggling scene.fog per pass would switch shader programs.
  scene.fog = fog;

  // Headlights at the front corners; vehicle-local frame has its origin at the centre of mass and
  // the nose towards -z (see vehicleFootprint).
  const frontZ = -((1 - profile.frontWeightFraction) * profile.wheelbaseM + profile.frontOverhangM);
  const lampY = HEADLIGHT_HEIGHT_M - profile.centerOfMassHeightM;
  const lampX = profile.bodySizeM[0] / 2 - HEADLIGHT_INSET_M;
  const headlights = ([-1, 1] as const).map((side) => {
    const spot = new SpotLight(HEADLIGHT_COLOR, HEADLIGHT_INTENSITY, HEADLIGHT_DISTANCE_M,
      HEADLIGHT_ANGLE_RAD, HEADLIGHT_PENUMBRA);
    spot.name = side < 0 ? 'weather-headlight-left' : 'weather-headlight-right';
    spot.position.set(side * lampX, lampY, frontZ);
    const target = new Object3D();
    target.name = `${spot.name}-target`;
    target.position.set(side * lampX, lampY - HEADLIGHT_AIM_M * Math.tan(HEADLIGHT_AIM_DOWN_RAD),
      frontZ - HEADLIGHT_AIM_M);
    spot.target = target;
    // Hidden while off: three skips invisible lights, so off headlights cost nothing per pixel.
    // On software rendering (CI) two spots cost more than all other lighting together. The first
    // switch compiles the with-headlights shader variant once; three caches both afterwards.
    spot.visible = false;
    vehicle.add(spot, target);
    return { spot, target };
  });

  // Rain: one LineSegments, two vertices per streak, recycled in place every frame. The density
  // is fixed at drive start; none at all where the car can never be outside (the garage).
  const rainCount = coversWholeMap(environmentId)
    ? 0 : Math.max(0, Math.round(options.rainCount * strength));
  const drops = new Float32Array(rainCount * 3);
  for (let i = 0; i < rainCount; i += 1) {
    drops[i * 3] = (random() * 2 - 1) * RAIN_HALF_WIDTH_M;
    drops[i * 3 + 1] = (random() * 2 - 1) * RAIN_HALF_HEIGHT_M;
    drops[i * 3 + 2] = (random() * 2 - 1) * RAIN_HALF_WIDTH_M;
  }
  const rainPositions = new BufferAttribute(new Float32Array(rainCount * 6), 3);
  rainPositions.setUsage(DynamicDrawUsage);
  const rainGeometry = new BufferGeometry();
  rainGeometry.setAttribute('position', rainPositions);
  const rainMaterial = new LineBasicMaterial({
    color: 0xb4c0cc, transparent: true, opacity: 0.25 + 0.25 * strength, depthWrite: false,
  });
  const rain = new LineSegments(rainGeometry, rainMaterial);
  rain.name = 'weather-rain';
  // The 360° camera's four low cameras would show each drop near them as a long streak.
  rain.layers.set(OVERHEAD_EXCLUDED_LAYER);
  rain.frustumCulled = false;
  rain.visible = false;
  scene.add(rain);
  const windX = isStorm ? Math.tan(STORM_TILT_RAD) * RAIN_FALL_MPS : 0;
  const streakX = isStorm ? Math.sin(STORM_TILT_RAD) * RAIN_STREAK_M : 0;
  const streakY = isStorm ? Math.cos(STORM_TILT_RAD) * RAIN_STREAK_M : RAIN_STREAK_M;

  // Rain falls all round the camera, so inside the car it has to be left out.
  const cabin = createCabinVolume(profile, readGlassPanes(vehicle));
  const toVehicle = new Matrix4();
  const head = new Vector3();
  const tail = new Vector3();
  function inCabin(x: number, y: number, z: number): boolean {
    if (Math.abs(x - vehiclePosition.x) > CABIN_REACH_M || Math.abs(y - vehiclePosition.y) > CABIN_REACH_M
      || Math.abs(z - vehiclePosition.z) > CABIN_REACH_M) return false;
    head.set(x, y, z).applyMatrix4(toVehicle);
    tail.set(x - streakX, y + streakY, z).applyMatrix4(toVehicle);
    return cabin.crossedBy(head, tail);
  }

  const cameraPosition = new Vector3();
  const vehiclePosition = new Vector3();
  const point: [number, number, number] = [0, 0, 0];
  let current: LightingState = outdoor;
  let flashRemainingS = 0;
  let nextFlashS = FLASH_MIN_S + random() * (FLASH_MAX_S - FLASH_MIN_S);
  let disposed = false;

  function coveredAt(position: Vector3): boolean {
    point[0] = position.x;
    point[1] = position.y;
    point[2] = position.z;
    return isCovered(environmentId, point);
  }

  function hemiIntensity(): number {
    const flashing = flashRemainingS > 0 && current !== indoor;
    return current.hemiIntensity * LIGHT_SCALE * (flashing ? FLASH_GAIN : 1);
  }

  /** `fogVisible` false keeps the fog set (same shader programs) but out of reach. */
  function apply(state: LightingState, fogVisible = state === outdoor) {
    current = state;
    hemi.color.setHex(state.skyColor);
    hemi.groundColor.setHex(state.groundColor);
    hemi.intensity = hemiIntensity();
    sun.color.setHex(state.sunColor);
    sun.intensity = state.sunIntensity * LIGHT_SCALE;
    if (fog && fogFar !== null) {
      fog.near = fogVisible ? fogFar * FOG_NEAR_FRACTION : FOG_HIDDEN_M;
      fog.far = fogVisible ? fogFar : FOG_HIDDEN_M;
    }
    lit.setEmissiveFloor(state.dashboardEmissive);
  }

  function placeSun() {
    vehicle.getWorldPosition(vehiclePosition);
    sunTarget.position.copy(vehiclePosition);
    // Only the outdoor state lights anything with the sun; indoors its intensity is 0.
    const [dx, dy, dz] = outdoor.sunDirection;
    sun.position.set(vehiclePosition.x - dx * SUN_DISTANCE_M, vehiclePosition.y - dy * SUN_DISTANCE_M,
      vehiclePosition.z - dz * SUN_DISTANCE_M);
    sunTarget.updateMatrixWorld();
  }

  // Always advance: a mirror or the overhead view may show the rain outdoors while the main
  // camera is covered. beforeView decides per pass whether it is drawn.
  function updateRain(dtS: number) {
    if (rainCount === 0) return;
    const cx = cameraPosition.x, cy = cameraPosition.y, cz = cameraPosition.z;
    const out = rainPositions.array as Float32Array;
    vehicle.getWorldPosition(vehiclePosition);
    toVehicle.copy(vehicle.matrixWorld).invert();
    for (let i = 0; i < rainCount; i += 1) {
      const j = i * 3;
      const x = wrap(drops[j]! + windX * dtS, cx, RAIN_HALF_WIDTH_M);
      const y = wrap(drops[j + 1]! - RAIN_FALL_MPS * dtS, cy, RAIN_HALF_HEIGHT_M);
      const z = wrap(drops[j + 2]!, cz, RAIN_HALF_WIDTH_M);
      drops[j] = x;
      drops[j + 1] = y;
      drops[j + 2] = z;
      const k = i * 6;
      out[k] = x;
      out[k + 1] = y;
      out[k + 2] = z;
      // A streak without length draws nothing; the drop itself keeps falling.
      const dry = inCabin(x, y, z);
      out[k + 3] = dry ? x : x - streakX;
      out[k + 4] = dry ? y : y + streakY;
      out[k + 5] = z;
    }
    rainPositions.needsUpdate = true;
  }

  vehicle.getWorldPosition(vehiclePosition);
  apply(coveredAt(vehiclePosition) ? indoor : outdoor);
  placeSun();

  return {
    headlights: headlights.map(({ spot }) => spot),
    beforeView(camera) {
      if (disposed) return;
      // The overhead camera sits ~20 m above roofs; light its view by where the car is instead,
      // and keep the fog (measured from the camera) out of it so the car stays visible.
      const overhead = (camera as { isOrthographicCamera?: boolean }).isOrthographicCamera === true;
      const sample = overhead
        ? vehicle.getWorldPosition(vehiclePosition)
        : camera.getWorldPosition(cameraPosition);
      const covered = coveredAt(sample);
      const state = covered ? indoor : outdoor;
      apply(state, !overhead && state === outdoor);
      // In the small picture of a round mirror the streaks would cover what comes round the corner.
      rain.visible = rainCount > 0 && !covered && camera.name !== 'round-mirror-camera';
    },
    get lighting() { return current; },
    update(dtS, telemetry, camera) {
      if (disposed) return;
      for (const { spot } of headlights) spot.visible = telemetry.headlights;
      if (isStorm) {
        flashRemainingS = Math.max(0, flashRemainingS - dtS);
        nextFlashS -= dtS;
        if (nextFlashS <= 0) {
          flashRemainingS = FLASH_DURATION_S;
          nextFlashS = FLASH_MIN_S + random() * (FLASH_MAX_S - FLASH_MIN_S);
        }
        hemi.intensity = hemiIntensity();
      }
      placeSun();
      camera.getWorldPosition(cameraPosition);
      updateRain(dtS);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.remove(hemi, sun, sunTarget, rain);
      for (const { spot, target } of headlights) {
        vehicle.remove(spot, target);
        spot.dispose();
      }
      hemi.dispose();
      sun.dispose();
      rainGeometry.dispose();
      rainMaterial.dispose();
      scene.fog = null;
      if (scene.background === background) scene.background = previousBackground;
    },
  };
}
