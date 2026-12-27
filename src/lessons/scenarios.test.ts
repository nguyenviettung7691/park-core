import * as CANNON from 'cannon-es';
import { describe, expect, it } from 'vitest';
import type { BodyPose, GroundPoint, StageId, Vec3Data, VehicleProfile } from '../contracts';
import { classifyDistance, createSensors, sensorIgnoredBodies } from '../sensors/proximity';
import {
  addColliderBoxes, collidersForEnvironment, collidersForScenario, createWorld,
} from '../world/colliders';
import { orientedRectangle } from '../world/footprint';
import { profiles } from '../vehicle/profiles';
import { vi as messages } from '../messages';
import { scenarios as authoredScenarios } from './scenarios';
import { STRICTNESS } from './strictness';
import { lessonGear } from './lesson-direction';
import { STAGE_IDS } from './stage-ids';
import { updateParking } from './parking';
import { CARPARK_FLOORS_Y, carparkBay, carparkBayRows, carparkLayout } from '../world/maps/carpark';
import { twoWayCrossings, twoWayLayout } from '../world/maps/twoWay';
import {
  footprint,
  footprintInsideRegion,
  colliderFootprint,
  polygonsOverlap,
  poseAtRegion,
  poseFromSpawn,
  requireScenarioColliderComposer,
  requireScenarioModule,
  scenarioNumbersAreFinite,
  wheelStops,
  wheelStopTouchingPose,
} from './scenario-test-utils';

describe('authored lesson scenarios', () => {
  describe('secondary features (#98)', () => {
    const stages = Object.values(authoredScenarios);
    const kinds = (step: { required: readonly { kind: string }[] }, kind: string) =>
      step.required.filter((checkpoint) => checkpoint.kind === kind);

    it('every lesson starts by buckling up, and its text names the seatbelt control', () => {
      for (const scenario of stages) {
        const first = scenario.steps[0];
        expect(first.required, `stage ${scenario.stageId}`).toContainEqual({ kind: 'seatbelt', buckled: true });
        expect(messages[first.instructionKey], `stage ${scenario.stageId}`).toContain('({seatbelt})');
        expect(scenario.steps.slice(1).flatMap((step) => kinds(step, 'seatbelt'))).toEqual([]);
      }
    });

    it('every lesson ends with the engine off after P and the parking brake, and its text names the ignition control', () => {
      for (const scenario of stages) {
        const last = scenario.steps[scenario.steps.length - 1];
        const ids = last.required.map((checkpoint) => checkpoint.kind);
        expect(last.required, `stage ${scenario.stageId}`).toContainEqual({ kind: 'ignition', on: false });
        expect(ids.indexOf('ignition')).toBeGreaterThan(ids.indexOf('parking-brake'));
        expect(messages[last.instructionKey], `stage ${scenario.stageId}`).toContain('({ignition})');
        expect(scenario.steps.slice(0, -1).flatMap((step) => kinds(step, 'ignition'))).toEqual([]);
      }
    });

    it('only the fog, heavy-rain and storm lessons use the hazard light, on before and off at the end', () => {
      for (const scenario of stages) {
        const hazardSteps = scenario.steps.filter((step) => kinds(step, 'hazard').length > 0);
        if (![5, 8, 9].includes(scenario.stageId)) {
          expect(hazardSteps, `stage ${scenario.stageId}`).toEqual([]);
          continue;
        }
        const stop = scenario.steps.find((step) => step.id === (scenario.stageId === 9 ? 'adapt-position' : 'set-parallel'))!;
        expect(stop.required, `stage ${scenario.stageId}`).toContainEqual({ kind: 'hazard', on: true });
        expect(messages[stop.instructionKey]).toContain('({hazard})');
        const last = scenario.steps[scenario.steps.length - 1];
        expect(last.required, `stage ${scenario.stageId}`).toContainEqual({ kind: 'hazard', on: false });
        expect(messages[last.instructionKey]).toContain('({hazard})');
      }
    });
  });

  // Issue #117 rebuilds the maps round these lessons: what they ask must not move with them.
  describe('the lessons, exactly as they were before their maps were rebuilt', () => {
    const region = (centerM: Vec3Data, halfWidthM: number, halfLengthM: number, headingRad: number) =>
      ({ centerM, halfWidthM, halfLengthM, headingRad });
    const spawns = (x: number, z: number, yawRad: number) => ({
      sedan: { positionM: [x, 0.52, z], yawRad }, cuv: { positionM: [x, 0.62, z], yawRad },
    });
    const obstacle = (id: string, centerM: Vec3Data, halfExtentsM: Vec3Data) =>
      ({ id, kind: 'obstacle', centerM, halfExtentsM, yawRad: 0 });
    const stop = (id: string, x: number, z: number) =>
      ({ id, kind: 'wheel-stop', centerM: [x, 0.055, z], halfExtentsM: [0.9, 0.055, 0.075], yawRad: 0 });
    const target = (area: ReturnType<typeof region>, headingToleranceDeg: number,
      curbId: string | null = null) => ({
      region: area, insetM: 0.05, stationaryDwellS: 2, curbId, curbGapRangeM: curbId && [0.15, 0.3],
      headingToleranceRad: headingToleranceDeg * Math.PI / 180,
    });
    const walker = (id: string, path: readonly GroundPoint[]) => ({
      id, kind: 'pedestrian', halfExtentsM: [0.25, 0.85, 0.25], path, cruiseMps: 1.4,
      detour: { kind: 'turn-back' },
    });
    const sedan = (id: string, path: readonly GroundPoint[]) => ({
      id, kind: 'car', halfExtentsM: [1.06, 0.725, 2.3], path, cruiseMps: 2.78,
      detour: { kind: 'turn-back' }, model: 'sedan',
    });
    const drivingBounds = region([0, 0, 0], 8.5, 13.5, 0);
    const east = -Math.PI / 2;
    const lesson7Bay = region([14.690063509461098, 0, -4.330127018922194], 1.25, 2.6, -Math.PI / 3);
    const pinned = {
      1: {
        environmentId: 'garage', spawnByVehicle: spawns(0, 9, 0), drivingBounds,
        regions: { setup: region([0, 0, 9], 3, 2.5, 0), target: region([0, 0, -5], 1.5, 3, 0) },
        target: target(region([0, 0, -5], 1.5, 3, 0), 8),
        actors: [{
          actor: walker('ped-stage1-aisle', [[-1.9, 14.2], [-1.9, 2], [-9, 2]]),
          trigger: 'moving-off', delayS: 0, checkMoment: 'moving-off', side: 'left',
        }],
        obstacles: [
          obstacle('stage1-parked-left', [-3.4, 0.8, -5], [0.9, 0.8, 2.2]),
          obstacle('stage1-parked-right', [3.4, 0.8, -5], [0.9, 0.8, 2.2]),
          stop('stage1-wheel-stop', 0, -6.7),
        ],
        conditions: { timeOfDay: 'daytime', weather: 'clear' }, strictness: 'easy',
      },
      2: {
        environmentId: 'garage', spawnByVehicle: spawns(0, 10, Math.PI), drivingBounds,
        regions: {
          setup: region([0, 0, 10], 3, 2.5, Math.PI), target: region([0, 0, -7], 1.4, 2.75, Math.PI),
        },
        target: target(region([0, 0, -7], 1.4, 2.75, Math.PI), 8),
        actors: [{
          actor: walker('ped-stage2-crossing', [[-9, -3], [9, -3]]),
          trigger: 'reverse-selected', delayS: 1.5, checkMoment: 'reverse', side: 'rear',
        }],
        obstacles: [
          obstacle('stage2-parked-left', [-3.2, 0.8, -7], [0.8, 0.8, 2.2]),
          obstacle('stage2-parked-right', [3.2, 0.8, -7], [0.8, 0.8, 2.2]),
          stop('stage2-wheel-stop', 0, -8.6),
        ],
        conditions: { timeOfDay: 'noon', weather: 'clear' }, strictness: 'easy',
      },
      6: {
        environmentId: 'garage', spawnByVehicle: spawns(5.4, 9, Math.PI), drivingBounds,
        regions: {
          setup: region([5.4, 0, 9], 2.5, 2.5, Math.PI), target: region([5.4, 0, -7], 1.3, 2.65, Math.PI),
        },
        target: target(region([5.4, 0, -7], 1.3, 2.65, Math.PI), 6),
        actors: [{
          actor: sedan('car-stage4-aisle', [[-12.2, -1], [12.2, -1]]),
          trigger: 'reverse-selected', delayS: 0, checkMoment: 'reverse', side: 'rear',
        }],
        obstacles: [
          obstacle('stage4-adjacent-vehicle', [2.7, 0.8, -7], [0.7, 0.8, 2.1]),
          stop('stage4-wheel-stop', 5.4, -8.6),
        ],
        conditions: { timeOfDay: 'night', weather: 'clear' }, strictness: 'medium',
      },
      3: {
        environmentId: 'park', spawnByVehicle: spawns(-10.5, 1.25, east),
        drivingBounds: region([-4.5, 0, 3], 5.5, 9.5, east),
        regions: {
          setup: region([-10.5, 0, 1.25], 1.5, 3, east), target: region([-3.6, 0, 4], 1.3, 3, east),
        },
        target: target(region([-3.6, 0, 4], 1.3, 3, east), 8),
        actors: [{
          actor: walker('ped-lesson3-verge', [[-15, 3.1], [-12, 3.1], [-12, 9.2]]),
          trigger: 'indicator-right', delayS: 0, checkMoment: 'signal-right', side: 'right',
        }],
        obstacles: [], conditions: { timeOfDay: 'daybreak', weather: 'cloudy' }, strictness: 'easy',
      },
      5: {
        environmentId: 'alley', spawnByVehicle: spawns(15.16, -1.55, east),
        drivingBounds: region([9.6, 0, -0.7], 2.9, 9.6, east),
        regions: {
          setup: region([15.16, 0, -1.55], 1.2, 2, east), target: region([8.6, 0, 0.9], 1.3, 2.8, east),
        },
        target: target(region([8.6, 0, 0.9], 1.3, 2.8, east), 6),
        actors: [{
          actor: walker('ped-lesson5-lane', [[11.6, -5.5], [11.6, -2.9], [-0.6, -2.9]]),
          trigger: 'reverse-selected', delayS: 0, checkMoment: 'reverse', side: 'rear',
        }],
        obstacles: [], conditions: { timeOfDay: 'sunset', weather: 'fog' }, strictness: 'medium',
      },
      7: {
        environmentId: 'carpark', spawnByVehicle: spawns(8.8, 16, 0),
        drivingBounds: region([12.4, 0, 5.8], 5.2, 13.1, 0),
        regions: { setup: region([8.8, 0, 16], 1.5, 2.5, 0), target: lesson7Bay },
        target: target(lesson7Bay, 6),
        actors: [{
          actor: sedan('car-lesson7-aisle', [[-4, 20], [15.3, 20]]),
          trigger: 'indicator-right', delayS: 0, checkMoment: 'signal-right', side: 'rear',
        }],
        obstacles: [], conditions: { timeOfDay: 'afternoon', weather: 'cloudy' }, strictness: 'medium',
      },
      8: {
        environmentId: 'two-way', spawnByVehicle: spawns(2.2, -0.45, east),
        drivingBounds: region([1.3, 0, 0.085], 3.085, 8.2, east),
        regions: {
          setup: region([2.2, 0, -0.45], 1.5, 2, east), target: region([-4.2, 0, 1.87], 1.3, 2.7, east),
        },
        target: target(region([-4.2, 0, 1.87], 1.3, 2.7, east), 5, 'two-way-curb-north'),
        actors: [{
          actor: walker('ped-lesson8-sidewalk', [[-12, 5.74], [5.5, 5.74]]),
          trigger: 'indicator-right', delayS: 0, checkMoment: 'signal-right', side: 'right',
        }, {
          actor: walker('ped-lesson8-crossing', [[-14, 5.2], [-14, -5.2]]),
          trigger: 'reverse-selected', delayS: 0, checkMoment: 'reverse', side: 'rear',
        }],
        obstacles: [], conditions: { timeOfDay: 'night', weather: 'heavy-rain' }, strictness: 'hard',
      },
    };

    it.each([1, 2, 3, 5, 6, 7, 8] as const)('lesson %i', (stageId) => {
      const { environmentId, spawnByVehicle, drivingBounds: bounds, regions, target: goal, actors,
        obstacles, conditions, strictness } = authoredScenarios[stageId];
      expect({ environmentId, spawnByVehicle, drivingBounds: bounds, regions, target: goal, actors,
        obstacles, conditions, strictness }).toEqual(pinned[stageId]);
    });

    /** What each sensor of a car standing at `pose` reads: solid and distance; clear ones are left out. */
    function readingsAt(stageId: StageId, profile: VehicleProfile, pose: BodyPose) {
      const world = createWorld();
      const colliders = addColliderBoxes(world, collidersForScenario(authoredScenarios[stageId]));
      const body = new CANNON.Body({ mass: 0 });
      body.position.set(...pose.positionM);
      body.quaternion.set(...pose.rotation);
      world.addBody(body);
      const { readings } = createSensors(world, body, profile, sensorIgnoredBodies(colliders)).sample(0);
      expect(readings).toHaveLength(10);
      return Object.fromEntries(readings.flatMap(({ id, distanceM, obstacleId }) => {
        if (distanceM === null) return [];
        const hit = world.bodies.find((other) => String(other.id) === obstacleId)!;
        return [[id, [colliders.idForBody(hit), Number(distanceM.toFixed(4))]]];
      }));
    }

    const lesson5Bay = {
      'front-right': ['alley-house-n6', 1.7], 'front-right-outer': ['alley-house-n6', 0.4619],
      'rear-right': ['alley-house-n5', 1.7], 'rear-right-outer': ['alley-house-n5', 0.4619],
    };
    const readings = {
      3: { sedan: { spawn: {}, target: {} }, cuv: { spawn: {}, target: {} } },
      5: {
        sedan: {
          spawn: {
            'front-left-outer': ['alley-house-c4', 1.3279], 'front-left': ['alley-end-x', 2.2228],
            'front-center': ['alley-end-x', 1.925], 'front-right': ['alley-house-n7', 1.4],
            'front-right-outer': ['alley-house-n7', 0.2887],
          },
          target: { ...lesson5Bay, 'rear-center': ['alley-parked-car', 1.215] },
        },
        cuv: {
          spawn: {
            'front-left-outer': ['alley-house-c4', 1.3279], 'front-left': ['alley-end-x', 2.4177],
            'front-center': ['alley-end-x', 2.0938], 'front-right': ['alley-house-n7', 1.4],
            'front-right-outer': ['alley-house-n7', 0.2887],
          },
          target: { ...lesson5Bay, 'rear-center': ['alley-parked-car', 1.2962] },
        },
      },
      7: {
        sedan: {
          spawn: {},
          target: {
            'front-center': ['carpark-parapet-l0-east', 1.4183],
            'front-right': ['carpark-parapet-l0-east', 1.0033],
            'front-right-outer': ['carpark-parapet-l0-east', 0.8987],
          },
        },
        cuv: {
          spawn: {},
          target: {
            'front-center': ['carpark-parapet-l0-east', 1.5871],
            'front-right': ['carpark-parapet-l0-east', 1.1495],
            'front-right-outer': ['carpark-parapet-l0-east', 1.0675],
          },
        },
      },
      8: {
        sedan: {
          spawn: {},
          target: {
            'front-center': ['two-way-parked-car-2', 2.185], 'rear-left': ['two-way-parked-car-1', 0.2483],
            'rear-center': ['two-way-parked-car-1', 0.215], 'rear-right': ['two-way-parked-car-1', 0.2483],
          },
        },
        cuv: {
          spawn: { 'front-right-outer': ['two-way-parked-car-2', 0.8429] },
          target: {
            'front-center': ['two-way-parked-car-2', 2.3538], 'rear-left': ['two-way-parked-car-1', 0.342],
            'rear-center': ['two-way-parked-car-1', 0.2962], 'rear-right': ['two-way-parked-car-1', 0.342],
          },
        },
      },
    };

    // STOP (0.30 m or less) before the learner has moved. Lesson 5 keeps it (#176): see its start in scenarios.ts.
    it.each(STAGE_IDS)('lesson %i: which sensors read STOP at the start', (stageId) => {
      for (const profile of Object.values(profiles)) {
        const at = poseFromSpawn(authoredScenarios[stageId].spawnByVehicle[profile.id]);
        const stopped = Object.entries(readingsAt(stageId, profile, at))
          .filter(([, [, distanceM]]) => classifyDistance(distanceM as number, 'clear') === 'stop')
          .map(([sensor]) => sensor);
        expect(stopped, profile.id).toEqual(stageId === 5 ? ['front-right-outer'] : []);
      }
    });

    it.each([3, 5, 7, 8] as const)('lesson %i sensor readings at its spawn and its target', (stageId) => {
      const { spawnByVehicle, target: goal } = authoredScenarios[stageId];
      const read = (profile: VehicleProfile) => ({
        spawn: readingsAt(stageId, profile, poseFromSpawn(spawnByVehicle[profile.id])),
        target: readingsAt(stageId, profile, poseAtRegion(goal.region, profile)),
      });
      expect({ sedan: read(profiles.sedan), cuv: read(profiles.cuv) }).toEqual(readings[stageId]);
    });
  });

  it('every step has a short, non-empty title', () => {
    for (const scenario of Object.values(authoredScenarios)) {
      for (const step of scenario.steps) {
        const title = messages[step.titleKey];
        expect(title, step.id).toBeTruthy();
        expect(title.length, step.id).toBeLessThanOrEqual(32);
      }
    }
  });

  it('defines nine correctly sized lessons with clear spawns and parking envelopes', async () => {
    const { scenarios } = requireScenarioModule();
    const collidersForScenario = await requireScenarioColliderComposer();
    const expected = [
      { stageId: 1, environment: 'garage', width: 3, length: 6 },
      { stageId: 2, environment: 'garage', width: 2.8, length: 5.5 },
      { stageId: 3, environment: 'park', width: 2.6, length: 6 },
      { stageId: 4, environment: 'roadside', width: 2.5, length: 7 },
      { stageId: 5, environment: 'alley', width: 2.6, length: 5.6 },
      { stageId: 6, environment: 'garage', width: 2.6, length: 5.3 },
      { stageId: 7, environment: 'carpark', width: 2.5, length: 5.2 },
      { stageId: 8, environment: 'two-way', width: 2.6, length: 5.4 },
      { stageId: 9, environment: 'roadside', width: 2.5, length: 6.5 },
    ] as const;

    expect(Object.keys(scenarios).map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    for (const row of expected) {
      const scenario = scenarios[row.stageId];
      expect(scenario.stageId).toBe(row.stageId);
      expect(scenario.environmentId).toBe(row.environment);
      expect(scenario.target.region.halfWidthM * 2).toBe(row.width);
      expect(scenario.target.region.halfLengthM * 2).toBe(row.length);
      expect(Object.keys(scenario.spawnByVehicle).sort()).toEqual(['cuv', 'sedan']);
      expect(scenario.regions.setup).toBeDefined();
      expect(scenario.regions.target).toBeDefined();
      expect(scenario.steps.length).toBeGreaterThan(0);
      expect(scenarioNumbersAreFinite(scenario)).toBe(true);

      const colliders = collidersForScenario(scenario);
      const colliderIds = colliders.map(({ id }) => id);
      expect(colliderIds.every(Boolean)).toBe(true);
      expect(new Set(colliderIds).size).toBe(colliderIds.length);
      expect(new Set(scenario.obstacles.map(({ id }) => id)).size)
        .toBe(scenario.obstacles.length);

      const environment = collidersForEnvironment(scenario.environmentId);
      const usableWidth = scenario.environmentId === 'garage'
        ? Math.min(...environment
          .filter(({ id }) => id.endsWith('-rf') || id.endsWith('-rb'))
          .map(({ centerM, halfExtentsM }) => centerM[0] - halfExtentsM[0]))
          - Math.max(...environment
            .filter(({ id }) => id.endsWith('-lf') || id.endsWith('-lb'))
            .map(({ centerM, halfExtentsM }) => centerM[0] + halfExtentsM[0]))
        // Curbs either side of a road (along z on the roadside, along x on two-way): measured
        // across their short axis.
        : 2 * Math.min(...environment
          .filter(({ kind }) => kind === 'curb')
          .map(({ centerM, halfExtentsM }) => {
            const across = halfExtentsM[0] < halfExtentsM[2] ? 0 : 2;
            return Math.abs(centerM[across]) - halfExtentsM[across];
          }));
      expect(usableWidth).toBeGreaterThanOrEqual(6);

      for (const profile of Object.values(profiles)) {
        // Wheel stops sit below both ground clearances: the body passes over them.
        const solids = colliders.filter(({ kind }) => kind !== 'ground' && kind !== 'wheel-stop');
        const spawnPose = poseFromSpawn(scenario.spawnByVehicle[profile.id]);
        const spawnFootprint = footprint(spawnPose, profile);
        const targetFootprint = footprint(poseAtRegion(scenario.target.region, profile), profile);

        expect(footprintInsideRegion(spawnFootprint, scenario.drivingBounds)).toBe(true);
        expect(footprintInsideRegion(targetFootprint, scenario.drivingBounds)).toBe(true);
        expect(footprintInsideRegion(targetFootprint, scenario.target.region, 0.05)).toBe(true);
        for (const solid of solids) {
          expect(polygonsOverlap(spawnFootprint, colliderFootprint(solid))).toBe(false);
          expect(polygonsOverlap(targetFootprint, colliderFootprint(solid))).toBe(false);
        }
      }
    }
  });

  it.each([1, 2, 6] as const)('places one 1.8 x 0.11 x 0.15 m wheel stop in garage stage %s', (stageId) => {
    const { scenarios } = requireScenarioModule();
    // Collider ids keep the pre-renumbering lesson numbers (saved history names them).
    const expected = {
      1: { id: 'stage1-wheel-stop', centerM: [0, 0.055, -6.70] },
      2: { id: 'stage2-wheel-stop', centerM: [0, 0.055, -8.60] },
      6: { id: 'stage4-wheel-stop', centerM: [5.4, 0.055, -8.60] },
    } as const;
    const stops = wheelStops(scenarios[stageId]);
    expect(stops).toEqual([{
      ...expected[stageId], kind: 'wheel-stop', halfExtentsM: [0.9, 0.055, 0.075], yawRad: 0,
    }]);
    for (const other of [3, 4, 5, 7, 8, 9] as const) expect(wheelStops(scenarios[other])).toEqual([]);
  });

  it.each([1, 2, 6] as const)('puts the stage %s tyre-on-stop pose inside the target for both vehicles',
    (stageId) => {
      const { scenarios } = requireScenarioModule();
      const scenario = scenarios[stageId];
      const [stop] = wheelStops(scenario);
      expect(stop).toBeDefined();
      for (const profile of Object.values(profiles)) {
        const { pose, leading } = wheelStopTouchingPose(scenario, stop!, profile);
        expect(leading).toBe(stageId === 1 ? 'front' : 'rear');
        expect(footprintInsideRegion(footprint(pose, profile), scenario.target.region,
          scenario.target.insetM), `stage ${stageId}/${profile.id}`).toBe(true);
      }
    });
  it('every scenario target uses its tier heading tolerance', () => {
    for (const scenario of Object.values(authoredScenarios)) {
      expect(scenario.target.headingToleranceRad, `stage ${scenario.stageId}`)
        .toBeCloseTo(STRICTNESS[scenario.strictness].headingToleranceRad, 9);
    }
  });

  it('pins conditions, tier and guidance per lesson', () => {
    const table = {
      1: ['daytime', 'clear', 'easy', 'full'],
      2: ['noon', 'clear', 'easy', 'full'],
      3: ['daybreak', 'cloudy', 'easy', 'full'],
      4: ['afternoon', 'light-rain', 'easy', 'full'],
      5: ['sunset', 'fog', 'medium', 'reduced'],
      6: ['night', 'clear', 'medium', 'reduced'],
      7: ['afternoon', 'cloudy', 'medium', 'reduced'],
      8: ['night', 'heavy-rain', 'hard', 'reduced'],
      9: ['sunset', 'storm', 'hard', 'on-request'],
    } as const;
    for (const [key, [timeOfDay, weather, strictness, guidance]] of Object.entries(table)) {
      const s = authoredScenarios[Number(key) as StageId];
      expect(s.conditions, key).toEqual({ timeOfDay, weather });
      expect(s.strictness, key).toBe(strictness);
      expect(s.guidance, key).toBe(guidance);
    }
  });

  it('lesson 3 pulls forward into the park lay-by', () => {
    expect(lessonGear(authoredScenarios[3])).toBe('D');
    // Its pedestrian comes up behind on the right and turns off: the learner observes, not gives way.
    expect(messages.goal3).not.toContain('nhường');
    expect(messages.goal3).toContain('người đi bộ');
  });

  it('lesson 5 reverses into the alley bay', () => {
    expect(lessonGear(authoredScenarios[5])).toBe('R');
    // The target is the map's spot (x = 8.6), west of the gap's midpoint: no "evenly spaced" advice.
    for (const key of ['goal5', 'menuStageCaption5', 'menuArtLabel5', 'lessonAlignInBay'] as const) {
      expect(messages[key], key).not.toContain('cách đều');
    }
  });

  it('lesson 7 drives forward into an empty 60 degree bay of row e on the car park ground deck', () => {
    const scenario = authoredScenarios[7];
    expect(lessonGear(scenario)).toBe('D');
    const { region } = scenario.target;
    const rowE = carparkBayRows.find(({ id }) => id === 'e')!;
    expect(region.headingRad).toBeCloseTo(-Math.PI / 3, 9);
    expect(rowE.headingRad).toBeCloseTo(region.headingRad, 9);
    // Centred on one of row e's bays on L0 (y = 0), across its full 2.5 m width.
    const bay = rowE.slots.map((slot) => carparkBay('e', slot, CARPARK_FLOORS_Y[0]))
      .find(({ centerM }) => Math.hypot(centerM[0] - region.centerM[0], centerM[2] - region.centerM[2]) < 1e-9);
    expect(bay, 'target centre on an e-row bay').toBeDefined();
    expect(region.centerM[1]).toBe(0);
    expect(region.halfWidthM).toBe(bay!.halfWidthM);
    // The bay holds none of the map's parked cars (on any deck: their colliders are 2D here).
    for (const prop of carparkLayout.props.filter(({ kind }) => kind === 'parked-car')) {
      expect(Math.hypot(prop.x - region.centerM[0], prop.z - region.centerM[2]), prop.id)
        .toBeGreaterThan(2.5);
    }
  });

  it('lesson 7 starts on L0 with the barrier arm behind and keeps its driving bounds off the ramps', () => {
    const scenario = authoredScenarios[7];
    const colliders = collidersForEnvironment('carpark', undefined, 'lesson');
    const arm = colliders.find(({ id }) => id === 'carpark-barrier-arm')!;
    const ramps = colliders.filter(({ id }) => /^carpark-ramp-/.test(id));
    expect(ramps.length).toBeGreaterThan(0);
    for (const profile of Object.values(profiles)) {
      const spawn = scenario.spawnByVehicle[profile.id];
      // On the ground deck, facing north (-Z) up aisle B.
      expect(spawn.positionM[1]).toBe(profile.centerOfMassHeightM);
      expect(spawn.yawRad).toBe(0);
      expect(spawn.positionM[0]).toBeGreaterThan(7.5);
      expect(spawn.positionM[0]).toBeLessThan(11.9);
      // The arm lies across the street opening a few metres behind the rear bumper.
      const rearBumperZ = spawn.positionM[2] + profile.frontWeightFraction * profile.wheelbaseM
        + profile.rearOverhangM;
      const armFrontZ = arm.centerM[2] - arm.halfExtentsM[2];
      expect(armFrontZ - rearBumperZ, profile.id).toBeGreaterThan(0.5);
      expect(armFrontZ - rearBumperZ, profile.id).toBeLessThan(4);
      // A small roll-back at the spawn stays inside the driving bounds (heading 0: +Z is behind).
      const boundsRearZ = scenario.drivingBounds.centerM[2] + scenario.drivingBounds.halfLengthM;
      expect(boundsRearZ - rearBumperZ, profile.id).toBeGreaterThanOrEqual(0.4);
      expect(boundsRearZ, profile.id).toBeLessThan(armFrontZ);
    }
    const { centerM, halfWidthM, halfLengthM, headingRad } = scenario.drivingBounds;
    const bounds = orientedRectangle(centerM, halfWidthM, halfLengthM, headingRad);
    for (const ramp of ramps) {
      expect(polygonsOverlap(bounds, colliderFootprint(ramp)), ramp.id).toBe(false);
    }
  });

  it('lesson 7 leaves at least 0.5 m of driving bounds either side of the car at the spawn', () => {
    const scenario = authoredScenarios[7];
    const { centerM, halfWidthM, headingRad } = scenario.drivingBounds;
    expect(headingRad).toBe(0);
    for (const profile of Object.values(profiles)) {
      const xs = footprint(poseFromSpawn(scenario.spawnByVehicle[profile.id]), profile).map(([x]) => x);
      expect(Math.min(...xs) - (centerM[0] - halfWidthM), `${profile.id} west`).toBeGreaterThanOrEqual(0.5);
      expect(centerM[0] + halfWidthM - Math.max(...xs), `${profile.id} east`).toBeGreaterThanOrEqual(0.5);
    }
  });

  it('lesson 8 leaves at least 4 m of driving bounds ahead of the spawn, short of parked car 3', () => {
    const scenario = authoredScenarios[8];
    const { centerM, halfLengthM, headingRad } = scenario.drivingBounds;
    expect(headingRad).toBeCloseTo(-Math.PI / 2, 9);
    const boundsFrontX = centerM[0] + halfLengthM;
    const cars = twoWayLayout.props.filter(({ kind }) => kind === 'parked-car')
      .sort((a, b) => a.x - b.x);
    expect(boundsFrontX).toBeLessThan(cars[2]!.x - 2.3);
    for (const profile of Object.values(profiles)) {
      const xs = footprint(poseFromSpawn(scenario.spawnByVehicle[profile.id]), profile).map(([x]) => x);
      expect(boundsFrontX - Math.max(...xs), profile.id).toBeGreaterThanOrEqual(4);
    }
  });

  it('lesson 8 reverses into the first north-kerb gap of the two-way street, 0.23 m off the kerb', () => {
    const scenario = authoredScenarios[8];
    expect(lessonGear(scenario)).toBe('R');
    const { region, curbId, curbGapRangeM } = scenario.target;
    expect(curbId).toBe('two-way-curb-north');
    expect(curbGapRangeM).toEqual([0.15, 0.30]);
    expect(region.headingRad).toBeCloseTo(-Math.PI / 2, 9);
    // The map's first gap, between parked cars 1 and 2 (x = -6.9..0.1).
    const cars = twoWayLayout.props.filter(({ kind }) => kind === 'parked-car')
      .sort((a, b) => a.x - b.x);
    const gap = twoWayLayout.parkingSpots[0]!;
    const rearCarNose = cars[0]!.x + 2.3;
    const frontCarTail = cars[1]!.x - 2.3;
    expect(gap.centerM[0]).toBeCloseTo((rearCarNose + frontCarTail) / 2, 9);
    // Rear end flush with car 1's nose, inside the gap; 2.6 m wide (the gap's 2.4 m cannot hold a
    // car at the hard tier's 5 degrees), reaching past the kerb face rather than into the road.
    expect(region.centerM[0] - region.halfLengthM).toBeCloseTo(rearCarNose, 9);
    expect(region.centerM[0] + region.halfLengthM).toBeLessThan(frontCarTail);
    expect(region.halfWidthM).toBe(1.3);
    expect(region.centerM[2] + region.halfWidthM).toBeGreaterThan(3);
    expect(region.centerM[2] - region.halfWidthM)
      .toBeGreaterThanOrEqual(gap.centerM[2] - gap.halfWidthM - 0.02);
    // Centred there, the body (1.8 m wide) stands within the curb-gap range of the kerb face.
    const kerb = collidersForEnvironment('two-way').find(({ id }) => id === curbId)!;
    const kerbFaceZ = kerb.centerM[2] - kerb.halfExtentsM[2];
    for (const profile of Object.values(profiles)) {
      const gapM = kerbFaceZ - (region.centerM[2] + profile.bodySizeM[0] / 2);
      expect(gapM, profile.id).toBeGreaterThanOrEqual(0.15);
      expect(gapM, profile.id).toBeLessThanOrEqual(0.30);
      // Spawned heading +X beside parked car 2, clear of it.
      const spawn = scenario.spawnByVehicle[profile.id];
      expect(spawn.yawRad).toBeCloseTo(-Math.PI / 2, 9);
      expect(spawn.positionM[0]).toBeGreaterThan(frontCarTail);
      expect(spawn.positionM[0]).toBeLessThan(cars[1]!.x + 2.3);
    }
  });

  it('lesson 8 has pedestrians, not an oncoming car: one crossing behind, one on the kerb side', () => {
    const scenario = authoredScenarios[8];
    expect(scenario.actors.map(({ actor }) => actor.kind)).toEqual(['pedestrian', 'pedestrian']);
    const crossing = scenario.actors.find(({ trigger }) => trigger === 'reverse-selected')!;
    expect(crossing.side).toBe('rear');
    expect(crossing.actor.path.every(([x]) => x === twoWayCrossings.midBlockX)).toBe(true);
    const sidewalk = scenario.actors.find(({ trigger }) => trigger === 'indicator-right')!;
    expect(sidewalk.side).toBe('right');
    expect(sidewalk.actor.path.every(([, z]) => z > 3.3)).toBe(true);
    for (const key of ['goal8', 'menuStageCaption8', 'menuArtLabel8'] as const) {
      expect(messages[key], key).not.toMatch(/ngược chiều|xe đi tới/);
    }
  });

  it('every kerb lesson can be completed centred in its target, against its real kerb', () => {
    const kerbLessons = Object.values(authoredScenarios).filter(({ target }) => target.curbId !== null);
    expect(kerbLessons.map(({ stageId }) => stageId)).toEqual([4, 8, 9]);
    for (const scenario of kerbLessons) {
      const kerb = collidersForEnvironment(scenario.environmentId)
        .find(({ id }) => id === scenario.target.curbId)!;
      expect(kerb, `stage ${scenario.stageId} kerb`).toBeDefined();
      for (const profile of Object.values(profiles)) {
        const pose = poseAtRegion(scenario.target.region, profile);
        const telemetry = {
          simulationTimeS: 1, vehicleId: profile.id, pose, headingRad: scenario.target.region.headingRad,
          signedSpeedMps: 0, totalSpeedMps: 0, angularSpeedRadps: 0, steeringWheelRad: 0,
          frontWheelAnglesRad: [0, 0], gear: 'P', parkingBrake: true, headlights: false, wipers: false, ignition: false, seatbelt: false, hazard: false,
          indicator: 'off', brake: 1,
        } as const;
        expect(updateParking(telemetry, profile, scenario.target, kerb, 0, 0.1).eligible,
          `stage ${scenario.stageId}/${profile.id}`).toBe(true);
      }
    }
  });

  it('lesson 9 starts wholly right of the left lane, with its setup region round the spawn', () => {
    const scenario = authoredScenarios[9];
    for (const profile of Object.values(profiles)) {
      const spawn = scenario.spawnByVehicle[profile.id];
      const xs = footprint(poseFromSpawn(spawn), profile).map(([x]) => x);
      expect(Math.min(...xs), profile.id).toBeGreaterThan(-1.35);
      expect(spawn.positionM[2]).toBe(-7.32);
      expect(spawn.yawRad).toBe(0);
      expect(scenario.regions.setup!.centerM[0]).toBe(spawn.positionM[0]);
    }
  });

  it('leaves lesson 4 as authored on the old street', () => {
    const { spawnByVehicle, target, drivingBounds, obstacles } = authoredScenarios[4];
    expect(spawnByVehicle).toEqual({
      sedan: { positionM: [0, profiles.sedan.centerOfMassHeightM, -7.1], yawRad: 0 },
      cuv: { positionM: [0, profiles.cuv.centerOfMassHeightM, -7.1], yawRad: 0 },
    });
    expect(target).toEqual({
      region: { centerM: [2.9, 0, 0], halfWidthM: 1.25, halfLengthM: 3.5, headingRad: 0 },
      insetM: 0.05, stationaryDwellS: 2, curbId: 'roadside-curb-right', curbGapRangeM: [0.15, 0.30],
      headingToleranceRad: STRICTNESS.easy.headingToleranceRad,
    });
    expect(drivingBounds).toEqual({ centerM: [0, 0, 0], halfWidthM: 4.35, halfLengthM: 15.5, headingRad: 0 });
    expect(obstacles).toEqual([
      { id: 'stage3-parked-rear', kind: 'obstacle', centerM: [2.9, 0.8, -10], halfExtentsM: [0.9, 0.8, 2.3], yawRad: 0 },
      { id: 'stage3-parked-front', kind: 'obstacle', centerM: [2.9, 0.8, 10], halfExtentsM: [0.9, 0.8, 2.3], yawRad: 0 },
    ]);
  });

  it('pins the roadside kerb gap for lessons 4 and 9 (kerbs along z, gap across x)', () => {
    for (const stageId of [4, 9] as const) {
      const scenario = authoredScenarios[stageId];
      const kerb = collidersForEnvironment('roadside').find(({ id }) => id === scenario.target.curbId)!;
      const kerbFaceX = kerb.centerM[0] - kerb.halfExtentsM[0];
      const [cx, , cz] = scenario.target.region.centerM;
      for (const profile of Object.values(profiles)) {
        for (let offset = -0.2; offset <= 0.2 + 1e-9; offset += 0.01) {
          const x = cx + offset;
          const pose = { positionM: [x, profile.centerOfMassHeightM, cz] as const, rotation: [0, 0, 0, 1] as const };
          const telemetry = {
            simulationTimeS: 1, vehicleId: profile.id, pose, headingRad: 0,
            signedSpeedMps: 0, totalSpeedMps: 0, angularSpeedRadps: 0, steeringWheelRad: 0,
            frontWheelAnglesRad: [0, 0], gear: 'P', parkingBrake: true, headlights: false, wipers: false, ignition: false, seatbelt: false, hazard: false,
            indicator: 'off', brake: 1,
          } as const;
          // Inside the target (mirrors within the inset) and body 0.15-0.30 m off the kerb face.
          const mirrorHalf = profile.mirrorWidthM / 2;
          const inTarget = Math.abs(offset) + mirrorHalf
            <= scenario.target.region.halfWidthM - scenario.target.insetM + 1e-8;
          const gapM = kerbFaceX - (x + profile.bodySizeM[0] / 2);
          const expected = inTarget && gapM >= 0.15 - 1e-8 && gapM <= 0.30 + 1e-8;
          expect(updateParking(telemetry, profile, scenario.target, kerb, 0, 0.1).eligible,
            `stage ${stageId}/${profile.id} x=${x.toFixed(2)}`).toBe(expected);
        }
      }
    }
  });
});
