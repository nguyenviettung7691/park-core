import { describe, expect, it } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { GARAGE_CAR_MPS } from '../actor-schedules';
import { DT } from '../actor-schedules-test-utils';
import { actorPoses, stepActors, type LearnerState } from '../actors';
import { carparkRamps } from './carpark';
import {
  A_X, carsAt, DOWN_X, L0, L1, L2, learnerOn, NORTH, pathMAt, SOUTH, tour, tourTimeS, UP_X,
} from './carpark-traffic-test-utils';
import { away } from './traffic-test-utils';
import { casesNow, everyCase } from '../sweep-test-utils';

const vehicles = Object.values(profiles);
const each = vehicles.map((profile) => [profile.id, profile] as const);

describe('car park cars and a learner on a ramp', () => {
  const ramps = [['up to L1', UP_X, L0, NORTH], ['up to the roof', UP_X, L1, NORTH],
    ['down to L1', DOWN_X, L1, SOUTH], ['down to L0', DOWN_X, L0, SOUTH]] as const;
  const tourS = tourTimeS();

  it.each(ramps)('waits behind and in front of a learner stopped on the ramp %s, then goes on', (name, x, baseY, yawRad) => {
    for (const [k, profile] of casesNow([...vehicles.entries()], ([index]) => index === 0)) {
      for (const [facing, turnedRad] of [['along', 0], ['against', Math.PI]] as const) {
        const z = [0, 7][k]!;
        const learner = learnerOn(profile, x, baseY + (carparkRamps.footZ - z) / 8, z, yawRad + turnedRad);
        const label = `${profile.id} ${facing} the ramp ${name}`;
        const placeM = pathMAt(tour, x, z, baseY + (carparkRamps.footZ - z) / 8);
        let state = carsAt(placeM - 20, 0);
        const step = (now: LearnerState, seconds: number, until: () => boolean = () => false) => {
          for (let i = 0; i < seconds / DT && !until(); i += 1) {
            const result = stepActors(state, now, DT);
            state = result.state;
            if (result.contactId !== null) expect.fail(`${label}: contact`);
          }
        };
        step(learner, 40);
        const [car] = state.cursors;
        expect(car!.speedMps, label).toBe(0);
        expect(placeM - car!.distanceM, `${label}: close behind`).toBeLessThan(6.5);
        expect(placeM - car!.distanceM, `${label}: not touching`).toBeGreaterThan(4.5);
        step(away(profile), tourS + 30, () => state.cursors[0]!.finished);
        expect(state.cursors[0]!.finished, `${label}: gone on to the street`).toBe(true);
      }
    }
  }, 60_000);

  it.each(casesNow(each, ([id]) => id === 'cuv'))('waits for a %s driving down the west ramps, against the traffic, until it has backed up again', (_id, profile) => {
    const { headZ, footZ } = carparkRamps;
    let metOnRamp = 0, metBeyond = 0;
    for (const [baseY, topY] of [[L0, L1], [L1, L2]] as const) {
      const heightAt = (z: number) => topY - Math.min(2.8, Math.max(0, (z - headZ) / 8));
      for (const speedMps of casesNow([0.8, 2, 3.5], (mps) => mps === 2)) {
        for (const aheadS of [-6, 0, 6, 12]) {
          const label = `${profile.id} from ${topY} m at ${speedMps} m/s, ${aheadS} s ahead`;
          let state = carsAt(pathMAt(tour, A_X, 0, baseY) - GARAGE_CAR_MPS * aheadS, 50);
          let z = headZ - 4, mps = 0, heldS = 0, backing = false, gone = false;
          for (let i = 0; i < 240 / DT && !state.cursors[0]!.finished; i += 1) {
            const { positionM: [carX, carY, carZ] } = actorPoses(state)[0]!;
            // A driver who stops for a car 9 m ahead, waits 4 s, and backs up the ramp and out of the way.
            const facing = carX < -9 && carZ > z && carZ < z + 9
              && Math.abs(carY - tour.halfExtentsM[1] - heightAt(z)) < 1.4;
            if (backing) mps = Math.max(-1.5, mps - 2 * DT);
            else mps = facing || z > footZ + 5 ? Math.max(0, mps - 5 * DT) : Math.min(speedMps, mps + 2 * DT);
            if (mps === 0 && facing) {
              if (heldS === 0) z < footZ ? metOnRamp += 1 : metBeyond += 1;
              heldS += DT;
              backing = heldS > 4;
            }
            z += mps * DT;
            gone ||= backing && z < headZ - 5;
            const result = stepActors(state, gone ? away(profile) : learnerOn(profile, UP_X, heightAt(z), z, SOUTH, mps), DT);
            state = result.state;
            // The learner backs away from it, so any contact would be the car's doing.
            if (result.contactId !== null) expect.fail(`${label}: ${result.contactId} touches it at z = ${z.toFixed(1)}`);
          }
          expect(gone, `${label}: they met`).toBe(true);
          expect(state.cursors[0]!.finished, `${label}: the tour goes on`).toBe(true);
        }
      }
    }
    expect(metOnRamp, 'on a ramp').toBeGreaterThan(everyCase ? 5 : 1);
    if (everyCase) expect(metBeyond, 'at its foot').toBeGreaterThan(1);
  }, 60_000);
});
