import type { BodyPose, Vec3Data, VehicleProfile, VehicleTelemetry } from '../contracts';
import type { ColliderBox, PhysicsSnapshot } from '../runtime-types';
import { vehicleFootprint } from '../vehicle/geometry';
import {
  actorBoxes, createActorWorld, HALF_STOREY_M, stepActors, type ActorWorldState, type LearnerState,
} from './actors';
import { orientedRectangle, polygonsOverlap } from './footprint';
import { verticalExtent } from './oriented-box';

/*
 * Where the learner's car goes back to after a contact in free drive (#203): a place it passed itself a
 * little earlier, with room all round, and clear of the traffic now and in the next seconds.
 */

/** Room a place has beside the mirrors, and in front of and behind the body. */
const BESIDE_M = 0.15;
const AHEAD_AND_BEHIND_M = 1;
/** The car goes back at least this far, and to where it was at least this long ago. */
const BACK_M = 5;
const BACK_S = 3;
/** A place is looked at each time the car has come this far. */
const APART_M = 1;
export const MAX_PLACES = 80;
/** No car or walker may come through a place for this long. */
export const FREE_FOR_S = 5;
/** The longest the traffic goes on, unseen, until the way at the start is free. */
const START_WAIT_S = 60;
const STEP_S = 1 / 120;
/** The traffic is looked at every so many steps: a car goes half a metre in that time. */
const LOOK_STEPS = 12;
/** What is no higher than this over the floor is part of the floor. */
const FLOOR_SLACK_M = 0.05;
/** A kerb or wheel stop this far below the floor of the place is still under the car. */
const EDGE_BELOW_M = 0.3;

export interface PutBackPlace {
  /** The car's body as it was there: on a ramp it is tilted. */
  readonly pose: BodyPose;
  /** What has to be clear, in plan. */
  readonly room: readonly Vec3Data[];
  /** The floor under the lowest and the highest corner of the car. */
  readonly floorM: readonly [low: number, high: number];
}

export function placeAt(pose: BodyPose, profile: VehicleProfile): PutBackPlace {
  const corners = vehicleFootprint(pose, profile);
  const [frontLeft, , , rearLeft] = corners;
  const middle = [0, 1, 2].map((axis) => corners.reduce((sum, corner) => sum + corner[axis]!, 0) / 4);
  const heights = corners.map(([, y]) => y - profile.centerOfMassHeightM);
  return {
    pose,
    room: orientedRectangle([middle[0]!, middle[1]!, middle[2]!], profile.mirrorWidthM / 2 + BESIDE_M,
      profile.bodySizeM[2] / 2 + AHEAD_AND_BEHIND_M,
      Math.atan2(rearLeft[0] - frontLeft[0], rearLeft[2] - frontLeft[2])),
    floorM: [Math.min(...heights), Math.max(...heights)],
  };
}

export interface PassedPlaces {
  /** After every step of the drive. `onWheels`: all four wheels are on the ground. */
  pass(snapshot: PhysicsSnapshot, onWheels: boolean): void;
  /** The places to go back to from where the car stopped, the latest first. */
  before(stopped: Pick<VehicleTelemetry, 'pose' | 'simulationTimeS'>): readonly PutBackPlace[];
  /** The car is back at this place. It is not offered again, nor is what came after it. */
  backAt(place: PutBackPlace): void;
}

const apartM = (a: BodyPose, b: BodyPose): number => Math.hypot(
  a.positionM[0] - b.positionM[0], a.positionM[1] - b.positionM[1], a.positionM[2] - b.positionM[2]);

/** Remembers the last places the car has passed with room all round, in simulation time. */
export function createPassedPlaces(boxes: readonly ColliderBox[], profile: VehicleProfile): PassedPlaces {
  const solids = boxes.filter(({ kind }) => kind !== 'ground').map((box) => {
    const [low, high] = verticalExtent(box);
    const obstacle = box.kind === 'obstacle';
    return {
      outline: orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad),
      fromM: low - profile.bodySizeM[1],
      toM: high + (obstacle ? -FLOOR_SLACK_M : EDGE_BELOW_M),
    };
  });
  const clear = ({ room, floorM: [low, high] }: PutBackPlace) => solids.every(({ outline, fromM, toM }) =>
    high <= fromM || low >= toM || !polygonsOverlap(room, outline));

  let passed: { readonly place: PutBackPlace; readonly atS: number }[] = [];
  let lookedAt: BodyPose | null = null;
  return {
    pass({ telemetry: { pose, simulationTimeS } }, onWheels) {
      if (lookedAt !== null && apartM(lookedAt, pose) < APART_M) return;
      lookedAt = pose;
      if (!onWheels) return;
      const place = placeAt(pose, profile);
      if (!clear(place)) return;
      passed.push({ place, atS: simulationTimeS });
      if (passed.length > MAX_PLACES) passed.shift();
    },
    before({ pose, simulationTimeS }) {
      return passed.filter(({ place, atS }) =>
        simulationTimeS - atS >= BACK_S && apartM(place.pose, pose) >= BACK_M)
        .map(({ place }) => place).reverse();
    },
    backAt(place) {
      const index = passed.findIndex((known) => known.place === place);
      passed = passed.slice(0, Math.max(0, index));
      lookedAt = place.pose;
    },
  };
}

/** The learner's car is lifted off the map: the traffic goes on as if it had never stood there. */
const LIFTED_OFF: LearnerState = Object.freeze({
  footprint: [[1000, 0, 1000], [1001, 0, 1000], [1001, 0, 1001], [1000, 0, 1001]] as const,
  headingRad: 0, signedSpeedMps: 0, gear: 'P', parkingBrake: true, indicator: 'off',
});

function goOn(actors: ActorWorldState): ActorWorldState {
  let state = actors;
  for (let i = 0; i < LOOK_STEPS; i += 1) state = stepActors(state, LIFTED_OFF, STEP_S).state;
  return state;
}

interface TrafficOutline { readonly floorM: number; readonly outline: readonly Vec3Data[] }

const outlinesOf = (actors: ActorWorldState): readonly TrafficOutline[] =>
  actorBoxes(actors).map(({ centerM, halfExtentsM, yawRad }) => ({
    floorM: centerM[1] - halfExtentsM[1],
    outline: orientedRectangle(centerM, halfExtentsM[0], halfExtentsM[2], yawRad),
  }));

const freeOf = (traffic: readonly TrafficOutline[], { room, floorM: [low, high] }: PutBackPlace): boolean =>
  traffic.every(({ floorM, outline }) =>
    floorM <= low - HALF_STOREY_M || floorM >= high + HALF_STOREY_M || !polygonsOverlap(room, outline));

/**
 * The places where the car can stand now, in the order given, and at last the start: with the traffic as it
 * is, unless that is in the way at the start. Then it is the traffic a little later, once the way is free.
 */
export function* freePlaces(actors: ActorWorldState, places: readonly PutBackPlace[], start: PutBackPlace):
  Generator<{ readonly place: PutBackPlace; readonly actors: ActorWorldState }, void> {
  const looks = Math.round(FREE_FOR_S / (LOOK_STEPS * STEP_S));
  const seen = [outlinesOf(actors)];
  for (let state = actors; seen.length <= looks;) seen.push(outlinesOf(state = goOn(state)));
  for (const place of places) {
    if (seen.every((traffic) => freeOf(traffic, place))) yield { place, actors };
  }

  let from = actors;
  let state = actors;
  let freeLooks = 0;
  for (let waited = 0; waited * LOOK_STEPS * STEP_S < START_WAIT_S + FREE_FOR_S; waited += 1) {
    if (freeOf(outlinesOf(state), start)) freeLooks += 1;
    else freeLooks = 0;
    if (freeLooks > looks) {
      yield { place: start, actors: from };
      return;
    }
    state = goOn(state);
    if (freeLooks === 0) from = state;
  }
  // As at the beginning of a drive.
  yield { place: start, actors: createActorWorld(actors.schedule, actors.rules, { speedScaleAt: actors.speedScaleAt }) };
}
