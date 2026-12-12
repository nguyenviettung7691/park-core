import type {
  ActorDefinition,
  ActorDetour,
  ActorRules,
  ActorSchedule,
  AmbientActorEntry,
  EnvironmentId,
  GroundPoint,
  ScenarioDefinition,
} from '../contracts';
import { rulesForStage } from './actors';
import { DEFAULT_WORLD_ELEMENTS, filterAmbient, type WorldElements } from './world-elements';

const PEDESTRIAN_HALF_EXTENTS_M = [0.25, 0.85, 0.25] as const;
const PEDESTRIAN_CRUISE_MPS = 1.4;
const CAR_HALF_EXTENTS_M = [0.9, 0.8, 2.3] as const;

/** Roadside cruise (20 km/h) and garage cruise (10 km/h). */
export const ROADSIDE_CAR_MPS = 5.56;
export const GARAGE_CAR_MPS = 2.78;

export function pedestrian(
  id: string,
  path: readonly GroundPoint[],
  detour: ActorDetour,
  floorY?: number,
): ActorDefinition {
  return {
    id, kind: 'pedestrian', halfExtentsM: PEDESTRIAN_HALF_EXTENTS_M, path,
    cruiseMps: PEDESTRIAN_CRUISE_MPS, detour, ...(floorY === undefined ? {} : { floorY }),
  };
}

export function car(
  id: string,
  path: readonly GroundPoint[],
  cruiseMps: number,
  detour: ActorDetour,
  floorY?: number,
): ActorDefinition {
  return {
    id, kind: 'car', halfExtentsM: CAR_HALF_EXTENTS_M, path, cruiseMps, detour,
    ...(floorY === undefined ? {} : { floorY }),
  };
}

const turnBack: ActorDetour = { kind: 'turn-back' };
const offset = (lateralM: number): ActorDetour => ({ kind: 'offset', lateralM });

function ambient(actor: ActorDefinition, startS: number, periodS: number): AmbientActorEntry {
  return { actor, startS, periodS };
}

export const ambientSchedules: Readonly<Record<EnvironmentId, readonly AmbientActorEntry[]>> =
  Object.freeze({
    garage: Object.freeze([
      ambient(pedestrian('ped-garage-ambient', [[-6, 14.2], [-6, -14.2]], turnBack), 5, 30),
      ambient(car('car-garage-ambient', [[-12.2, -1], [12.2, -1]], GARAGE_CAR_MPS, turnBack),
        20, 40),
    ]),
    roadside: Object.freeze([
      ambient(pedestrian('ped-roadside-right', [[6, -15], [6, 15]], turnBack), 0, 30),
      ambient(pedestrian('ped-roadside-left', [[-6, 15], [-6, -15]], turnBack), 15, 30),
      ambient(car('car-roadside-a', [[-2.35, 18.5], [-2.35, -18.5]], ROADSIDE_CAR_MPS,
        turnBack), 8, 20),
      ambient(car('car-roadside-b', [[2.1, -18.5], [2.1, 18.5]], ROADSIDE_CAR_MPS,
        turnBack), 18, 20),
    ]),
    // A resident walking the whole Z (lane C, cross lane, lane A) beside the bike-free outer
    // walls, and a car crawling along the cross lane on its south half so the two can pass.
    alley: Object.freeze([
      ambient(pedestrian('ped-alley-ambient',
        [[13, -18.4], [13, -1], [-13, -1], [-13, 18.4]], turnBack), 5, 60),
      ambient(car('car-alley-ambient', [[-11, -2.3], [11, -2.3]], GARAGE_CAR_MPS, turnBack), 20, 40),
    ]),
    // Traffic on the right, both cars entering at the map edge. The +X car edges out to z = 0.1
    // past the parked row (x = -11.5..16.3) and the -X car keeps to z = -1.79: 0.18 m to the parked
    // cars and 0.09 m between the two (the rendered cars, mirrors included, fit their boxes). The
    // +X car's lane changes are gentle polylines whose yawed boxes stay at least 4 cm clear of
    // the -X car's lane, so the two can pass anywhere without holding each other up. While the learner sits at the
    // spawn the +X car waits off the map edge (its start is not clear). Pedestrians cross at the
    // zebra (x = 20) and mid-block (x = -14); walkers keep to the inner sidewalk, clear of the bikes.
    'two-way': Object.freeze([
      ambient(car('car-two-way-east', [
        [-29.5, 1.5], [-19.11, 1.5], [-18.01, 1.1], [-16.41, 0.7], [-14.27, 0.4], [-11, 0.2],
        [-6.23, 0.1], [11.03, 0.1], [15.8, 0.2], [19.07, 0.4], [21.21, 0.7], [22.81, 1.1],
        [23.91, 1.5], [29.5, 1.5],
      ], ROADSIDE_CAR_MPS, turnBack), 2, 30),
      ambient(car('car-two-way-west', [[29.5, -1.79], [-29.5, -1.79]], ROADSIDE_CAR_MPS, turnBack),
        17, 30),
      ambient(pedestrian('ped-two-way-midblock', [[-14, -5.2], [-14, 5.2]], turnBack), 4, 40),
      ambient(pedestrian('ped-two-way-zebra', [[20, 5.2], [20, -5.2]], turnBack), 12, 40),
      ambient(pedestrian('ped-two-way-walk-north', [[24, 5.9], [-6, 5.9]], turnBack), 22, 60),
      ambient(pedestrian('ped-two-way-walk-south', [[-26, -5.9], [4, -5.9]], turnBack), 50, 60),
    ]),
    // Traffic on the right: one slow car heading -X on the far half of the road (z = -1.25),
    // entering at the east edge so it never waits behind the learner at the spawn; a walker
    // on the footpath (x = 6) entering through the north hedge gap and crossing the road.
    park: Object.freeze([
      ambient(car('car-park-ambient', [[29.5, -1.25], [-29.5, -1.25]], GARAGE_CAR_MPS, turnBack), 6, 40),
      ambient(pedestrian('ped-park-footpath', [[6, 19.2], [6, -19.2]], turnBack), 3, 45),
    ]),
    // Multi-storey car park: on L0 a walker from the stair core's door, past the motorbikes, down
    // the west bays towards the parked car; on the roof (L2) one along the island spine. Both stay
    // on their deck (no actor uses a ramp).
    carpark: Object.freeze([
      ambient(pedestrian('ped-carpark-l0', [[-9.4, -15.6], [-9.4, -1.6]], turnBack), 8, 40),
      ambient(pedestrian('ped-carpark-roof', [[1.9, -15.6], [1.9, 15.6]], turnBack, 5.6), 2, 45),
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
