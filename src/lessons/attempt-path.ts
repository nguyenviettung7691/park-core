import type { AttemptPath, OrientedRegion, SensorId, SensorSnapshot, VehicleProfile, VehicleTelemetry } from '../contracts';
import { sensorMount } from '../sensors/proximity';
import { REST_SPEED_MPS } from './observation';

/*
 * Where the car went in a lesson, for the drawing in the recap (#205). The recorder runs in every physics step, so it
 * writes numbers into a table made once and allocates nothing. The table never grows: when it is full, the moments in
 * it are thinned out and further ones are kept further apart.
 */

/** So many moments are kept at most. */
export const MOST_MOMENTS = 200;
/** The car is looked at five times a second. */
const LOOK_S = 0.2;
/** A moment is kept once the car has rolled this far since the last one. */
const SPACING_M = 0.15;
/** A car this near the last moment is still there. */
const SAME_PLACE_M = 0.02;
/** Standing for less than this is a hesitation, no stop. */
export const STOP_S = 0.5;
/** Closer by less than this is only the car rocking on its springs. */
const CLOSER_M = 0.005;
const TIME_EPSILON_S = 1e-6;
const DEGREE = Math.PI / 180;

export interface PathRecorder {
  /** After every step of the drive. */
  step(telemetry: VehicleTelemetry, sensors: SensorSnapshot | null): void;
  /** The path up to this step. `failedAt` is the x and z of the failure; null after a success. */
  finish(telemetry: VehicleTelemetry, failedAt: readonly [xM: number, zM: number] | null): AttemptPath;
}

export interface PathMoment {
  readonly atS: number;
  readonly xM: number;
  readonly zM: number;
  readonly headingRad: number;
}

/** How the car got to a moment from the one before. */
export type PathWay = 'forward' | 'back' | 'still';

export interface PathStop {
  /** The moment at which the car came to stand. */
  readonly moment: number;
  readonly atS: number;
  readonly forS: number;
}

export interface ReadPath {
  readonly bay: OrientedRegion;
  readonly moments: readonly PathMoment[];
  /** One for each moment; the first is 'still'. */
  readonly ways: readonly PathWay[];
  /** Standing on the way: not the wait before the car first moved, and not where it stood at the end. */
  readonly stops: readonly PathStop[];
  readonly place: { readonly atS: number; readonly xM: number; readonly zM: number } | null;
}

const cm = (metres: number) => Math.round(metres * 100);
const tenths = (value: number) => Math.round(value * 10);

export function createPathRecorder(profile: VehicleProfile, bay: OrientedRegion): PathRecorder {
  const atS = new Float64Array(MOST_MOMENTS);
  const xM = new Float64Array(MOST_MOMENTS);
  const zM = new Float64Array(MOST_MOMENTS);
  const headingRad = new Float64Array(MOST_MOMENTS);
  let count = 0;
  let nextLookS = 0;
  /** Where the car was at the last look, and how far it has rolled since the last moment kept. */
  let lookedX = 0;
  let lookedZ = 0;
  let rolledM = 0;
  /** The car has not left the last moment yet, and until when it was seen there. */
  let there = true;
  let thereUntilS = 0;
  let spacingM = SPACING_M;
  let stopS = STOP_S;

  let seen: SensorSnapshot | null = null;
  let closestM = Infinity;
  let closestBy: SensorId | null = null;
  let closestAtS = 0;
  let closestX = 0;
  let closestZ = 0;
  let closestHeadingRad = 0;

  function write(at: number, timeS: number, x: number, z: number, yawRad: number) {
    atS[at] = timeS;
    xM[at] = x;
    zM[at] = z;
    headingRad[at] = yawRad;
  }
  function keep(timeS: number, x: number, z: number, yawRad: number) {
    write(count, timeS, x, z, yawRad);
    count += 1;
    rolledM = 0;
    there = true;
    thereUntilS = timeS;
  }
  /** The car has left the last moment: if it stood there, keeps when it left as well. */
  function leave() {
    const last = count - 1;
    if (thereUntilS - atS[last]! >= stopS - TIME_EPSILON_S) {
      keep(thereUntilS, xM[last]!, zM[last]!, headingRad[last]!);
    }
  }
  const isStop = (from: number) => from + 1 < count
    && atS[from + 1]! - atS[from]! >= stopS - TIME_EPSILON_S
    && Math.hypot(xM[from + 1]! - xM[from]!, zM[from + 1]! - zM[from]!) < SAME_PLACE_M;

  /** Makes room: leaves out every other moment, and only if that is not enough, the shortest stops as well. */
  function thin() {
    spacingM *= 2;
    for (;;) {
      let kept = 1;
      let leftOut = false;
      let endsStop = isStop(0);
      for (let at = 1; at < count; at++) {
        const startsStop = isStop(at);
        if (startsStop || endsStop || leftOut || at === count - 1) {
          leftOut = false;
          write(kept, atS[at]!, xM[at]!, zM[at]!, headingRad[at]!);
          kept += 1;
        } else leftOut = true;
        endsStop = startsStop;
      }
      count = kept;
      if (count <= MOST_MOMENTS * 3 / 4) return;
      stopS *= 2;
    }
  }

  return {
    step({ simulationTimeS, headingRad: yawRad, totalSpeedMps, pose: { positionM } }, sensors) {
      const x = positionM[0], z = positionM[2];
      if (sensors !== null && sensors !== seen) {
        seen = sensors;
        const { readings } = sensors;
        for (let index = 0; index < readings.length; index++) {
          const { distanceM, id } = readings[index]!;
          if (distanceM === null || distanceM >= closestM - CLOSER_M) continue;
          closestM = distanceM;
          closestBy = id;
          closestAtS = simulationTimeS;
          closestX = x;
          closestZ = z;
          closestHeadingRad = yawRad;
        }
      }
      if (count > 0 && simulationTimeS < nextLookS - TIME_EPSILON_S) return;
      nextLookS = simulationTimeS + LOOK_S;
      if (count === 0) {
        keep(simulationTimeS, x, z, yawRad);
        lookedX = x;
        lookedZ = z;
        return;
      }
      const apartM = Math.hypot(x - xM[count - 1]!, z - zM[count - 1]!);
      const stands = totalSpeedMps < REST_SPEED_MPS;
      rolledM += Math.hypot(x - lookedX, z - lookedZ);
      lookedX = x;
      lookedZ = z;
      if (apartM < SAME_PLACE_M && (there || stands)) {
        rolledM = 0;
        there = true;
        thereUntilS = simulationTimeS;
        return;
      }
      there = false;
      if (rolledM < spacingM && !stands) return;
      // Two moments may be added now, and two more when the drive ends.
      if (count > MOST_MOMENTS - 4) thin();
      leave();
      keep(simulationTimeS, x, z, yawRad);
    },
    finish({ simulationTimeS, headingRad: yawRad, pose: { positionM } }, failedAt) {
      const x = positionM[0], z = positionM[2];
      if (count > 1 && simulationTimeS - atS[count - 1]! < STOP_S
        && Math.hypot(x - xM[count - 1]!, z - zM[count - 1]!) < SAME_PLACE_M) {
        write(count - 1, simulationTimeS, x, z, yawRad);
      } else {
        if (count > 0 && Math.hypot(x - xM[count - 1]!, z - zM[count - 1]!) >= SAME_PLACE_M) leave();
        keep(simulationTimeS, x, z, yawRad);
      }

      const moments: number[] = [];
      const before = [0, 0, 0, 0];
      for (let at = 0; at < count; at++) {
        const now = [tenths(atS[at]!), cm(xM[at]!), cm(zM[at]!), tenths(headingRad[at]! / DEGREE)];
        // `|| 0`: no minus zero, which is saved as a long number.
        now.forEach((value, column) => moments.push(value - before[column]! || 0));
        now.forEach((value, column) => { before[column] = value; });
      }
      let place: readonly number[] | null = null;
      if (failedAt) place = [tenths(simulationTimeS), cm(failedAt[0]) || 0, cm(failedAt[1]) || 0];
      else if (closestBy) {
        const { xM: mountX, zM: mountZ, lookX, lookZ } = sensorMount(profile, closestBy);
        const [placeX, placeZ] = fromCar(
          { xM: closestX, zM: closestZ, headingRad: closestHeadingRad },
          mountX + lookX * closestM, mountZ + lookZ * closestM);
        place = [tenths(closestAtS), cm(placeX) || 0, cm(placeZ) || 0];
      }
      const { centerM, halfWidthM, halfLengthM } = bay;
      return {
        bay: [cm(centerM[0]) || 0, cm(centerM[2]) || 0, cm(halfWidthM), cm(halfLengthM), tenths(bay.headingRad / DEGREE) || 0],
        moments,
        place,
      };
    },
  };
}

/** A point given in the car's own axes (x to its right, z to its back), on the map. */
export function fromCar(
  car: Pick<PathMoment, 'xM' | 'zM' | 'headingRad'>, x: number, z: number,
): readonly [xM: number, zM: number] {
  const cos = Math.cos(car.headingRad), sin = Math.sin(car.headingRad);
  return [car.xM + cos * x + sin * z, car.zM - sin * x + cos * z];
}

/** A point of the map in the car's own axes. */
export function toCar(
  car: Pick<PathMoment, 'xM' | 'zM' | 'headingRad'>, x: number, z: number,
): readonly [xM: number, zM: number] {
  const cos = Math.cos(car.headingRad), sin = Math.sin(car.headingRad);
  const dx = x - car.xM, dz = z - car.zM;
  return [cos * dx - sin * dz, sin * dx + cos * dz];
}

function wayBetween(from: PathMoment, to: PathMoment): PathWay {
  if (Math.hypot(to.xM - from.xM, to.zM - from.zM) < SAME_PLACE_M) return 'still';
  return toCar(to, from.xM, from.zM)[1] > 0 ? 'forward' : 'back';
}

export function readPath(path: AttemptPath): ReadPath {
  const moments: PathMoment[] = [];
  const sum = [0, 0, 0, 0];
  for (let at = 0; at + 3 < path.moments.length; at += 4) {
    for (let column = 0; column < 4; column++) sum[column]! += path.moments[at + column]!;
    moments.push({
      atS: sum[0]! / 10, xM: sum[1]! / 100, zM: sum[2]! / 100, headingRad: sum[3]! / 10 * DEGREE,
    });
  }
  const ways = moments.map((moment, at): PathWay => (at ? wayBetween(moments[at - 1]!, moment) : 'still'));

  const stops: PathStop[] = [];
  let from = 0;
  for (let at = 1; at < moments.length; at++) {
    if (ways[at] === 'still') continue;
    // The car stood from `from` to the moment before this one, and `from` 0 is the start.
    const forS = moments[at - 1]!.atS - moments[from]!.atS;
    if (from > 0 && forS >= STOP_S - TIME_EPSILON_S) stops.push({ moment: from, atS: moments[from]!.atS, forS });
    from = at;
  }

  const [x, z, halfWidth, halfLength, heading] = path.bay as readonly [number, number, number, number, number];
  return {
    bay: {
      centerM: [x / 100, 0, z / 100], halfWidthM: halfWidth / 100, halfLengthM: halfLength / 100,
      headingRad: heading / 10 * DEGREE,
    },
    moments,
    ways,
    stops,
    place: path.place && { atS: path.place[0]! / 10, xM: path.place[1]! / 100, zM: path.place[2]! / 100 },
  };
}
