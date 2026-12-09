import { describe, expect, it } from 'vitest';
import type { GroundPoint, VehicleProfile } from '../../contracts';
import { profiles } from '../../vehicle/profiles';
import { vehicleFootprint } from '../../vehicle/geometry';
import { ambientSchedules, scheduleForMode } from '../actor-schedules';
import { actorBoxes, createActorWorld, stepActors, type LearnerState } from '../actors';
import { collidersForEnvironment, sandboxSpawn } from '../colliders';
import { environmentDimensions } from '../environments';
import { orientedRectangle, polygonsOverlap } from '../footprint';
import { PROP_SPECS } from '../props';
import { alleyLayout } from './alley';
import { mapLayouts } from './index';
import {
  blockingColliders, colliderPolygon, footprintAt, narrowestGap, routeIsClear, spawnIsClear, yawOf,
} from './layout-test-utils';

const vehicles = Object.values(profiles);
const [dimX, , dimZ] = environmentDimensions.alley;
const inside = (x: number, z: number, marginM = 0.5) =>
  Math.abs(x) <= dimX / 2 - marginM && Math.abs(z) <= dimZ / 2 - marginM;
const solidColliders = () => collidersForEnvironment('alley').filter(({ kind }) => kind !== 'ground');

describe('alley map layout', () => {
  it('is registered as the alley layout map, 40 x 8 x 40 m', () => {
    expect(environmentDimensions.alley).toEqual([40, 8, 40]);
    expect(mapLayouts.alley).toBe(alleyLayout);
    expect(alleyLayout.id).toBe('alley');
  });

  it('keeps every solid box and prop placement inside the ground', () => {
    for (const solid of alleyLayout.solids) {
      for (const [x, , z] of colliderPolygon(solid)) expect(inside(x, z), solid.id).toBe(true);
    }
    for (const placement of alleyLayout.props) {
      for (const [x, , z] of colliderPolygon({ ...placement, centerM: [placement.x, 0, placement.z],
        halfExtentsM: PROP_SPECS[placement.kind].halfExtentsM, kind: 'obstacle' })) {
        expect(inside(x, z), placement.id).toBe(true);
      }
    }
  });

  it('builds tall building solids standing on the ground, 5-7.5 m', () => {
    const buildings = alleyLayout.solids.filter(({ art }) => art === 'building');
    expect(buildings.length).toBeGreaterThanOrEqual(20);
    for (const { id, centerM, halfExtentsM, kind } of buildings) {
      expect(kind, id).toBe('obstacle');
      expect(centerM[1], id).toBeCloseTo(halfExtentsM[1], 9);
      expect(halfExtentsM[1] * 2, id).toBeGreaterThanOrEqual(5);
      expect(halfExtentsM[1] * 2, id).toBeLessThanOrEqual(7.5);
    }
  });

  it('gives every collider a unique id', () => {
    const ids = collidersForEnvironment('alley').map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('places 4-6 parked motorbikes in each of two rows and one parked car', () => {
    const kinds = alleyLayout.props.map(({ kind }) => kind);
    const bikes = alleyLayout.props.filter(({ kind }) => kind === 'motorbike');
    const rows = new Map<number, number>();
    for (const { x } of bikes) rows.set(x, (rows.get(x) ?? 0) + 1);
    expect(rows.size).toBe(2);
    for (const count of rows.values()) {
      expect(count).toBeGreaterThanOrEqual(4);
      expect(count).toBeLessThanOrEqual(6);
    }
    expect(kinds.filter((kind) => kind === 'parked-car')).toHaveLength(1);
  });

  it.each(vehicles.map((profile) => [profile.id, profile] as const))(
    'lets the %s drive the whole route clear of every wall, bike and parked car',
    (_id, profile: VehicleProfile) => {
      expect(routeIsClear(alleyLayout, profile)).toEqual({ clear: true, firstHit: null });
    });

  it.each(vehicles.map((profile) => [profile.id, profile] as const))(
    'spawns the %s clear at the top of the first straight, facing -Z',
    (_id, profile: VehicleProfile) => {
      expect(spawnIsClear(alleyLayout, profile)).toBe(true);
      expect(alleyLayout.spawn.yawRad).toBe(0);
      expect(alleyLayout.spawn.z).toBeGreaterThan(12);
      expect(sandboxSpawn('alley', profile)).toEqual({
        positionM: [alleyLayout.spawn.x, profile.centerOfMassHeightM, alleyLayout.spawn.z], yawRad: 0,
      });
    });

  it('starts the route at the spawn and turns 90 degrees twice (a Z)', () => {
    const route = alleyLayout.route;
    expect(route[0]).toEqual([alleyLayout.spawn.x, alleyLayout.spawn.z]);
    expect(yawOf(route[0]!, route[1]!)).toBeCloseTo(0, 9);
    const last = route.length - 1;
    expect(yawOf(route[last - 1]!, route[last]!)).toBeCloseTo(0, 9);
    // The cross lane runs along +X (yaw -PI/2), within a few degrees of drift.
    const across = route.findIndex((point, i) => i > 0
      && Math.abs(yawOf(route[i - 1]!, point) + Math.PI / 2) < 0.05
      && Math.hypot(point[0] - route[i - 1]![0], point[1] - route[i - 1]![1]) > 10);
    expect(across).toBeGreaterThan(0);
  });

  it('narrows to between 2.4 and 3.3 m at its tightest point along the route', () => {
    const { widthM, at } = narrowestGap(alleyLayout);
    expect(widthM, `at ${at.join(', ')}`).toBeGreaterThanOrEqual(2.4);
    expect(widthM, `at ${at.join(', ')}`).toBeLessThanOrEqual(3.3);
  });

  it('offers at least two parking spots of 2.4 x 5.0 m or more, clear of every solid', () => {
    expect(alleyLayout.parkingSpots.length).toBeGreaterThanOrEqual(2);
    for (const spot of alleyLayout.parkingSpots) {
      expect(spot.halfWidthM * 2).toBeGreaterThanOrEqual(2.4);
      expect(spot.halfLengthM * 2).toBeGreaterThanOrEqual(5);
      const polygon = orientedRectangle(spot.centerM, spot.halfWidthM, spot.halfLengthM, spot.headingRad);
      for (const [x, , z] of polygon) expect(inside(x, z)).toBe(true);
      for (const box of solidColliders()) {
        expect(polygonsOverlap(polygon, colliderPolygon(box)), `${box.id} in spot at ${spot.centerM}`)
          .toBe(false);
      }
    }
  });
});

describe('alley corners at full lock', () => {
  // A real car turns about a point level with its rear axle, not its centre of mass. Rear-axle
  // lines: lane A x = -12.35 into the cross lane at z = -2.35 (corner 1); the cross lane at
  // z = -1.65 into lane C at x = 12.35 (corner 2).
  type Pose = { readonly rear: GroundPoint; readonly heading: GroundPoint };
  const yawOfHeading = ([hx, hz]: GroundPoint) => Math.atan2(-hx, -hz);
  function sweep(profile: VehicleProfile, corner: 1 | 2): Pose[] {
    const radius = profile.wheelbaseM / Math.tan(profile.steeringWheelLockRad / profile.steeringRatio);
    const poses: Pose[] = [];
    const [cx, cz] = corner === 1 ? [-12.35 + radius, -2.35 + radius] : [12.35 - radius, -1.65 - radius];
    for (let d = 6; d >= 0; d -= 0.25) {
      poses.push(corner === 1
        ? { rear: [cx - radius, cz + d], heading: [0, -1] }
        : { rear: [cx - d, cz + radius], heading: [1, 0] });
    }
    for (let deg = 0; deg <= 90; deg += 1) {
      const angle = (corner === 1 ? 180 + deg : 90 - deg) * Math.PI / 180;
      const rear: GroundPoint = [cx + radius * Math.cos(angle), cz + radius * Math.sin(angle)];
      poses.push({ rear, heading: corner === 1
        ? [-Math.sin(angle), Math.cos(angle)] : [Math.sin(angle), -Math.cos(angle)] });
    }
    for (let d = 0; d <= 6; d += 0.25) {
      poses.push(corner === 1
        ? { rear: [cx + d, cz - radius], heading: [1, 0] }
        : { rear: [cx + radius, cz - d], heading: [0, -1] });
    }
    return poses;
  }

  it.each(vehicles.flatMap((profile) => ([1, 2] as const).map((corner) => [profile.id, corner, profile] as const)))(
    'lets the %s round corner %i in one sweep at full lock, mirrors included',
    (_id, corner, profile: VehicleProfile) => {
      const ahead = profile.frontWeightFraction * profile.wheelbaseM;
      const colliders = blockingColliders(alleyLayout);
      for (const { rear, heading } of sweep(profile, corner)) {
        const footprint = footprintAt(profile, rear[0] + heading[0] * ahead, rear[1] + heading[1] * ahead,
          yawOfHeading(heading));
        for (const box of colliders) {
          expect(polygonsOverlap(footprint, colliderPolygon(box)), `${box.id} with the rear axle at ${rear}`)
            .toBe(false);
        }
      }
    });

  it('touches the square inside corner when the turn starts from the lane centre', () => {
    // The careless line: rear axle down the middle of lane A, full lock early.
    const profile = profiles.sedan;
    const radius = profile.wheelbaseM / Math.tan(profile.steeringWheelLockRad / profile.steeringRatio);
    const [cx, cz] = [-11.7 + radius, -1.7 + radius];
    const ahead = profile.frontWeightFraction * profile.wheelbaseM;
    const hits = new Set<string>();
    for (let deg = 0; deg <= 90; deg += 1) {
      const angle = (180 + deg) * Math.PI / 180;
      const heading: GroundPoint = [-Math.sin(angle), Math.cos(angle)];
      const footprint = footprintAt(profile, cx + radius * Math.cos(angle) + heading[0] * ahead,
        cz + radius * Math.sin(angle) + heading[1] * ahead, yawOfHeading(heading));
      for (const box of blockingColliders(alleyLayout)) {
        if (polygonsOverlap(footprint, colliderPolygon(box))) hits.add(box.id);
      }
    }
    expect([...hits]).toContain('alley-house-n1');
  });
});

describe('alley ambient actors', () => {
  const entries = ambientSchedules.alley;
  const actorPolygon = (centre: GroundPoint, half: readonly [number, number, number], yawRad: number) =>
    orientedRectangle([centre[0], 0, centre[1]], half[0], half[2], yawRad);

  it('has one pedestrian on the route and one slow car on the cross lane, each period >= 30 s', () => {
    expect(entries.map(({ actor }) => actor.kind).sort()).toEqual(['car', 'pedestrian']);
    for (const { actor, periodS } of entries) {
      expect(periodS, actor.id).toBeGreaterThanOrEqual(30);
      expect(actor.detour, actor.id).toEqual({ kind: 'turn-back' });
    }
    const car = entries.find(({ actor }) => actor.kind === 'car')!.actor;
    expect(car.cruiseMps).toBeCloseTo(2.78, 9);
    expect(new Set(car.path.map(([, z]) => z)).size).toBe(1);
  });

  it('keeps every path point on the ground and no pedestrian point inside a solid', () => {
    for (const { actor } of entries) {
      for (const [x, z] of actor.path) expect(inside(x, z), actor.id).toBe(true);
      if (actor.kind !== 'pedestrian') continue;
      for (const point of actor.path) {
        for (const box of solidColliders()) {
          expect(polygonsOverlap([[point[0], 0, point[1]]], colliderPolygon(box)), `${actor.id} ${box.id}`)
            .toBe(false);
        }
      }
    }
  });

  it('sweeps each actor box along its whole path without touching a solid', () => {
    for (const { actor } of entries) {
      for (let i = 1; i < actor.path.length; i += 1) {
        const [from, to] = [actor.path[i - 1]!, actor.path[i]!];
        for (let t = 0; t <= 1; t += 0.02) {
          const centre: GroundPoint = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
          const polygon = actorPolygon(centre, actor.halfExtentsM, yawOf(from, to));
          for (const box of blockingColliders(alleyLayout)) {
            expect(polygonsOverlap(polygon, colliderPolygon(box)), `${actor.id} ${box.id} at ${centre}`)
              .toBe(false);
          }
        }
      }
    }
  });

  it.each(vehicles.map((profile) => [profile.id, profile] as const))(
    'never overlaps each other over a full cycle with the %s parked at the spawn',
    (_id, profile: VehicleProfile) => {
      const dt = 1 / 60;
      const spawn = sandboxSpawn('alley', profile);
      const learner = (): LearnerState => ({
        footprint: vehicleFootprint({ positionM: spawn.positionM, rotation: [0, 0, 0, 1] }, profile),
        headingRad: 0, signedSpeedMps: 0, gear: 'P', parkingBrake: true, indicator: 'off',
      });
      const { schedule, rules } = scheduleForMode({ kind: 'sandbox', environmentId: 'alley' });
      let state = createActorWorld(schedule, rules);
      let seen = 0;
      for (let i = 0; i < 120 / dt; i += 1) {
        const result = stepActors(state, learner(), dt);
        state = result.state;
        expect(result.contactId).toBeNull();
        const boxes = actorBoxes(state);
        seen = Math.max(seen, boxes.length);
        for (let a = 0; a < boxes.length; a += 1) {
          for (let b = a + 1; b < boxes.length; b += 1) {
            const [first, second] = [boxes[a]!, boxes[b]!];
            expect(polygonsOverlap(
              orientedRectangle(first.centerM, first.halfExtentsM[0], first.halfExtentsM[2], first.yawRad),
              orientedRectangle(second.centerM, second.halfExtentsM[0], second.halfExtentsM[2], second.yawRad),
            ), `${first.id}/${second.id} at ${(i * dt).toFixed(2)} s`).toBe(false);
          }
        }
      }
      expect(seen).toBeGreaterThanOrEqual(1);
    });
});
