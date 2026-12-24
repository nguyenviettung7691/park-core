import { expect } from 'vitest';
import type { EnvironmentId, VehicleProfile } from '../../contracts';
import { boxPolygon, DT, poseLearner } from '../actor-schedules-test-utils';
import {
  actorBoxes, actorPoses, createActorWorld, stepActors, type ActorBox, type ActorPose, type LearnerState,
} from '../actors';
import { scheduleForMode } from '../actor-schedules';
import { polygonsOverlap } from '../footprint';

// Shared by the traffic tests of the maps on level ground.

/** A learner standing or, at a signed speed, driving at (x, z). */
export function learnerAtPose(profile: VehicleProfile, x: number, z: number, yawRad: number,
  signedSpeedMps = 0): LearnerState {
  return signedSpeedMps === 0 ? poseLearner(profile, x, z, yawRad)
    : { ...poseLearner(profile, x, z, yawRad), signedSpeedMps, gear: signedSpeedMps > 0 ? 'D' : 'R', parkingBrake: false };
}

export interface TrafficRun {
  /** When each actor got to the end of its route. */
  readonly finishedAtS: ReadonlyMap<string, readonly number[]>;
  /** When each actor was gone after going back to its start. */
  readonly wentBackAtS: ReadonlyMap<string, readonly number[]>;
  /** The longest each actor stood still in one go, and when that ended. */
  readonly longestStop: ReadonlyMap<string, { readonly forS: number; readonly untilS: number }>;
  /** The most actors out at once. */
  readonly peak: number;
}

/**
 * Runs a map's free-drive traffic, failing on any overlap of two actors, contact with the learner, or
 * car that vanishes anywhere but at an end of its route. The learner sees the actors as they stood
 * a step ago. `visit` sees every step.
 */
export function runTraffic(environmentId: EnvironmentId,
  learnerAt: (atS: number, seen: readonly ActorBox[]) => LearnerState, seconds: number, label: string,
  visit?: (atS: number, poses: readonly ActorPose[], learner: LearnerState) => void): TrafficRun {
  const { schedule, rules } = scheduleForMode({ kind: 'sandbox', environmentId });
  let state = createActorWorld(schedule, rules);
  const ids = schedule.entries.map(({ actor }) => actor.id);
  const finishedAtS = new Map<string, number[]>(ids.map((id) => [id, []]));
  const wentBackAtS = new Map<string, number[]>(ids.map((id) => [id, []]));
  const longestStop = new Map(ids.map((id) => [id, { forS: 0, untilS: 0 }]));
  const stoppedS = ids.map(() => 0);
  let peak = 0;
  let boxes: readonly ActorBox[] = [];
  for (let i = 1; i <= Math.round(seconds / DT); i += 1) {
    const atS = i * DT;
    const before = state.cursors;
    const learner = learnerAt(atS, boxes);
    const result = stepActors(state, learner, DT);
    state = result.state;
    if (result.contactId !== null) {
      expect.fail(`${label}: ${result.contactId} touches the learner at ${atS.toFixed(2)} s`);
    }
    boxes = actorBoxes(state);
    peak = Math.max(peak, boxes.length);
    for (let a = 0; a < boxes.length; a += 1) {
      for (let b = a + 1; b < boxes.length; b += 1) {
        const [first, second] = [boxes[a]!, boxes[b]!];
        // Two cars' corners are at most 5.2 m apart from their middles together.
        if (Math.hypot(first.centerM[0] - second.centerM[0], first.centerM[2] - second.centerM[2]) < 6
          && polygonsOverlap(boxPolygon(first), boxPolygon(second))) {
          expect.fail(`${label}: ${first.id} and ${second.id} overlap at ${atS.toFixed(2)} s`);
        }
      }
    }
    state.cursors.forEach((cursor, k) => {
      const id = ids[k]!;
      if (cursor.activeSinceS === null || before[k]!.finished) {
        stoppedS[k] = 0;
        return;
      }
      stoppedS[k] = cursor.speedMps < 0.05 ? stoppedS[k]! + DT : 0;
      if (stoppedS[k]! > longestStop.get(id)!.forS) longestStop.set(id, { forS: stoppedS[k]!, untilS: atS });
      if (!cursor.finished) return;
      const route = state.paths[k]!, path = cursor.detour ?? route;
      const last = path.points.at(-1)!;
      const at = (end: readonly [number, number]) => cursor.distanceM === path.lengthM
        && Math.hypot(last[0] - end[0], last[1] - end[1]) < 1e-9;
      if (at(route.points.at(-1)!)) finishedAtS.get(id)!.push(atS);
      else if (at(route.points[0]!)) wentBackAtS.get(id)!.push(atS);
      else if (schedule.entries[k]!.actor.kind === 'car') expect.fail(`${label}: ${id} vanishes at ${atS.toFixed(2)} s`);
    });
    visit?.(atS, actorPoses(state), learner);
  }
  return { finishedAtS, wentBackAtS, longestStop, peak };
}
