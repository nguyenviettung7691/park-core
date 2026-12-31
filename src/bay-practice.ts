import type { DriveFacts, InputAction, MessageKey, SensorSnapshot, VehicleProfile, VehicleTelemetry } from './contracts';
import type { ColliderBox } from './runtime-types';
import { createFactsTracker, finishFacts, updateFacts, type FactsTracker } from './lessons/attempt';
import { LINEAR_SPEED_LIMIT_MPS, updateParking } from './lessons/parking';
import { NO_PARKING_HINTS, parkingHints, steadyHints, type ParkingHint } from './lessons/parking-hints';
import { containsPoint } from './lessons/region';
import { HALF_STOREY_M, type ActorBox } from './world/actors';
import { orientedRectangle, polygonsOverlap } from './world/footprint';
import { bayTarget, type PracticeBay } from './world/practice-bays';

/*
 * Practising parking in free drive (#204): the learner marks an empty bay nearby, parks by the rules of the
 * lessons and reads the facts once. Nothing is failed, unlocked or saved.
 */

/** A bay can be marked from this near, in plan and on the same floor. */
export const CHOOSE_WITHIN_M = 25;
/** The marked bay is forgotten once the car is this far away, or on another floor: the learner has driven on. */
export const LEFT_BEHIND_M = 40;
/** So many of the nearest bays are offered in turn. */
export const MOST_CHOICES = 6;
/** Another car takes the marked bay by standing in it for this long. */
const TAKEN_S = 2;
/** A car that has moved less than this stands. */
const STANDS_WITHIN_M = 0.05;
/** A car that has moved less than this since the bays were offered goes on through the same ones. */
const SAME_PLACE_M = 0.5;
/** The bays nearby are looked at again this often while the car stands. */
const LOOK_S = 0.25;

/** Where the bay is, seen from the car, clockwise from its nose. */
export const BAY_SIDES = [
  'front', 'front-right', 'right', 'rear-right', 'rear', 'rear-left', 'left', 'front-left',
] as const;
export type BaySide = typeof BAY_SIDES[number];

/** On which side of a car a place is; the points are x and z on the map. */
export function sideSeenFrom(headingRad: number, car: readonly [number, number], place: readonly [number, number]): BaySide {
  // Clockwise from the way the car faces: yaw grows anticlockwise, and 0 faces -z.
  const bearingRad = headingRad - Math.atan2(car[0] - place[0], car[1] - place[1]);
  return BAY_SIDES[((Math.round(bearingRad / (Math.PI / 4)) % 8) + 8) % 8]!;
}

export interface MarkedBayView {
  readonly id: string;
  /** Which of the bays offered when it was marked, from 1. */
  readonly number: number;
  readonly count: number;
  readonly side: BaySide;
  /** To the middle of the bay, in whole metres. */
  readonly distanceM: number;
  /** The middle of the car is in the bay. */
  readonly inside: boolean;
  /** What a press does now: marks another bay, or none. Null while the car drives. */
  readonly press: 'other' | 'none' | null;
}

/** What the driving screen shows. The same object for as long as nothing in it changes. */
export interface BayPracticeView {
  /** How many bays can be marked now; 0 while the car drives. */
  readonly near: number;
  readonly target: MarkedBayView | null;
  /** What is still wrong with how the car stands in the bay. */
  readonly hints: readonly ParkingHint[];
}

export const NO_BAY_PRACTICE: BayPracticeView = { near: 0, target: null, hints: [] };

export interface PracticeStep {
  readonly telemetry: VehicleTelemetry;
  /** Asked only when a bay is marked or may be: most of a drive needs no boxes. */
  readonly traffic: () => readonly ActorBox[];
  readonly actions: readonly InputAction[];
  readonly sensors: SensorSnapshot | null;
  readonly activeAids: DriveFacts['usedAids'];
  readonly curbTouchBegan: boolean;
  readonly nearMissIds: readonly string[];
}

export interface PracticeResult {
  /** The facts once the car is parked; the practice is over then. */
  readonly parked: DriveFacts | null;
  readonly notice: MessageKey | null;
}

export interface BayPractice {
  /** After every step of the drive. */
  step(step: PracticeStep, deltaS: number): PracticeResult;
  view(): BayPracticeView;
  /** The marked bay, to be outlined. */
  bay(): PracticeBay | null;
  /** The car was put back after a contact: the same bay again, with facts from zero. */
  startOver(): void;
}

interface Marked {
  readonly bay: PracticeBay;
  readonly number: number;
  readonly count: number;
  readonly facts: FactsTracker;
  readonly dwellS: number;
}

const NOTHING: PracticeResult = { parked: null, notice: null };

export function createBayPractice({ bays, boxes, profile }: {
  readonly bays: readonly PracticeBay[];
  readonly boxes: readonly ColliderBox[];
  readonly profile: VehicleProfile;
}): BayPractice {
  let marked: Marked | null = null;
  let hints = NO_PARKING_HINTS;
  let taking: { readonly id: string; readonly x: number; readonly z: number; readonly forS: number } | null = null;
  /** The bays offered in turn, and where the car stood then. Kept, because the order of two that are equally far
   *  changes as the car rocks, and one of them would be passed over. */
  let round: { readonly x: number; readonly z: number; readonly bays: readonly PracticeBay[] } | null = null;
  let near = 0;
  let more = false;
  let sinceLookS = Infinity;
  let shown = NO_BAY_PRACTICE;

  const floorOf = (telemetry: VehicleTelemetry) => telemetry.pose.positionM[1] - profile.centerOfMassHeightM;
  const awayM = ({ region: { centerM } }: PracticeBay, { pose: { positionM } }: VehicleTelemetry) =>
    Math.hypot(centerM[0] - positionM[0], centerM[2] - positionM[2]);
  const onFloorOf = ({ region: { centerM } }: PracticeBay, floorM: number) =>
    Math.abs(centerM[1] - floorM) < HALF_STOREY_M;
  const standsIn = ({ region: { centerM, halfWidthM, halfLengthM, headingRad } }: PracticeBay, box: ActorBox) =>
    Math.abs(box.centerM[1] - box.halfExtentsM[1] - centerM[1]) < HALF_STOREY_M
    && polygonsOverlap(orientedRectangle(centerM, halfWidthM, halfLengthM, headingRad),
      orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad));

  const sideOf = ({ region: { centerM } }: PracticeBay, { headingRad, pose: { positionM } }: VehicleTelemetry) =>
    sideSeenFrom(headingRad, [positionM[0], positionM[2]], [centerM[0], centerM[2]]);

  const isFree = (bay: PracticeBay, traffic: readonly ActorBox[]) => !traffic.some((box) => standsIn(bay, box));

  /** The nearest bays that can be marked from here, in order of distance; those straight behind the car last. */
  function choices(telemetry: VehicleTelemetry, traffic: readonly ActorBox[]): readonly PracticeBay[] {
    const floorM = floorOf(telemetry);
    return bays
      .filter((bay) => onFloorOf(bay, floorM) && awayM(bay, telemetry) <= CHOOSE_WITHIN_M
        && !containsPoint(telemetry.pose.positionM, bay.region) && isFree(bay, traffic))
      .sort((a, b) => awayM(a, telemetry) - awayM(b, telemetry))
      .slice(0, MOST_CHOICES)
      .sort((a, b) => Number(sideOf(a, telemetry) === 'rear') - Number(sideOf(b, telemetry) === 'rear'));
  }

  function mark(next: Omit<Marked, 'facts' | 'dwellS'> | null) {
    marked = next && { ...next, facts: createFactsTracker(profile.id), dwellS: 0 };
    hints = NO_PARKING_HINTS;
    taking = null;
  }

  /** What a press leads to: the bay after the marked one, or from another place the nearest that is not marked. */
  function following(telemetry: VehicleTelemetry, traffic: readonly ActorBox[]) {
    const [x, , z] = telemetry.pose.positionM;
    if (marked && round && Math.hypot(x - round.x, z - round.z) < SAME_PLACE_M) {
      let index = round.bays.findIndex(({ id }) => id === marked!.bay.id) + 1;
      while (round.bays[index] && !isFree(round.bays[index]!, traffic)) index++;
      return { round, index };
    }
    const offered = choices(telemetry, traffic);
    return { round: { x, z, bays: offered }, index: marked && offered[0]?.id === marked.bay.id ? 1 : 0 };
  }

  /** One press: the first bay, the one after the marked bay, or none after the last. Returns what to say. */
  function markNext(telemetry: VehicleTelemetry, traffic: readonly ActorBox[]): MessageKey | null {
    if (!(telemetry.totalSpeedMps < LINEAR_SPEED_LIMIT_MPS)) return 'bayStopFirst';
    const next = following(telemetry, traffic);
    const { round: { bays: offered }, index } = next;
    if (offered.length === 0 && !marked) return 'bayNoneNear';
    round = next.round;
    const bay = offered[index];
    mark(bay ? { bay, number: index + 1, count: offered.length } : null);
    return bay ? null : 'bayUnmarked';
  }

  /** Another car has come to stand in the marked bay. One that only drives through, or a person, does not take it. */
  function isTaken(bay: PracticeBay, traffic: readonly ActorBox[], deltaS: number) {
    const box = traffic.find((one) => one.id.startsWith('car-') && standsIn(bay, one));
    if (!box) {
      taking = null;
      return false;
    }
    const [x, , z] = box.centerM;
    taking = taking?.id === box.id && Math.hypot(x - taking.x, z - taking.z) < STANDS_WITHIN_M
      ? { ...taking, forS: taking.forS + deltaS } : { id: box.id, x, z, forS: deltaS };
    return taking.forS >= TAKEN_S - 1e-9;
  }

  function look(telemetry: VehicleTelemetry) {
    const standing = telemetry.totalSpeedMps < LINEAR_SPEED_LIMIT_MPS;
    let target: MarkedBayView | null = null;
    if (marked) {
      const { bay: { id, region }, number, count } = marked;
      target = {
        id, number, count, side: sideOf(marked.bay, telemetry), distanceM: Math.round(awayM(marked.bay, telemetry)),
        inside: containsPoint(telemetry.pose.positionM, region),
        press: standing ? more ? 'other' : 'none' : null,
      };
    }
    const before = shown.target;
    if (shown.near === near && shown.hints === hints.shown && (before === target || (before && target
      && (Object.keys(target) as (keyof MarkedBayView)[]).every((key) => before[key] === target[key])))) return;
    shown = { near, target, hints: hints.shown };
  }

  return {
    step({ telemetry, traffic, actions, sensors, activeAids, curbTouchBegan, nearMissIds }, deltaS) {
      let result = NOTHING;
      if (actions.some(({ type }) => type === 'acknowledge-step')) {
        const notice = markNext(telemetry, traffic());
        if (notice) result = { parked: null, notice };
        sinceLookS = Infinity;
      } else if (marked) {
        const { bay } = marked;
        if (awayM(bay, telemetry) > LEFT_BEHIND_M || !onFloorOf(bay, floorOf(telemetry))) mark(null);
        else if (isTaken(bay, traffic(), deltaS)) {
          mark(null);
          result = { parked: null, notice: 'bayTaken' };
        } else {
          const target = bayTarget(bay, telemetry.headingRad);
          const parking = updateParking(telemetry, profile, target,
            boxes.find(({ id }) => id === bay.curbId) ?? null, marked.dwellS, deltaS);
          marked = {
            ...marked, dwellS: parking.dwellS,
            facts: updateFacts(marked.facts, telemetry, sensors, actions, activeAids, deltaS, curbTouchBegan, nearMissIds),
          };
          hints = steadyHints(hints, parkingHints(parking, telemetry, true), deltaS);
          if (parking.complete) {
            result = { parked: finishFacts(marked.facts), notice: null };
            mark(null);
          }
        }
      }
      if (!(telemetry.totalSpeedMps < LINEAR_SPEED_LIMIT_MPS)) {
        near = 0;
        sinceLookS = Infinity;
      } else if ((sinceLookS += deltaS) >= LOOK_S) {
        sinceLookS = 0;
        const boxesNow = traffic();
        near = choices(telemetry, boxesNow).length;
        const next = following(telemetry, boxesNow);
        more = next.index < next.round.bays.length;
      }
      look(telemetry);
      return result;
    },
    view: () => shown,
    bay: () => marked?.bay ?? null,
    startOver() {
      if (marked) mark({ bay: marked.bay, number: marked.number, count: marked.count });
    },
  };
}
