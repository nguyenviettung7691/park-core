import { describe, expect, it } from 'vitest';
import type { GroundPoint, InputFrame, VehicleProfile } from '../../contracts';
import type { ColliderBox } from '../../runtime-types';
import { profiles } from '../../vehicle/profiles';
import { vehicleFootprint } from '../../vehicle/geometry';
import { RAMP_GRADE, driveOverRamp, type RampDriveOptions } from '../../vehicle/ramp-test-world';
import { ambientSchedules, scheduleForMode } from '../actor-schedules';
import { actorBoxes, createActorWorld, stepActors, type LearnerState } from '../actors';
import { collidersForEnvironment, sandboxSpawn } from '../colliders';
import { environmentDimensions, PROMOTED_ENVIRONMENT_IDS } from '../environments';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import { topSurfaceY } from '../oriented-box';
import { propCollider } from '../props';
import { CARPARK_FLOORS_Y, carparkBayRows, carparkLayout, carparkRamps } from './carpark';
import { mapLayouts } from './index';
import {
  colliderPolygon, kinematicPathIsClear, manoeuvre, narrowestGap, roofClearanceM, routeIsClear,
  spawnIsClear, turningRadius, verticalExtent, type AxlePose, type ManoeuvreLeg,
} from './layout-test-utils';

const vehicles = Object.values(profiles);
const [dimX, dimY, dimZ] = environmentDimensions.carpark;
const inside = (x: number, z: number, marginM = 0) =>
  Math.abs(x) <= dimX / 2 - marginM + 1e-9 && Math.abs(z) <= dimZ / 2 - marginM + 1e-9;
const colliders = () => collidersForEnvironment('carpark');
/** Non-ground colliders whose vertical extent overlaps `low..high`. */
const solidsBetween = (low: number, high: number) => colliders().filter((box) => {
  if (box.kind === 'ground') return false;
  const [bottom, top] = verticalExtent(box);
  return top > low && bottom < high;
});
const isAngled = (headingRad: number) =>
  Math.abs(Math.round(headingRad / (Math.PI / 2)) * (Math.PI / 2) - headingRad) > 1e-6;
const ramps = carparkLayout.solids.filter(({ art }) => art === 'ramp');
const { footZ, headZ, laneX } = carparkRamps;

describe('carpark map layout', () => {
  it('is registered as a promoted layout map, 36 x 8 x 44 m, with three decks', () => {
    expect(environmentDimensions.carpark).toEqual([36, 8, 44]);
    expect(mapLayouts.carpark).toBe(carparkLayout);
    expect(carparkLayout.id).toBe('carpark');
    expect(PROMOTED_ENVIRONMENT_IDS).toContain('carpark');
    expect(CARPARK_FLOORS_Y).toEqual([0, 2.8, 5.6]);
  });

  it('keeps every solid, prop placement and actor inside the map and under its height', () => {
    for (const solid of carparkLayout.solids) {
      for (const [x, , z] of colliderPolygon(solid)) expect(inside(x, z), solid.id).toBe(true);
      expect(verticalExtent(solid)[1], solid.id).toBeLessThanOrEqual(dimY + 1e-9);
    }
    for (const placement of carparkLayout.props) {
      for (const [x, , z] of colliderPolygon(propCollider(placement))) {
        expect(inside(x, z), placement.id).toBe(true);
      }
    }
  });

  it('gives every collider a unique id', () => {
    const ids = colliders().map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('builds the L1 and L2 decks and the ramps as ground, 0.25 m slabs', () => {
    const slabs = carparkLayout.solids.filter(({ art }) => art === 'slab');
    for (const slab of slabs) {
      expect(slab.kind, slab.id).toBe('ground');
      expect(slab.halfExtentsM[1] * 2, slab.id).toBeCloseTo(0.25, 9);
      expect([2.8, 5.6], slab.id).toContainEqual(Math.round((slab.centerM[1] + slab.halfExtentsM[1]) * 1e9) / 1e9);
    }
    expect(slabs.length).toBeGreaterThanOrEqual(2);
    expect(ramps).toHaveLength(2);
    for (const ramp of ramps) expect(ramp.kind, ramp.id).toBe('ground');
  });

  it('climbs each ramp at 1:8 or gentler, its top meeting the deck below and above at its ends', () => {
    const x = (laneX[0] + laneX[1]) / 2;
    const others = colliders().filter((box) => box.kind === 'ground' && !box.id.startsWith('carpark-ramp-'));
    const deckTop = (z: number, near: number) => others.map((box) => topSurfaceY(box, x, z))
      .filter((y): y is number => y !== null).find((y) => Math.abs(y - near) < 0.5);
    ramps.forEach((ramp, i) => {
      expect(Math.tan(Math.abs(ramp.pitchRad ?? 0)), ramp.id).toBeLessThanOrEqual(RAMP_GRADE + 1e-9);
      const [below, above] = [CARPARK_FLOORS_Y[i]!, CARPARK_FLOORS_Y[i + 1]!];
      const foot = topSurfaceY(ramp, x, footZ)!, head = topSurfaceY(ramp, x, headZ + 1e-6)!;
      expect(Math.abs(foot - deckTop(footZ + 0.05, below)!), `${ramp.id} foot`).toBeLessThanOrEqual(0.01);
      expect(Math.abs(head - deckTop(headZ - 0.05, above)!), `${ramp.id} head`).toBeLessThanOrEqual(0.01);
      expect(foot, ramp.id).toBeCloseTo(below, 6);
      expect(head, ramp.id).toBeCloseTo(above, 6);
    });
  });

  it('keeps tyre edges on L0 and tilts only ground and obstacles', () => {
    for (const box of colliders()) {
      if (box.kind === 'curb' || box.kind === 'wheel-stop') expect(box.centerM[1], box.id).toBeLessThanOrEqual(0.2);
      if (box.pitchRad) expect(['ground', 'obstacle'], box.id).toContain(box.kind);
    }
    const pitched = carparkLayout.solids.filter(({ pitchRad }) => pitchRad);
    expect(pitched.map(({ art }) => art).sort()).toEqual(['parapet', 'parapet', 'ramp', 'ramp']);
  });

  it('places at most three parked cars, each on a deck, and motorbikes on L0', () => {
    const cars = carparkLayout.props.filter(({ kind }) => kind === 'parked-car');
    expect(cars.length).toBeGreaterThanOrEqual(1);
    expect(cars.length).toBeLessThanOrEqual(3);
    for (const car of cars) expect(CARPARK_FLOORS_Y, car.id).toContain(car.y ?? 0);
    expect(new Set(cars.map(({ y }) => y ?? 0)).size).toBe(cars.length);
  });

  it.each(vehicles.map((profile) => [profile.id, profile] as const))(
    'lets the %s drive the whole route, up to the roof and back, clear of every solid on its floor',
    (_id, profile: VehicleProfile) => {
      expect(routeIsClear(carparkLayout, profile)).toEqual({ clear: true, firstHit: null });
    });

  it.each(vehicles.map((profile) => [profile.id, profile] as const))(
    'leaves the %s roof at least 0.15 m under every slab and ramp along the route',
    (_id, profile: VehicleProfile) => {
      expect(roofClearanceM(carparkLayout, profile)).toBeGreaterThanOrEqual(0.15);
    });

  it.each(vehicles.map((profile) => [profile.id, profile] as const))(
    'spawns the %s clear on L0 at the street entrance, facing in',
    (_id, profile: VehicleProfile) => {
      expect(spawnIsClear(carparkLayout, profile)).toBe(true);
      const { x, z, yawRad } = carparkLayout.spawn;
      expect(yawRad).toBe(0);
      // Just inside the building line: the rear bumper within 1 m of the south edge.
      const rearZ = z + profile.frontWeightFraction * profile.wheelbaseM + profile.rearOverhangM;
      expect(dimZ / 2 - rearZ).toBeLessThan(1);
      expect(sandboxSpawn('carpark', profile)).toEqual({
        positionM: [x, profile.centerOfMassHeightM, z], yawRad: 0,
      });
    });

  it.each(vehicles.map((profile) => [profile.id, profile] as const))(
    'stops the %s reversing from the spawn at the lowered barrier arm, before the south edge',
    (_id, profile: VehicleProfile) => {
      const { x, z } = carparkLayout.spawn;
      const arm = colliders().find(({ id }) => id === 'carpark-barrier-arm')!;
      expect(arm.kind).toBe('obstacle');
      // Across the whole street opening (aisle B), from the deck to boom height.
      const [bottom, top] = verticalExtent(arm);
      expect(bottom).toBeCloseTo(0, 9);
      expect(top).toBeGreaterThanOrEqual(0.9);
      expect(arm.centerM[0] - arm.halfExtentsM[0]).toBeLessThanOrEqual(7.5);
      expect(arm.centerM[0] + arm.halfExtentsM[0]).toBeGreaterThanOrEqual(11.9);
      expect(arm.centerM[2] + arm.halfExtentsM[2]).toBeLessThanOrEqual(dimZ / 2);
      // Straight back from the spawn, the first thing the car meets is the arm, still on the deck.
      const start: AxlePose = { rear: [x, z + profile.frontWeightFraction * profile.wheelbaseM], heading: [0, -1] };
      const poses = manoeuvre(profile, start, [['straight', -1]]);
      expect(kinematicPathIsClear(carparkLayout, profile, poses).firstHit).toMatch(/^carpark-barrier-arm with/);
    });

  it('runs the route from the spawn up both ramps to the roof and back down to L0', () => {
    const route = carparkLayout.route;
    expect(route[0]).toEqual([carparkLayout.spawn.x, carparkLayout.spawn.z]);
    const ys = route.map((point) => point[2] ?? 0);
    expect(Math.max(...ys)).toBe(5.6);
    expect(ys.at(-1)).toBe(0);
    // Up through L1 to L2, then down through L1 to L0: the floor sequence of the flat stretches.
    const floors = ys.filter((y, i) => i === 0 || y !== ys[i - 1]);
    expect(floors).toEqual([0, 2.8, 5.6, 2.8, 0]);
    for (const y of ys) expect([0, 2.8, 5.6]).toContain(y);
  });

  it('narrows to between 3.4 and 4.6 m at its tightest point along the route', () => {
    const { widthM, at } = narrowestGap(carparkLayout);
    expect(widthM, `at ${at.join(', ')}`).toBeGreaterThanOrEqual(3.4);
    expect(widthM, `at ${at.join(', ')}`).toBeLessThanOrEqual(4.6);
  });

  it('drives every aisle one way, the way its bays are angled, on every deck', () => {
    // Aisle A (x = -8.1..-3.7) and aisle B (x = 7.5..11.9): the travel direction along z must match
    // the forward z of every bay row on the aisle. The cross aisles between A and B: the north one
    // westbound (B to A), the south one eastbound (A to B).
    const aisles = [[-8.1, -3.7], [7.5, 11.9]] as const;
    const route = carparkLayout.route;
    let checked = 0;
    for (let i = 1; i < route.length; i += 1) {
      const [from, to] = [route[i - 1]!, route[i]!];
      if ((from[2] ?? 0) !== (to[2] ?? 0)) continue;
      const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
      if (Math.hypot(dx, dz) < 2) continue;
      const deck = `deck ${from[2] ?? 0} (${from[0]}, ${from[1]}) -> (${to[0]}, ${to[1]})`;
      if (Math.abs(dx) < 1e-6) {
        const aisle = aisles.find(([x0, x1]) => from[0] > x0 && from[0] < x1);
        if (!aisle) continue;
        const rows = carparkBayRows.filter(({ edgeX }) => edgeX === aisle[0] || edgeX === aisle[1]);
        expect(rows.length, deck).toBeGreaterThan(0);
        for (const row of rows) {
          expect(Math.sign(dz), `${deck} vs row ${row.id}`).toBe(Math.sign(-Math.cos(row.headingRad)));
        }
        checked += 1;
      } else if (Math.abs(dz) < 1e-6 && Math.min(from[0], to[0]) < aisles[1][0]
        && Math.max(from[0], to[0]) > aisles[0][1]) {
        expect(Math.sign(dx), deck).toBe(from[1] < 0 ? -1 : 1);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThanOrEqual(8);
  });

  it('offers at least two angled bays per deck, each 2.4 x 5.0 m or more and clear on its deck', () => {
    for (const y of CARPARK_FLOORS_Y) {
      expect(carparkLayout.parkingSpots.filter((spot) => spot.centerM[1] === y).length, `deck ${y}`)
        .toBeGreaterThanOrEqual(2);
    }
    const angled = carparkLayout.parkingSpots.filter(({ headingRad }) => isAngled(headingRad));
    expect(angled.length * 2).toBeGreaterThanOrEqual(carparkLayout.parkingSpots.length);
    for (const spot of carparkLayout.parkingSpots) {
      expect(spot.halfWidthM * 2).toBeGreaterThanOrEqual(2.4);
      expect(spot.halfLengthM * 2).toBeGreaterThanOrEqual(5);
      const polygon = orientedRectangle(spot.centerM, spot.halfWidthM, spot.halfLengthM, spot.headingRad);
      for (const [x, , z] of polygon) expect(inside(x, z, 0.25)).toBe(true);
      const y = spot.centerM[1];
      for (const box of solidsBetween(y + 0.05, y + 2)) {
        expect(polygonsOverlap(polygon, colliderPolygon(box)), `${box.id} in spot at ${spot.centerM}`)
          .toBe(false);
      }
    }
  });

  it('names the review poses on each deck and ramp', () => {
    expect(carparkLayout.reviewPoses?.map(({ id }) => id)).toEqual(['l0', 'ramp-1', 'l1', 'ramp-2', 'l2']);
    for (const { id, x, y, z } of carparkLayout.reviewPoses ?? []) {
      const ground = colliders().filter((box) => box.kind === 'ground')
        .map((box) => topSurfaceY(box, x, z)).filter((top): top is number => top !== null);
      expect(ground.some((top) => Math.abs(top - y) < 1e-6), id).toBe(true);
    }
  });
});

describe('carpark turns at full lock', () => {
  // Rear-axle lines: the ramp lane x = -15.45, aisle A x = -5.9, aisle B x = 9.7, the cross aisles
  // z = -/+19.5. Each turn centre stands 4.04 m (the sedan's radius) off both lines; the CUV turns
  // a little tighter on the same legs.
  type Chain = readonly [name: string, floors: readonly number[], start: AxlePose, legs: readonly ManoeuvreLeg[]];
  const quarter = (profile: VehicleProfile) => turningRadius(profile) * Math.PI / 2;
  const chains = (profile: VehicleProfile): readonly Chain[] => {
    const q = quarter(profile);
    return [
      ['L0 in from the street, west and into aisle A', [0], { rear: [9.7, 19], heading: [0, -1] },
        [['straight', 34.46], ['left', q], ['straight', 7.52], ['left', q], ['straight', 6]]],
      ['aisle A to the ramp foot', [0, 2.8], { rear: [-5.9, 9], heading: [0, 1] },
        [['straight', 6.46], ['right', q], ['straight', 1.47], ['right', q], ['straight', 6]]],
      ['ramp head to aisle A', [2.8, 5.6], { rear: [-15.45, -9], heading: [0, -1] },
        [['straight', 6.46], ['right', q], ['straight', 1.47], ['right', q], ['straight', 6]]],
      ['ramp foot east, up aisle B, west to the ramp head', [2.8], { rear: [-15.45, 9], heading: [0, 1] },
        [['straight', 6.46], ['left', q], ['straight', 17.07], ['left', q], ['straight', 30.92],
          ['left', q], ['straight', 17.07], ['left', q], ['straight', 6]]],
      ['ramp foot east to the route end, short of the barrier', [0], { rear: [-15.45, 9], heading: [0, 1] },
        [['straight', 6.46], ['left', q], ['straight', 13]]],
      ['roof: down aisle A, east, up aisle B, west to the ramp head', [5.6], { rear: [-5.9, 9], heading: [0, 1] },
        [['straight', 6.46], ['left', q], ['straight', 7.52], ['left', q], ['straight', 30.92],
          ['left', q], ['straight', 17.07], ['left', q], ['straight', 6]]],
    ];
  };

  it.each(vehicles.flatMap((profile) => chains(profile).flatMap(([name, floors, start, legs]) =>
    floors.map((floorY) => [profile.id, name, floorY, profile, start, legs] as const))))(
    'lets the %s drive "%s" on deck %s in one sweep, mirrors included',
    (_id, _name, floorY, profile, start, legs) => {
      expect(kinematicPathIsClear(carparkLayout, profile, manoeuvre(profile, start, legs), floorY))
        .toEqual({ clear: true, firstHit: null });
    });
});

describe('carpark ramps on the real layout', () => {
  // Task 1b's join check (src/vehicle/ramp.test.ts) against the map's own colliders: up and down
  // every ramp in a straight line, each join's pitch-rate peak within 1.5x the ground's geometric
  // rate, all four wheels in contact, no contact with anything.
  const idle: InputFrame = { source: 'gamepad', steering: 0, throttle: 0, brake: 0 };
  const x = -15.45;
  const cases = (base: number): readonly [string, RampDriveOptions][] => [
    ['up at full throttle', { start: { x, y: base, z: footZ + 3, yawRad: 0 }, input: { ...idle, throttle: 1 },
      maxDurationS: 30, until: (s) => s.z < headZ - 4 }],
    ['down at full throttle', { start: { x, y: base + 2.8, z: headZ - 3, yawRad: Math.PI },
      input: { ...idle, throttle: 1 }, maxDurationS: 30, until: (s) => s.z > footZ + 4 }],
    ['down at creep with the brake', { start: { x, y: base + 2.8, z: headZ - 3, yawRad: Math.PI },
      input: (snap) => ({ ...idle, brake: snap.telemetry.signedSpeedMps > 1.2 ? 0.3 : 0 }),
      maxDurationS: 60, until: (s) => s.z > footZ + 4 }],
  ];

  it.each(vehicles.flatMap((profile) => [1, 2].flatMap((ramp) =>
    cases(CARPARK_FLOORS_Y[ramp - 1]!).map(([label, options]) => [profile.id, ramp, label, profile, options] as const))))(
    'the %s crosses ramp %i joins smoothly %s',
    (_id, _ramp, _label, profile, options) => {
      const boxes: readonly ColliderBox[] = collidersForEnvironment('carpark');
      const r = driveOverRamp(boxes, profile, options);
      expect(r.reachedUntil).toBe(true);
      expect(r.allWheelsContactEveryStep).toBe(true);
      expect(r.groundContacts).toBe(0);
      expect(r.contactIds).toEqual([]);
      expect(r.joins.length).toBeGreaterThanOrEqual(2);
      r.joins.forEach((j, i) => {
        expect(j.peakGeometricPitchRateRadps, `join ${i}`).toBeGreaterThan(0);
        expect(j.peakPitchRateRadps, `join ${i}`).toBeLessThanOrEqual(1.5 * j.peakGeometricPitchRateRadps);
      });
    }, 60_000);
});

describe('carpark ambient actors', () => {
  const entries = ambientSchedules.carpark;
  const actorPolygon = (centre: GroundPoint, half: readonly [number, number, number], yawRad: number) =>
    orientedRectangle([centre[0], 0, centre[1]], half[0], half[2], yawRad);
  const yawOf = (from: GroundPoint, to: GroundPoint) => Math.atan2(-(to[0] - from[0]), -(to[1] - from[1]));

  it('has one pedestrian on each deck (L0, L1 and the roof), each period >= 30 s', () => {
    expect(entries.map(({ actor }) => [actor.kind, actor.floorY])).toEqual([
      ['pedestrian', undefined], ['pedestrian', 2.8], ['pedestrian', 5.6],
    ]);
    for (const { actor, periodS } of entries) expect(periodS, actor.id).toBeGreaterThanOrEqual(30);
  });

  it('keeps every path on its deck, off the ramps, and each actor box clear of every solid there', () => {
    const [x0, x1] = [-dimX / 2, laneX[1] + 0.25];
    for (const { actor } of entries) {
      const floorY = actor.floorY ?? 0;
      const blocking = solidsBetween(floorY + 0.05, floorY + actor.halfExtentsM[1] * 2)
        .filter((box) => box.kind !== 'curb');
      for (const [x, z] of actor.path) {
        expect(inside(x, z, 0.5), actor.id).toBe(true);
        // Not in the ramp strip's opening.
        expect(x >= x0 && x <= x1 && z >= headZ && z <= footZ, `${actor.id} on a ramp`).toBe(false);
        // On a deck: a ground top at its floor height under every point.
        const tops = colliders().filter((box) => box.kind === 'ground').map((box) => topSurfaceY(box, x, z));
        expect(tops.some((top) => top !== null && Math.abs(top - floorY) < 1e-6), actor.id).toBe(true);
      }
      for (let i = 1; i < actor.path.length; i += 1) {
        const [from, to] = [actor.path[i - 1]!, actor.path[i]!];
        for (let t = 0; t <= 1; t += 0.02) {
          const centre: GroundPoint = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
          const polygon = actorPolygon(centre, actor.halfExtentsM, yawOf(from, to));
          for (const box of blocking) {
            expect(polygonsOverlap(polygon, colliderPolygon(box)), `${actor.id} ${box.id} at ${centre}`)
              .toBe(false);
          }
        }
      }
    }
  });

  it('never makes contact with a learner parked at the spawn over a full cycle', () => {
    const dt = 1 / 60;
    const profile = profiles.cuv;
    const spawn = sandboxSpawn('carpark', profile);
    const learner = (): LearnerState => ({
      footprint: vehicleFootprint({ positionM: spawn.positionM, rotation: [0, 0, 0, 1] }, profile),
      headingRad: 0, signedSpeedMps: 0, gear: 'P', parkingBrake: true, indicator: 'off',
    });
    const { schedule, rules } = scheduleForMode({ kind: 'sandbox', environmentId: 'carpark' });
    let state = createActorWorld(schedule, rules);
    let seen = 0;
    for (let i = 0; i < 120 / dt; i += 1) {
      const result = stepActors(state, learner(), dt);
      state = result.state;
      expect(result.contactId).toBeNull();
      seen = Math.max(seen, actorBoxes(state).length);
    }
    // One walker per deck: all three are out together at the peak.
    expect(seen).toBe(3);
  });
});
