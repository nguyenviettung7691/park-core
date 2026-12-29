import { expect, it } from 'vitest';
import type { BodyPose, EnvironmentId, VehicleProfile } from '../contracts';
import type { PhysicsSnapshot } from '../runtime-types';
import { vehicleFootprint } from '../vehicle/geometry';
import { profiles } from '../vehicle/profiles';
import { scheduleForMode } from './actor-schedules';
import { boxPolygon, DT } from './actor-schedules-test-utils';
import { actorBoxes, createActorWorld, HALF_STOREY_M, stepActors, type LearnerState } from './actors';
import { collidersForEnvironment } from './colliders';
import { polygonsOverlap } from './footprint';
import { mapLayouts } from './maps';
import { colliderPolygon, inBand, routeSamples, verticalExtent } from './maps/layout-test-utils';
import { boxQuaternion } from './oriented-box';
import { createPassedPlaces, FREE_FOR_S, freePlaces, placeAt, type PutBackPlace } from './put-back';
import { casesNow, everyCase } from './sweep-test-utils';

const SAMPLE_M = 0.05;
const SPEED_MPS = 2.5;
/** The car hits something each time it has come this far along the map's route. */
const CONTACT_EVERY_M = everyCase ? 7 : 14;

/** The poses of a car along the map's route, tilted on its ramps. */
function posesAlong(id: EnvironmentId, profile: VehicleProfile): readonly BodyPose[] {
  const samples = routeSamples(mapLayouts[id].route, SAMPLE_M);
  return samples.map(({ x, y, z, yawRad }, i) => {
    const next = samples[i + 1] ?? samples[i]!, before = samples[i - 1] ?? samples[i]!;
    const alongM = Math.hypot(next.x - before.x, next.z - before.z);
    const pitchRad = alongM > 0 ? Math.atan((next.y - before.y) / alongM) : 0;
    return { positionM: [x, y + profile.centerOfMassHeightM, z], rotation: boxQuaternion(yawRad, pitchRad) };
  });
}

function learnerAt(pose: BodyPose, profile: VehicleProfile, speedMps: number): LearnerState {
  const footprint = vehicleFootprint(pose, profile);
  const [frontLeft, , , rearLeft] = footprint;
  return {
    footprint, headingRad: Math.atan2(rearLeft[0] - frontLeft[0], rearLeft[2] - frontLeft[2]),
    signedSpeedMps: speedMps, gear: speedMps > 0 ? 'D' : 'P', parkingBrake: speedMps === 0, indicator: 'off',
  };
}

const cases = (Object.keys(mapLayouts) as EnvironmentId[]).flatMap((id, i) =>
  Object.values(profiles).map((profile, j) => ({ id, profile, vehicle: profile.id, few: (i + j) % 2 === 0 })));

it.each(casesNow(cases, ({ few }) => few))('puts the $vehicle back clear of the map and the traffic of $id', ({ id, profile }) => {
  const poses = posesAlong(id, profile);
  const solids = collidersForEnvironment(id).filter(({ kind }) => kind !== 'ground')
    .map((box) => ({ box, outline: colliderPolygon(box), extent: verticalExtent(box) }));
  const { schedule, rules } = scheduleForMode({ kind: 'sandbox', environmentId: id });
  let actors = createActorWorld(schedule, rules);
  const passed = createPassedPlaces(collidersForEnvironment(id), profile);
  const start = placeAt(poses[0]!, profile);
  /** When the car last was at each pose. */
  const lastAtS = new Map<BodyPose, number>();
  let timeS = 0, contacts = 0, atStart = 0;
  let nextContactM = CONTACT_EVERY_M;
  let backM = 0, routeM = 0, longestWaitS = 0;

  /** The car stands at a place while the traffic goes on. */
  const expectSafe = (place: PutBackPlace, label: string) => {
    const footprint = vehicleFootprint(place.pose, profile);
    const [low] = place.floorM;
    for (const { box, outline, extent } of solids) {
      if (inBand(extent, low, profile.bodySizeM[1]) && polygonsOverlap(footprint, outline)) expect.fail(`${label} touches ${box.id}`);
    }
    for (let s = 0; s < 12; s += DT) {
      const step = stepActors(actors, learnerAt(place.pose, profile, 0), DT);
      actors = step.state;
      if (step.contactId !== null) expect.fail(`${label}: ${step.contactId} touches it after ${s.toFixed(2)} s`);
      if (s > FREE_FOR_S) continue;
      for (const box of actorBoxes(actors)) {
        const floorM = box.centerM[1] - box.halfExtentsM[1];
        if (Math.abs(floorM - low) < HALF_STOREY_M && polygonsOverlap(boxPolygon(box), footprint)) {
          expect.fail(`${label} is in the way of ${box.id} after ${s.toFixed(2)} s`);
        }
      }
    }
    timeS += 12;
  };

  for (let k = 0; k < poses.length; k = Math.floor(routeM / SAMPLE_M + 1e-6)) {
    const pose = poses[k]!;
    passed.pass({ telemetry: { pose, simulationTimeS: timeS } } as PhysicsSnapshot, true);
    lastAtS.set(pose, timeS);
    const step = stepActors(actors, learnerAt(pose, profile, SPEED_MPS), DT);
    actors = step.state;
    timeS += DT;
    if (step.contactId === null && routeM < nextContactM) {
      routeM += SPEED_MPS * DT;
      continue;
    }
    if (routeM >= nextContactM) nextContactM += CONTACT_EVERY_M;
    contacts += 1;
    expect(contacts, `${id}: contacts`).toBeLessThan(300);
    const chosen = freePlaces(actors, passed.before({ pose, simulationTimeS: timeS }), start).next().value!;
    const label = `${id}, contact ${contacts} at ${routeM.toFixed(1)} m`;
    if (chosen.place === start) {
      atStart += 1;
      // The traffic goes on for a while if it has to, but it does not begin again.
      expect(chosen.actors.timeS, label).toBeGreaterThanOrEqual(actors.timeS);
      longestWaitS = Math.max(longestWaitS, chosen.actors.timeS - actors.timeS);
      routeM = 0;
    } else {
      const { pose: back } = chosen.place;
      expect(chosen.actors, label).toBe(actors);
      expect(timeS - lastAtS.get(back)!, label).toBeGreaterThan(2.9);
      expect(Math.hypot(...back.positionM.map((m, axis) => m - pose.positionM[axis]!)), label).toBeGreaterThanOrEqual(5);
      const backAtM = poses.indexOf(back) * SAMPLE_M;
      backM += routeM - backAtM;
      routeM = backAtM;
      passed.backAt(chosen.place);
    }
    actors = chosen.actors;
    expectSafe(chosen.place, label);
  }
  expect(contacts).toBeGreaterThanOrEqual(3);
  // On the long maps nearly every contact leads to somewhere near; a street of 50 m is soon full of cars.
  expect(atStart / contacts, `${id}: ${atStart} of ${contacts} contacts lead to the start`)
    .toBeLessThanOrEqual(poses.length * SAMPLE_M > 100 ? 0.15 : 0.5);
  if (process.env.PUT_BACK_REPORT) console.log(id, profile.id, contacts, 'contacts', atStart, 'at start', (backM / (contacts - atStart)).toFixed(1), 'm back', longestWaitS.toFixed(1), 's wait');
});
