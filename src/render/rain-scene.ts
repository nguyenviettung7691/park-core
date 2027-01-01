import { Box3, Vector3, type Camera, type Object3D } from 'three';
import type { EnvironmentId, VehicleId } from '../contracts';
import { windshields } from '../vehicle/asset-contract';
import type { GraphicsPreset } from '../views/graphics-settings';
import type { HeadClearance } from '../views/head-pose';
import { rainStrength, type Conditions } from '../world/weather/conditions';
import { coversWholeMap, isCovered } from '../world/weather/covered';
import type { ActorsScene } from './actors-scene';
import { sampleBeads, type Bead } from './bead-layout';
import { createCarRain, type CarRain } from './car-rain';
import type { Picture } from './picture-fit';

export interface RainSceneOptions {
  readonly vehicle: Object3D;
  readonly vehicleId: VehicleId;
  /** NPC cars at their starting poses. */
  readonly npcCars: ActorsScene['cars'];
  /** Parked clones of the learner's model (map props and lesson obstacles). */
  readonly parkedCars: readonly Object3D[];
  readonly environmentId: EnvironmentId;
  readonly conditions: Conditions;
  /** Bead limits; fixed for the drive, like the falling rain. */
  readonly preset: GraphicsPreset;
  /** The learner's car has long stood in the rain; it starts dry unless given. */
  readonly startWet?: boolean;
  /** Everywhere the learner's eye can be, in the frame of `vehicle`. */
  readonly eyes?: HeadClearance;
  /** Defaults to Math.random. */
  readonly random?: () => number;
}

export interface RainScene {
  /** Call once per rendered frame, after the cars have moved. */
  update(dtS: number, learner: { readonly wipers: boolean; readonly covered: boolean }, camera: Camera): void;
  /** Before every picture: see `CarRain.fit`. */
  fit(picture: Picture): void;
  readonly learner: CarRain['state'];
  dispose(): void;
}

interface BeadLimits { readonly learner: number; readonly other: number }

const BEAD_LIMITS: Record<GraphicsPreset, BeadLimits> = {
  high: { learner: 1500, other: 500 },
  balanced: { learner: 800, other: 250 },
  performance: { learner: 300, other: 100 },
  custom: { learner: 800, other: 250 },
};

/** Beads on the body and unwiped windows, for the learner's car and for each other car. */
export function beadLimits(preset: GraphicsPreset): BeadLimits {
  return BEAD_LIMITS[preset];
}

/** Beads and wiper arms on other cars are under a pixel wide beyond this. */
const DRAW_DISTANCE_M = 15;
/** NPC roots sit on the ground; cover is judged at body height. */
const BODY_HEIGHT_M = 0.8;
const LAYOUT_SEED = 118;
/** Spreads the NPC wipers over the cycle (golden ratio, so any count stays out of step). */
const PHASE_STEP = 0.618;

function shown(node: Object3D): boolean {
  for (let n: Object3D | null = node; n; n = n.parent) if (!n.visible) return false;
  return true;
}

/** Raindrops and wipers of every car in a drive. */
export function createRainScene(options: RainSceneOptions): RainScene {
  const { environmentId, conditions, vehicleId } = options;
  const random = options.random ?? Math.random;
  const strength = rainStrength(conditions.weather);
  const rainy = strength > 0 && !coversWholeMap(environmentId);
  const limits = beadLimits(options.preset);
  const layouts = new Map<VehicleId, readonly Bead[]>();
  /** `whole` still has the model's separate parts: the bead spots go by their names. */
  function layoutFor(model: VehicleId, whole: Object3D, count: number): readonly Bead[] {
    if (!rainy) return [];
    let layout = layouts.get(model);
    if (!layout) {
      layout = sampleBeads(whole, windshields[model], Math.max(limits.learner, limits.other), LAYOUT_SEED);
      layouts.set(model, layout);
    }
    return layout.slice(0, count);
  }
  function exteriorOf(car: Object3D): Object3D {
    return car.getObjectByName('Exterior') ?? car;
  }
  const at = new Vector3();
  function outdoors(car: Object3D, riseM: number): boolean {
    car.getWorldPosition(at);
    return !isCovered(environmentId, [at.x, at.y + riseM, at.z]);
  }

  const { eyes } = options;
  const learner = createCarRain({ exterior: exteriorOf(options.vehicle), model: vehicleId, mode: 'learner',
    layout: layoutFor(vehicleId, options.vehicle, limits.learner), startWet: options.startWet ?? false, random,
    // The exterior has the origin and the axes of its car.
    ...(eyes ? { eyes: new Box3(new Vector3(...eyes.minM), new Vector3(...eyes.maxM)) } : {}) });
  const npcs = options.npcCars.map(({ model, root, template }, index) => ({
    root,
    rain: createCarRain({ exterior: exteriorOf(root), model, mode: 'npc',
      layout: layoutFor(model, template, limits.other), startWet: outdoors(root, BODY_HEIGHT_M), random,
      startPhase: rainy && outdoors(root, BODY_HEIGHT_M) ? ((index + 1) * PHASE_STEP) % 1 : 0 }),
  }));
  const parked = options.parkedCars.map((root) => ({
    root,
    rain: createCarRain({ exterior: exteriorOf(root), model: vehicleId, mode: 'parked',
      layout: layoutFor(vehicleId, options.vehicle, limits.other), startWet: outdoors(root, 0), random }),
  }));
  const others = [...npcs, ...parked];
  const eye = new Vector3();

  return {
    update(dtS, { wipers, covered }, camera) {
      learner.step(dtS, covered ? 0 : strength, wipers);
      for (const { root, rain } of npcs) {
        if (!shown(root)) continue;
        const wet = rainy && outdoors(root, BODY_HEIGHT_M);
        rain.step(dtS, wet ? strength : 0, wet);
      }
      camera.getWorldPosition(eye);
      for (const { root, rain } of others) {
        rain.setDetailVisible(root.getWorldPosition(at).distanceTo(eye) <= DRAW_DISTANCE_M);
      }
    },
    fit(picture) {
      learner.fit(picture);
      for (const { rain } of others) rain.fit(picture);
    },
    get learner() { return learner.state; },
    dispose() {
      learner.dispose();
      for (const { rain } of others) rain.dispose();
    },
  };
}
