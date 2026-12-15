import { describe, expect, it } from 'vitest';
import type {
  BodyPose, OrientedRegion, ScenarioDefinition, StageId, Vec3Data, VehicleProfile,
} from '../contracts';
import type { ColliderBox } from '../runtime-types';
import { activeActorCount, createActorWorld, stepActors, type LearnerState } from '../world/actors';
import { scheduleForMode } from '../world/actor-schedules';
import { TYRE_HALF_WIDTH_M } from '../vehicle/tyre-edges';
import { profiles } from '../vehicle/profiles';
import { rearAxleCenter, rotate, vehicleFootprint } from '../vehicle/geometry';
import {
  colliderFootprint,
  footprintInsideRegion,
  pointInRegion,
  poseAtRegion,
  poseFromSpawn,
  polygonsOverlap,
  requireScenarioColliderComposer,
  requireScenarioModule,
  wheelStops,
  wheelStopTouchingPose,
} from './scenario-test-utils';
import { STAGE_IDS } from './stage-ids';
import { headingFrame, lessonGear, rearAxlePath } from './lesson-direction';

const routeRadiusM = 5;
const routeSpacingM = 0.04;
const stages: readonly StageId[] = STAGE_IDS;

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

function poseFromRearAxle(
  rear: Vec3Data,
  yawRad: number,
  profile: VehicleProfile,
): BodyPose {
  const rotation = [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)] as const;
  const forward = rotate(rotation, [0, 0, -1]);
  const axleOffset = profile.frontWeightFraction * profile.wheelbaseM;
  return {
    positionM: [
      rear[0] + forward[0] * axleOffset,
      profile.centerOfMassHeightM,
      rear[2] + forward[2] * axleOffset,
    ],
    rotation,
  };
}

function routePoses(scenario: ReturnType<typeof requireScenarioModule>['scenarios'][StageId],
  profile: VehicleProfile): readonly BodyPose[] {
  const start = poseFromSpawn(scenario.spawnByVehicle[profile.id]);
  const startRear = rearAxleCenter(start, profile);
  // End at the earlier (nearer the spawn) of the target centre and any wheel-stop touching pose.
  const ends = [poseAtRegion(scenario.target.region, profile),
    ...wheelStops(scenario).map((stop) => wheelStopTouchingPose(scenario, stop, profile).pose)];
  const distanceFromStart = (pose: BodyPose) => {
    const rear = rearAxleCenter(pose, profile);
    return Math.hypot(rear[0] - startRear[0], rear[2] - startRear[2]);
  };
  const target = ends.reduce((best, pose) =>
    distanceFromStart(pose) < distanceFromStart(best) ? pose : best);
  const targetRear = rearAxleCenter(target, profile);
  const path = rearAxlePath(
    { rearM: startRear, yawRad: scenario.spawnByVehicle[profile.id].yawRad },
    { rearM: targetRear, yawRad: scenario.target.region.headingRad },
    { radiusM: routeRadiusM, gear: lessonGear(scenario), spacingM: routeSpacingM },
  );
  return path.map(({ rearM, yawRad }, index) =>
    index === 0 ? start : poseFromRearAxle(rearM, yawRad, profile));
}

/**
 * Plan-view tyre patches FL, FR, RL, RR: wheel centre +/- the tyre's horizontal extent at the stop's
 * top edge along roll (where the tyre first meets that edge), +/- TYRE_HALF_WIDTH_M along the axle.
 */
function tyrePatches(pose: BodyPose, profile: VehicleProfile, edgeHeightM: number):
  readonly (readonly Vec3Data[])[] {
  const f = profile.frontWeightFraction, L = profile.wheelbaseM;
  const reach = Math.sqrt(2 * profile.tireRadiusM * edgeHeightM - edgeHeightM ** 2) - 1e-6;
  const w = TYRE_HALF_WIDTH_M;
  const corners = (x: number, z: number): Vec3Data[] => ([
    [x - w, 0, z - reach], [x + w, 0, z - reach], [x + w, 0, z + reach], [x - w, 0, z + reach],
  ] as const).map((local) => {
    const r = rotate(pose.rotation, local);
    return [pose.positionM[0] + r[0], 0, pose.positionM[2] + r[2]] as Vec3Data;
  });
  const x = profile.trackM / 2;
  return [corners(-x, -(1 - f) * L), corners(x, -(1 - f) * L),
    corners(-x, f * L), corners(x, f * L)];
}

describe('geometric lesson route witnesses', () => {
  it('keeps every stage/profile trace collision-free and within Ackermann curvature', async () => {
    const { scenarios } = requireScenarioModule();
    const collidersForScenario = await requireScenarioColliderComposer();

    for (const stageId of stages) {
      const scenario = scenarios[stageId];
      const all = await collidersForScenario(scenario);
      // Wheel stops sit below both ground clearances: the body envelope passes over them, the
      // tyres must not.
      const colliders = all.filter(({ kind }) => kind !== 'ground' && kind !== 'wheel-stop');
      const stops: readonly ColliderBox[] = all.filter(({ kind }) => kind === 'wheel-stop');
      for (const profile of Object.values(profiles)) {
        const route = routePoses(scenario, profile);
        const setup = scenario.regions.setup;
        const minimumRadiusM = profile.wheelbaseM
          / Math.tan(profile.steeringWheelLockRad / profile.steeringRatio);
        let touchedSetup = false;

        for (let index = 0; index < route.length; index += 1) {
          const pose = route[index];
          const envelope = vehicleFootprint(pose, profile);
          expect(
            footprintInsideRegion(envelope, scenario.drivingBounds),
            `stage ${stageId}/${profile.id} sample ${index} at ${pose.positionM.join(',')} yaw=${2 * Math.atan2(pose.rotation[1], pose.rotation[3])} exceeds driving bounds`,
          ).toBe(true);
          expect(
            colliders.some((box) => polygonsOverlap(envelope, colliderFootprint(box))),
            `stage ${stageId}/${profile.id} sample ${index} intersects a collider`,
          ).toBe(false);
          for (const stop of stops) {
            const patches = tyrePatches(pose, profile, stop.centerM[1] + stop.halfExtentsM[1]);
            expect(
              patches.some((patch) => polygonsOverlap(patch, colliderFootprint(stop))),
              `stage ${stageId}/${profile.id} sample ${index} puts a tyre across ${stop.id}`,
            ).toBe(false);
          }
          if (pointInRegion(pose.positionM, setup)) touchedSetup = true;

          if (index === 0) continue;
          const previous = route[index - 1];
          const previousRear = rearAxleCenter(previous, profile);
          const currentRear = rearAxleCenter(pose, profile);
          const travelM = Math.hypot(
            currentRear[0] - previousRear[0],
            currentRear[2] - previousRear[2],
          );
          const headingChangeRad = Math.abs(wrapAngle(
            2 * Math.atan2(pose.rotation[1], pose.rotation[3])
            - 2 * Math.atan2(previous.rotation[1], previous.rotation[3]),
          ));
          expect(travelM).toBeLessThanOrEqual(0.1);
          expect(headingChangeRad).toBeLessThanOrEqual(Math.PI / 180 + 1e-8);
          if (headingChangeRad > 1e-8) {
            expect(travelM / headingChangeRad + 0.01).toBeGreaterThanOrEqual(minimumRadiusM);
          }
        }

        expect(touchedSetup).toBe(true);
        expect(footprintInsideRegion(
          vehicleFootprint(route[route.length - 1], profile),
          scenario.target.region,
          0.05,
        )).toBe(true);
      }
    }
  });
});

/** The scenario turned by `yawRad` about the world origin (spawns, regions, bounds, obstacles). */
function rotateScenario(scenario: ScenarioDefinition, yawRad: number): ScenarioDefinition {
  const q = [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)] as const;
  const turn = (region: OrientedRegion): OrientedRegion =>
    ({ ...region, centerM: rotate(q, region.centerM), headingRad: region.headingRad + yawRad });
  return {
    ...scenario,
    spawnByVehicle: {
      sedan: { positionM: rotate(q, scenario.spawnByVehicle.sedan.positionM),
        yawRad: scenario.spawnByVehicle.sedan.yawRad + yawRad },
      cuv: { positionM: rotate(q, scenario.spawnByVehicle.cuv.positionM),
        yawRad: scenario.spawnByVehicle.cuv.yawRad + yawRad },
    },
    drivingBounds: turn(scenario.drivingBounds),
    regions: Object.fromEntries(Object.entries(scenario.regions)
      .map(([id, region]) => [id, turn(region)])),
    target: { ...scenario.target, region: turn(scenario.target.region) },
    obstacles: scenario.obstacles.map((box) =>
      ({ ...box, centerM: rotate(q, box.centerM), yawRad: box.yawRad + yawRad })),
  };
}

describe('route witness frame', () => {
  it('routePoses handles a spawn heading +X', () => {
    const scenario = rotateScenario(requireScenarioModule().scenarios[4], -Math.PI / 2);
    for (const profile of Object.values(profiles)) {
      const route = routePoses(scenario, profile);
      const spawn = poseFromSpawn(scenario.spawnByVehicle[profile.id]);
      route[0].positionM.forEach((value, axis) =>
        expect(value).toBeCloseTo(spawn.positionM[axis], 6));
      route[0].rotation.forEach((value, axis) =>
        expect(value).toBeCloseTo(spawn.rotation[axis], 6));
      expect(footprintInsideRegion(
        vehicleFootprint(route[route.length - 1], profile),
        scenario.target.region,
        0.05,
      ), `${profile.id} ends inside the rotated target`).toBe(true);
    }
  });
});

describe('forward route with a lateral offset', () => {
  it('routePoses drives a forward lesson along its forward axis into an offset target', () => {
    // Lesson 1 (spawn heading -Z) with its target 1.5 m to the spawn's right, where one forward
    // S-curve of the route radius ends: 2R sin(turn) ahead, the turn from cos(turn) = 1 - 1.5 / 2R.
    const base = requireScenarioModule().scenarios[1];
    const spawn = base.spawnByVehicle.sedan.positionM;
    const aheadM = 2 * routeRadiusM * Math.sin(Math.acos(1 - 1.5 / (2 * routeRadiusM)));
    const region = { ...base.target.region, centerM: [spawn[0] + 1.5, 0, spawn[2] - aheadM] as Vec3Data };
    const scenario: ScenarioDefinition = { ...base, target: { ...base.target, region }, obstacles: [] };
    for (const profile of Object.values(profiles)) {
      const route = routePoses(scenario, profile);
      const startRear = rearAxleCenter(route[0], profile);
      const endRear = rearAxleCenter(route[route.length - 1], profile);
      const forward = rotate(route[0].rotation, [0, 0, -1]);
      expect((endRear[0] - startRear[0]) * forward[0] + (endRear[2] - startRear[2]) * forward[2],
        `${profile.id} moves forward`).toBeGreaterThan(0);
      for (let index = 1; index < route.length; index += 1) {
        const a = rearAxleCenter(route[index - 1], profile);
        const b = rearAxleCenter(route[index], profile);
        const f = rotate(route[index].rotation, [0, 0, -1]);
        expect((b[0] - a[0]) * f[0] + (b[2] - a[2]) * f[2], `${profile.id} sample ${index}`)
          .toBeGreaterThan(0);
      }
      expect(footprintInsideRegion(vehicleFootprint(route[route.length - 1], profile), region, 0.05),
        `${profile.id} ends inside the offset target`).toBe(true);
    }
  });
});

describe('route into a target at a different heading', () => {
  it('routePoses turns into a target at a different heading', () => {
    // Lesson 1 (forward) with its target turned to the spawn's heading - 60 degrees, centred 2 m
    // ahead, one 5 m right-hand arc through the turn, then 5 m along the target heading.
    const base = requireScenarioModule().scenarios[1];
    const spawnYaw = base.spawnByVehicle.sedan.yawRad;
    const targetYaw = spawnYaw - Math.PI / 3;
    const spawn = base.spawnByVehicle.sedan.positionM;
    const f0 = headingFrame(spawnYaw).forward, f1 = headingFrame(targetYaw).forward;
    // Forward arc turning right: the rear axle runs along forward = (-sin yaw, -cos yaw).
    const arc = [routeRadiusM * (Math.cos(spawnYaw) - Math.cos(targetYaw)),
      routeRadiusM * (Math.sin(targetYaw) - Math.sin(spawnYaw))];
    const centerM: Vec3Data = [spawn[0] + 2 * f0[0] + arc[0] + 5 * f1[0], 0,
      spawn[2] + 2 * f0[2] + arc[1] + 5 * f1[2]];
    const region = { ...base.target.region, centerM, headingRad: targetYaw };
    const scenario: ScenarioDefinition = { ...base, target: { ...base.target, region }, obstacles: [] };
    for (const profile of Object.values(profiles)) {
      const route = routePoses(scenario, profile);
      const spawnPose = poseFromSpawn(scenario.spawnByVehicle[profile.id]);
      route[0].positionM.forEach((value, axis) =>
        expect(value, `${profile.id} starts at the spawn`).toBeCloseTo(spawnPose.positionM[axis], 6));
      route[0].rotation.forEach((value, axis) =>
        expect(value).toBeCloseTo(spawnPose.rotation[axis], 6));
      const last = route[route.length - 1];
      expect(Math.abs(wrapAngle(2 * Math.atan2(last.rotation[1], last.rotation[3]) - targetYaw)),
        `${profile.id} ends at the target heading`).toBeLessThanOrEqual(1e-3);
      expect(footprintInsideRegion(vehicleFootprint(last, profile), region, 0.05),
        `${profile.id} ends inside the angled target`).toBe(true);
      const minimumRadiusM = profile.wheelbaseM
        / Math.tan(profile.steeringWheelLockRad / profile.steeringRatio);
      for (let index = 1; index < route.length; index += 1) {
        const a = rearAxleCenter(route[index - 1], profile);
        const b = rearAxleCenter(route[index], profile);
        const travelM = Math.hypot(b[0] - a[0], b[2] - a[2]);
        const headingChangeRad = Math.abs(wrapAngle(
          2 * Math.atan2(route[index].rotation[1], route[index].rotation[3])
          - 2 * Math.atan2(route[index - 1].rotation[1], route[index - 1].rotation[3])));
        expect(travelM, `${profile.id} sample ${index} step`).toBeLessThanOrEqual(0.1);
        expect(headingChangeRad, `${profile.id} sample ${index} turn`)
          .toBeLessThanOrEqual(Math.PI / 180 + 1e-8);
        if (headingChangeRad > 1e-8) {
          expect(travelM / headingChangeRad + 0.01, `${profile.id} sample ${index} radius`)
            .toBeGreaterThanOrEqual(minimumRadiusM);
        }
      }
    }
  });
});

describe('timed actor witnesses', () => {
  const DT = 1 / 120;
  const SPEED_MPS = 1;

  for (const stageId of stages) {
    for (const profile of Object.values(profiles)) {
      it(`stage ${stageId} vehicle ${profile.id}: waiting route completes without actor contact`,
        () => {
          const scenario = requireScenarioModule().scenarios[stageId];
          const { schedule, rules } = scheduleForMode({ kind: 'lesson', scenario });
          let world = createActorWorld(schedule, rules);
          const route = routePoses(scenario, profile);
          const triggers = scenario.actors.map((entry) => entry.trigger);
          const wantsMotion = triggers.includes('moving-off') || triggers.includes('first-stop');
          const gear = triggers.includes('reverse-selected') ? 'R'
            : triggers.includes('moving-off') ? 'D' : 'P';
          const indicator = triggers.includes('indicator-right') ? 'right' : 'off';
          let contacts = 0;
          let steps = 0;
          const advance = (pose: BodyPose, signedSpeedMps: number, nextGear: 'R' | 'D' | 'P') => {
            const learner: LearnerState = {
              footprint: vehicleFootprint(pose, profile),
              headingRad: 2 * Math.atan2(pose.rotation[1], pose.rotation[3]),
              signedSpeedMps,
              gear: nextGear,
              parkingBrake: nextGear === 'P',
              indicator,
            };
            const result = stepActors(world, learner, DT);
            world = result.state;
            steps += 1;
            if (result.contactId !== null) contacts += 1;
          };

          // Triggers: motion for 0.5 s then a stop (first-stop lands at t = 1 s), then hold.
          for (let i = 0; i < 0.5 / DT; i += 1) {
            advance(route[0], wantsMotion ? SPEED_MPS : 0, gear);
          }
          // Triggers land by t = 1 s and entries appear after their delay, so the hold cannot end earlier.
          const minHoldS = 1.1 + Math.max(...scenario.actors.map((entry) => entry.delayS));
          while ((activeActorCount(world) > 0 || steps * DT < minHoldS)
            && steps * DT <= 15 + DT) {
            advance(route[0], 0, gear);
          }
          expect(activeActorCount(world), 'hold ends with no active actor').toBe(0);
          expect(steps * DT, 'hold duration').toBeLessThanOrEqual(15);

          const forwardSign = (index: number) => {
            const a = route[Math.max(index - 1, 0)].positionM;
            const b = route[Math.min(index + 1, route.length - 1)].positionM;
            const f = rotate(route[index].rotation, [0, 0, -1]);
            return Math.sign((b[0] - a[0]) * f[0] + (b[2] - a[2]) * f[2]) || 1;
          };
          let carry = 0;
          route.forEach((pose, index) => {
            if (index === 0) return;
            const sign = forwardSign(index);
            const stepsPerPose = routeSpacingM / (SPEED_MPS * DT) + carry;
            const count = Math.max(1, Math.round(stepsPerPose));
            carry = stepsPerPose - count;
            for (let i = 0; i < count; i += 1) {
              advance(pose, sign * SPEED_MPS, sign > 0 ? 'D' : 'R');
            }
          });
          expect(contacts).toBe(0);
        });
    }
  }
});
