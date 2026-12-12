import type {
  ActorDefinition,
  ActorDetour,
  ActorRules,
  ActorSchedule,
  AmbientActorEntry,
  EnvironmentId,
  GroundPoint,
  PedestrianYield,
  ScenarioDefinition,
  VehicleId,
  Vec3Data,
} from '../contracts';
import { profiles } from '../vehicle/profiles';
import { rulesForStage } from './actors';
import { DEFAULT_WORLD_ELEMENTS, filterAmbient, type WorldElements } from './world-elements';

const PEDESTRIAN_HALF_EXTENTS_M = [0.25, 0.85, 0.25] as const;
const PEDESTRIAN_CRUISE_MPS = 1.4;

/** Per-model NPC car box: mirror width, true body height and length (half extents). */
export const NPC_CAR_HALF_EXTENTS_M: Readonly<Record<VehicleId, Vec3Data>> = Object.freeze({
  sedan: [profiles.sedan.mirrorWidthM / 2, profiles.sedan.bodySizeM[1] / 2,
    profiles.sedan.bodySizeM[2] / 2],
  cuv: [profiles.cuv.mirrorWidthM / 2, profiles.cuv.bodySizeM[1] / 2,
    profiles.cuv.bodySizeM[2] / 2],
});

/** Roadside cruise (20 km/h) and garage cruise (10 km/h). */
export const ROADSIDE_CAR_MPS = 5.56;
export const GARAGE_CAR_MPS = 2.78;

export function pedestrian(
  id: string,
  path: readonly GroundPoint[],
  detour: ActorDetour,
  options: { readonly floorY?: number; readonly yields?: readonly PedestrianYield[] } = {},
): ActorDefinition {
  const { floorY, yields } = options;
  return {
    id, kind: 'pedestrian', halfExtentsM: PEDESTRIAN_HALF_EXTENTS_M, path,
    cruiseMps: PEDESTRIAN_CRUISE_MPS, detour,
    ...(floorY === undefined ? {} : { floorY }),
    ...(yields === undefined ? {} : { yields }),
  };
}

export function car(
  id: string,
  path: readonly GroundPoint[],
  cruiseMps: number,
  detour: ActorDetour,
  options: {
    readonly floorY?: number;
    readonly model?: VehicleId;
    readonly giveWayM?: readonly [fromM: number, toM: number];
  } = {},
): ActorDefinition {
  const { floorY, model = 'sedan', giveWayM } = options;
  return {
    id, kind: 'car', halfExtentsM: NPC_CAR_HALF_EXTENTS_M[model], path, cruiseMps, detour, model,
    ...(floorY === undefined ? {} : { floorY }),
    ...(giveWayM === undefined ? {} : { giveWayM }),
  };
}

const turnBack: ActorDetour = { kind: 'turn-back' };
const along = (side: 'left' | 'right', lateralM = 1): PedestrianYield =>
  ({ kind: 'along', side, lateralM });
const crossing: PedestrianYield = { kind: 'crossing' };
const offset = (lateralM: number): ActorDetour => ({ kind: 'offset', lateralM });

function ambient(actor: ActorDefinition, startS: number, periodS: number): AmbientActorEntry {
  return { actor, startS, periodS };
}

/**
 * The +X car on the two-way road edges out past the parked row; with true box widths it no longer
 * fits beside the -X car there, so it gives way over that stretch (see `giveWayM`).
 */
const EAST_PATH: readonly GroundPoint[] = [
        [-29.5, 1.5], [-20.11, 1.5], [-19.01, 1.1], [-17.41, 0.7], [-15.27, 0.4], [-12.5, 0.12],
        [-6.23, 0.12], [11.03, 0.12], [18.8, 0.12], [20.6, 0.4], [22.5, 0.7], [24.1, 1.1],
        [25.2, 1.5], [29.5, 1.5],
      ];

/** Distances along a +X-going path at which it first reaches x = fromX and x = toX (fromX < toX). */
export function pathDistanceBetweenX(path: readonly GroundPoint[], fromX: number, toX: number):
readonly [number, number] {
  const distanceAt = (x: number): number => {
    let travelled = 0;
    for (let i = 1; i < path.length; i += 1) {
      const [x0, z0] = path[i - 1]!;
      const [x1, z1] = path[i]!;
      const lengthM = Math.hypot(x1 - x0, z1 - z0);
      if (x1 !== x0 && x >= Math.min(x0, x1) && x <= Math.max(x0, x1)) {
        return travelled + lengthM * (x - x0) / (x1 - x0);
      }
      travelled += lengthM;
    }
    throw new Error(`Path never reaches x = ${x}`);
  };
  const from = distanceAt(fromX);
  const to = distanceAt(toX);
  if (to <= from) throw new Error(`x = ${toX} is not reached after x = ${fromX}`);
  return [from, to];
}

export const ambientSchedules: Readonly<Record<EnvironmentId, readonly AmbientActorEntry[]>> =
  Object.freeze({
    garage: Object.freeze([
      ambient(pedestrian('ped-garage-ambient', [[-6, 14.2], [-6, -14.2]], turnBack, { yields: [along('right')] }), 5, 30),
      ambient(car('car-garage-ambient', [[-12.2, -1], [12.2, -1]], GARAGE_CAR_MPS, turnBack),
        20, 40),
    ]),
    roadside: Object.freeze([
      ambient(pedestrian('ped-roadside-right', [[6, -15], [6, 15]], turnBack, { yields: [along('left')] }), 0, 30),
      ambient(pedestrian('ped-roadside-left', [[-6, 15], [-6, -15]], turnBack, { yields: [along('left')] }), 15, 30),
      ambient(car('car-roadside-a', [[-2.35, 18.5], [-2.35, -18.5]], ROADSIDE_CAR_MPS,
        turnBack), 8, 20),
      ambient(car('car-roadside-b', [[2.1, -18.5], [2.1, 18.5]], ROADSIDE_CAR_MPS,
        turnBack, { model: 'cuv' }), 18, 20),
    ]),
    // A resident walking the whole Z (lane C, cross lane, lane A) beside the bike-free outer
    // walls, and a car crawling along the cross lane on its south half so the two can pass.
    alley: Object.freeze([
      ambient(pedestrian('ped-alley-ambient',
        [[13, -18.4], [13, -1], [-13, -1], [-13, 18.4]], turnBack,
        { yields: [along('right'), crossing, along('right')] }), 5, 60),
      ambient(car('car-alley-ambient', [[-11, -2.3], [11, -2.3]], GARAGE_CAR_MPS, turnBack), 20, 40),
    ]),
    // Traffic on the right, both cars entering at the map edge. The +X car edges out to z = 0.12
    // past the parked row (x = -11.5..16.3) and the -X car keeps to z = -1.79, 0.18 m from the
    // parked cars. With true box widths (mirrors included) the two no longer fit side by side
    // there: from x = -19 to x = 24, where its yawed box clears the -X car's lane, the +X car
    // gives way (`giveWayM`), waiting short of the stretch while the -X car is in it or would reach
    // it before the +X car has crossed. While the learner sits at the spawn the +X car waits off
    // the map edge (its start is not clear). Pedestrians cross at the zebra (x = 20) and mid-block
    // (x = -14); walkers keep to the sidewalks (|z| = 5.8), clear of the bikes, and step aside
    // towards the shop fronts.
    'two-way': Object.freeze([
      ambient(car('car-two-way-east', EAST_PATH, ROADSIDE_CAR_MPS, turnBack,
        { giveWayM: pathDistanceBetweenX(EAST_PATH, -19, 24) }), 2, 30),
      ambient(car('car-two-way-west', [[29.5, -1.79], [-29.5, -1.79]], ROADSIDE_CAR_MPS, turnBack, { model: 'cuv' }),
        17, 30),
      ambient(pedestrian('ped-two-way-midblock', [[-14, -5.2], [-14, 5.2]], turnBack, { yields: [crossing] }), 4, 40),
      ambient(pedestrian('ped-two-way-zebra', [[20, 5.2], [20, -5.2]], turnBack, { yields: [crossing] }), 12, 40),
      ambient(pedestrian('ped-two-way-walk-north', [[24, 5.9], [-6, 5.9]], turnBack, { yields: [along('right')] }), 22, 60),
      ambient(pedestrian('ped-two-way-walk-south', [[-26, -5.9], [4, -5.9]], turnBack, { yields: [along('right')] }), 50, 60),
    ]),
    // Traffic on the right: one slow car heading -X on the far half of the road (z = -1.25),
    // entering at the east edge so it never waits behind the learner at the spawn; a walker
    // on the footpath (x = 6) entering through the north hedge gap and crossing the road.
    park: Object.freeze([
      ambient(car('car-park-ambient', [[29.5, -1.25], [-29.5, -1.25]], GARAGE_CAR_MPS, turnBack), 6, 40),
      ambient(pedestrian('ped-park-footpath', [[6, 19.2], [6, -19.2]], turnBack, { yields: [along('right')] }), 3, 45),
    ]),
    // Multi-storey car park: on L0 a walker from the stair core's door, past the motorbikes, down
    // the west bays towards the parked car; on the roof (L2) one along the island spine. Both stay
    // on their deck (no actor uses a ramp).
    carpark: Object.freeze([
      ambient(pedestrian('ped-carpark-l0', [[-9.4, -15.6], [-9.4, -1.6]], turnBack,
        { yields: [along('left')] }), 8, 40),
      ambient(pedestrian('ped-carpark-roof', [[1.9, -15.6], [1.9, 15.6]], turnBack, { floorY: 5.6, yields: [along('left')] }), 2, 45),
    ]),
  });

export function scheduleForMode(
  mode:
    | { readonly kind: 'lesson'; readonly scenario: ScenarioDefinition }
    | {
      readonly kind: 'sandbox';
      readonly environmentId: EnvironmentId;
      readonly worldElements?: WorldElements;
    },
): { readonly schedule: ActorSchedule; readonly rules: ActorRules } {
  if (mode.kind === 'lesson') {
    return {
      schedule: { kind: 'lesson', entries: mode.scenario.actors },
      rules: rulesForStage(mode.scenario.stageId),
    };
  }
  return {
    schedule: {
      kind: 'ambient',
      entries: filterAmbient(ambientSchedules[mode.environmentId],
        mode.worldElements ?? DEFAULT_WORLD_ELEMENTS),
    },
    rules: 'realistic',
  };
}

export { offset as offsetDetour, turnBack as turnBackDetour };
