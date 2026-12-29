import { describe, expect, it } from 'vitest';
import type { BodyPose, GroundPoint, VehicleProfile } from '../contracts';
import type { ColliderBox, PhysicsSnapshot } from '../runtime-types';
import { profiles } from '../vehicle/profiles';
import { car as npcCar, waitDetour } from './actor-schedules';
import { actorBoxes, createActorWorld, stepActors, type ActorWorldState } from './actors';
import { boxPolygon, DT } from './actor-schedules-test-utils';
import { polygonsOverlap } from './footprint';
import { away } from './maps/traffic-test-utils';
import {
  createPassedPlaces, freePlaces, MAX_PLACES, placeAt, type PassedPlaces, type PutBackPlace,
} from './put-back';

const car = profiles.sedan;

/** A car standing or passing at (x, z) on a floor `y` high, facing -Z unless turned. */
const poseAt = (x: number, z: number, y = 0, yawRad = 0, profile: VehicleProfile = car): BodyPose => ({
  positionM: [x, y + profile.centerOfMassHeightM, z],
  rotation: [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)],
});

const snapshotAt = (pose: BodyPose, simulationTimeS: number) =>
  ({ telemetry: { pose, simulationTimeS } }) as PhysicsSnapshot;

const box = (id: string, kind: ColliderBox['kind'], x: number, z: number, hx: number, hz: number, topY: number): ColliderBox =>
  ({ id, kind, centerM: [x, topY / 2, z], halfExtentsM: [hx, topY / 2, hz], yawRad: 0 });

/** Drives straight on, towards -Z, from z = `fromZ` to `toZ`; returns the time and pose it ends at. */
function drive(places: PassedPlaces, fromZ: number, toZ: number, speedMps: number, fromS = 0, x = 0) {
  const steps = Math.round((fromZ - toZ) / speedMps / DT);
  let last = snapshotAt(poseAt(x, fromZ), fromS);
  for (let i = 0; i <= steps; i += 1) {
    last = snapshotAt(poseAt(x, fromZ - i * DT * speedMps), fromS + i * DT);
    places.pass(last, true);
  }
  return last;
}
const zOf = ({ pose }: PutBackPlace) => pose.positionM[2];

describe('the places a car has passed', () => {
  it('gives the latest first, from at least 5 m and 3 s before the stop', () => {
    const slow = createPassedPlaces([], car);
    const atWalkingPace = slow.before(drive(slow, 40, 0, 1).telemetry);
    expect(zOf(atWalkingPace[0]!)).toBeGreaterThanOrEqual(5);
    expect(zOf(atWalkingPace[0]!)).toBeLessThan(6.1);
    expect(atWalkingPace.map(zOf)).toEqual([...atWalkingPace.map(zOf)].sort((a, b) => a - b));

    const fast = createPassedPlaces([], car);
    const atFourMetresASecond = fast.before(drive(fast, 40, 0, 4).telemetry);
    expect(zOf(atFourMetresASecond[0]!)).toBeGreaterThanOrEqual(12);
    expect(zOf(atFourMetresASecond[0]!)).toBeLessThan(13.1);
  });

  it('remembers nothing new while the car stands, however long', () => {
    const places = createPassedPlaces([], car);
    const { telemetry } = drive(places, 10, 0, 2);
    const known = places.before({ ...telemetry, simulationTimeS: 1000 }).length;
    for (let i = 0; i < 1200; i += 1) places.pass(snapshotAt(telemetry.pose, 20 + i * DT), true);
    expect(places.before({ ...telemetry, simulationTimeS: 1000 })).toHaveLength(known);
  });

  it('knows no place at the beginning of a drive', () => {
    const places = createPassedPlaces([], car);
    expect(places.before(drive(places, 4, 0, 1).telemetry)).toEqual([]);
  });

  it('keeps the last places of a long drive only', () => {
    const places = createPassedPlaces([], car);
    const { telemetry } = drive(places, 400, 0, 4);
    const known = places.before(telemetry);
    expect(known.length).toBeLessThanOrEqual(MAX_PLACES);
    expect(known.length).toBeGreaterThan(MAX_PLACES - 20);
    expect(zOf(known.at(-1)!)).toBeLessThan(100);
  });

  it.each([
    // The mirrors reach 1.02 m to the side, the body 2.3 m or so to the front and rear.
    ['a wall 0.1 m beside the mirror', box('wall', 'obstacle', 1.17, 20, 0.05, 1, 2), 20],
    ['a kerb under the wheels', box('kerb', 'curb', 1, 20, 0.3, 1, 0.12), 20],
    ['a wheel stop', box('stop', 'wheel-stop', 0, 20, 0.9, 0.08, 0.1), 20],
  ] as const)('leaves out where the car was too near %s', (_, solid, z) => {
    const places = createPassedPlaces([solid], car);
    const known = places.before(drive(places, 60, 0, 1).telemetry).map(zOf);
    expect(known.filter((at) => Math.abs(at - z) < 3)).toEqual([]);
    expect(known.some((at) => at > z + 3) && known.some((at) => at < z - 3)).toBe(true);
  });

  it('does not mind what is on another deck, or a wall it had room beside', () => {
    const above: ColliderBox = { ...box('above', 'obstacle', 0, 20, 1, 1, 2), centerM: [0, 3.5, 20] };
    const below: ColliderBox = { ...box('below', 'obstacle', 0, 20, 1, 1, 2), centerM: [0, -1.1, 20] };
    const beside = box('beside', 'obstacle', 1.3, 20, 0.05, 1, 2);
    const places = createPassedPlaces([above, below, beside], car);
    const known = places.before(drive(places, 60, 0, 1).telemetry).map(zOf);
    expect(known.filter((at) => Math.abs(at - 20) < 3).length).toBeGreaterThanOrEqual(5);
  });

  it('leaves out where a wheel was off the ground', () => {
    const places = createPassedPlaces([], car);
    for (let i = 0; i <= 40 / DT; i += 1) {
      const z = 40 - i * DT;
      places.pass(snapshotAt(poseAt(0, z), i * DT), z < 15 || z > 20);
    }
    const known = places.before(snapshotAt(poseAt(0, 0), 40).telemetry).map(zOf);
    expect(known.filter((z) => z >= 15 && z <= 20)).toEqual([]);
    expect(known.length).toBeGreaterThan(20);
  });

  it('goes further back after a second contact right after the first', () => {
    const places = createPassedPlaces([], car);
    let stop = drive(places, 60, 0, 2);
    let used = Infinity;
    const seen: number[] = [];
    for (let i = 0; i < 8; i += 1) {
      const place = places.before(stop.telemetry)[0]!;
      seen.push(zOf(place));
      if (i > 0) expect(zOf(place)).toBeGreaterThan(used);
      used = zOf(place);
      places.backAt(place);
      // It is hit again 2 m further on.
      stop = drive(places, used, used - 2, 2, stop.telemetry.simulationTimeS);
    }
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('forgets what came after the place the car went back to', () => {
    const places = createPassedPlaces([], car);
    const stop = drive(places, 60, 0, 2);
    const back = places.before(stop.telemetry)[4]!;
    places.backAt(back);
    const known = places.before(stop.telemetry).map(zOf);
    expect(Math.min(...known)).toBeGreaterThan(zOf(back));
  });
});

/** A world with one car that sets out along `path` at the start of the run. */
function oneCar(path: readonly GroundPoint[], options: Parameters<typeof npcCar>[4] = {}): ActorWorldState {
  const actor = npcCar('npc', path, 4, waitDetour, options);
  const world = createActorWorld({ kind: 'ambient', entries: [{ actor, startS: 0, periodS: 1000 }] }, 'realistic');
  return stepActors(world, away(car), DT).state;
}
const first = (actors: ActorWorldState, places: readonly PutBackPlace[], start: PutBackPlace) =>
  freePlaces(actors, places, start).next().value!;
const at = (x: number, z: number, y = 0) => placeAt(poseAt(x, z, y), car);

describe('the place that is free of traffic', () => {
  const start = at(50, 0);
  // Along -Z on the line x = 0, from z = 0.
  const northbound = [[0, 0], [0, -60]] as const;

  it('is the latest one while nobody comes', () => {
    const actors = oneCar(northbound);
    const places = [at(8, -10), at(8, -12)];
    const chosen = first(actors, places, start);
    expect(chosen.place).toBe(places[0]);
    expect(chosen.actors).toBe(actors);
  });

  it('is not where a car stands now', () => {
    expect(first(oneCar(northbound), [at(0, -1), at(8, -1)], start).place.pose.positionM[0]).toBe(8);
  });

  it('is not in the way of a car that comes within the next seconds', () => {
    // At 4 m/s the car's nose is 14 m further on after 3 s or so.
    expect(first(oneCar(northbound), [at(0, -12), at(8, -12)], start).place.pose.positionM[0]).toBe(8);
  });

  it('may be further along the road than the car gets in that time', () => {
    const place = at(0, -45);
    expect(first(oneCar(northbound), [place, at(8, -12)], start).place).toBe(place);
  });

  it('may be under or over a car on another deck', () => {
    const place = at(0, -10, 0);
    expect(first(oneCar(northbound, { floorY: 2.8 }), [place], start).place).toBe(place);
    const above = at(0, -10, 2.8);
    expect(first(oneCar(northbound), [above], start).place).toBe(above);
  });

  it('is the start when no place is free or known, and the traffic stays as it is', () => {
    const actors = oneCar(northbound);
    for (const places of [[], [at(0, -5), at(0, -10)]]) {
      const chosen = first(actors, places, start);
      expect(chosen.place).toBe(start);
      expect(chosen.actors).toBe(actors);
    }
  });

  it('is the start once the traffic there has gone by', () => {
    const inTheWay = at(0, -12);
    const actors = oneCar(northbound);
    const chosen = first(actors, [], inTheWay);
    expect(chosen.place).toBe(inTheWay);
    expect(chosen.actors.timeS).toBeGreaterThan(actors.timeS);
    // The car is past it, and no further than it has to be.
    const [npc] = actorBoxes(chosen.actors);
    expect(polygonsOverlap(boxPolygon(npc!), inTheWay.room)).toBe(false);
    expect(npc!.centerM[2]).toBeLessThan(-14);
    expect(npc!.centerM[2]).toBeGreaterThan(-20);
  });

  it('is the start with the traffic from its beginning when that never clears', () => {
    const roundAndRound = oneCar([[0, 0], [0, -3], [2, -3], [2, 0], [0, 0]], { circuit: true });
    const inTheMiddle = at(1, -1.5);
    const chosen = first(roundAndRound, [], inTheMiddle);
    expect(chosen.place).toBe(inTheMiddle);
    expect(chosen.actors.timeS).toBe(0);
  });

  it('comes with the next ones to try, the start last', () => {
    const places = [at(8, -10), at(8, -12)];
    expect([...freePlaces(oneCar(northbound), places, start)].map(({ place }) => place)).toEqual([...places, start]);
  });
});
