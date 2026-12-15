import { describe, expect, it } from 'vitest';
import type { StageId } from '../contracts';
import { collidersForEnvironment } from '../world/colliders';
import { orientedRectangle } from '../world/footprint';
import { profiles } from '../vehicle/profiles';
import { vi as messages } from '../messages';
import { scenarios as authoredScenarios } from './scenarios';
import { STRICTNESS } from './strictness';
import { lessonGear } from './lesson-direction';
import { CARPARK_FLOORS_Y, carparkBay, carparkBayRows, carparkLayout } from '../world/maps/carpark';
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
  it('every step has a short, non-empty title', () => {
    for (const scenario of Object.values(authoredScenarios)) {
      for (const step of scenario.steps) {
        const title = messages[step.titleKey];
        expect(title, step.id).toBeTruthy();
        expect(title.length, step.id).toBeLessThanOrEqual(32);
      }
    }
  });

  it('defines eight correctly sized lessons with clear spawns and parking envelopes', async () => {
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
      { stageId: 9, environment: 'roadside', width: 2.5, length: 6.5 },
    ] as const;

    expect(Object.keys(scenarios).map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 9]);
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
        : 2 * Math.min(...environment
          .filter(({ kind }) => kind === 'curb')
          .map(({ centerM, halfExtentsM }) => Math.abs(centerM[0]) - halfExtentsM[0]));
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
    for (const other of [3, 4, 5, 7, 9] as const) expect(wheelStops(scenarios[other])).toEqual([]);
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
    const arm = collidersForEnvironment('carpark').find(({ id }) => id === 'carpark-barrier-arm')!;
    const ramps = collidersForEnvironment('carpark').filter(({ id }) => /^carpark-ramp-/.test(id));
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
});
