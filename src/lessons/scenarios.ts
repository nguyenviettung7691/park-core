import type {
  Checkpoint,
  LessonStep,
  MessageKey,
  OrientedRegion,
  ParkingTarget,
  ScenarioCollider,
  ScenarioDefinition,
  SpawnPose,
  StageId,
  Vec3Data,
} from '../contracts';
import { STRICTNESS } from './strictness';
import { profiles } from '../vehicle/profiles';
import {
  GARAGE_CAR_MPS,
  ROADSIDE_CAR_MPS,
  car,
  offsetDetour,
  pedestrian,
  turnBackDetour,
  waitDetour,
} from '../world/actor-schedules';
import { carparkBay } from '../world/maps/carpark';

const garageBounds: OrientedRegion = {
  centerM: [0, 0, 0],
  halfWidthM: 8.5,
  halfLengthM: 13.5,
  headingRad: 0,
};

const roadsideBounds: OrientedRegion = {
  centerM: [0, 0, 0],
  halfWidthM: 4.35,
  halfLengthM: 15.5,
  headingRad: 0,
};

function region(
  x: number,
  z: number,
  halfWidthM: number,
  halfLengthM: number,
  headingRad = 0,
): OrientedRegion {
  return { centerM: [x, 0, z], halfWidthM, halfLengthM, headingRad };
}

function spawns(x: number, z: number, yawRad: number): Readonly<Record<'sedan' | 'cuv', SpawnPose>> {
  return {
    sedan: { positionM: [x, profiles.sedan.centerOfMassHeightM, z], yawRad },
    cuv: { positionM: [x, profiles.cuv.centerOfMassHeightM, z], yawRad },
  };
}

type TargetSpec = Omit<ParkingTarget, 'headingToleranceRad'>;

/** Builds a scenario; the target's heading tolerance comes from the scenario's strictness tier. */
function scenario(def: Omit<ScenarioDefinition, 'target'> & { readonly target: TargetSpec }): ScenarioDefinition {
  return {
    ...def,
    target: { ...def.target, headingToleranceRad: STRICTNESS[def.strictness].headingToleranceRad },
  };
}

function target(
  x: number,
  z: number,
  widthM: number,
  lengthM: number,
  headingRad: number,
  curbId: string | null = null,
): TargetSpec {
  return {
    region: region(x, z, widthM / 2, lengthM / 2, headingRad),
    insetM: 0.05,
    stationaryDwellS: 2,
    curbId,
    curbGapRangeM: curbId ? [0.15, 0.30] : null,
  };
}

function box(
  id: string,
  centerM: Vec3Data,
  halfExtentsM: Vec3Data,
  kind: ScenarioCollider['kind'] = 'obstacle',
): ScenarioCollider {
  return { id, kind, centerM, halfExtentsM, yawRad: 0 };
}

// Concrete wheel stop, 1.8 x 0.11 x 0.15 m (below both ground clearances). Positions are the middle
// of the windows where both vehicles' tyre-on-stop poses lie inside the target with its inset.
const WHEEL_STOP_HALF_M: Vec3Data = [0.9, 0.055, 0.075];
const wheelStop = (id: string, x: number, z: number): ScenarioCollider =>
  box(id, [x, WHEEL_STOP_HALF_M[1], z], WHEEL_STOP_HALF_M, 'wheel-stop');

function step(
  id: string,
  titleKey: MessageKey,
  instructionKey: MessageKey,
  highlightId: string | null,
  required: readonly Checkpoint[],
  alternativeRegionId: string | null = null,
): LessonStep {
  return { id, titleKey, instructionKey, highlightId, required, alternativeRegionId };
}

// Car park L0, row e bay 3 (the map's own empty spot): 60 degrees off aisle B, nose in.
const LESSON7_BAY = carparkBay('e', 3, 0);

const scenarios: Readonly<Record<StageId, ScenarioDefinition>> = Object.freeze({
  1: scenario({
    stageId: 1,
    environmentId: 'garage',
    titleKey: 'stage1',
    spawnByVehicle: spawns(0, 9, 0),
    drivingBounds: garageBounds,
    regions: {
      setup: region(0, 9, 3, 2.5),
      target: region(0, -5, 1.5, 3),
    },
    target: target(0, -5, 3, 6, 0),
    steps: [
      step('survey-space', 'stepTitleSurveySpace', 'lessonSurveySpace', 'setup',
        [{ kind: 'seatbelt', buckled: true }, { kind: 'region', regionId: 'setup' }], 'target'),
      step('select-drive', 'stepTitleSelectDrive', 'lessonApproachForward', 'target',
        [{ kind: 'gear', gear: 'D' }, { kind: 'parking-brake', applied: false }], 'target'),
      step('secure-vehicle', 'stepTitleEnterAndSecure', 'lessonSecureVehicle', 'target', [
        { kind: 'region', regionId: 'target' },
        { kind: 'gear', gear: 'P' },
        { kind: 'parking-brake', applied: true },
        { kind: 'ignition', on: false },
      ]),
    ],
    guidance: 'full',
    conditions: { timeOfDay: 'daytime', weather: 'clear' },
    strictness: 'easy',
    actors: [{
      actor: pedestrian('ped-stage1-aisle', [[-1.9, 14.2], [-1.9, 2], [-9, 2]], turnBackDetour),
      trigger: 'moving-off', delayS: 0, checkMoment: 'moving-off', side: 'left',
    }],
    obstacles: [
      box('stage1-parked-left', [-3.4, 0.8, -5], [0.9, 0.8, 2.2]),
      box('stage1-parked-right', [3.4, 0.8, -5], [0.9, 0.8, 2.2]),
      wheelStop('stage1-wheel-stop', 0, -6.70),
    ],
  }),
  2: scenario({
    stageId: 2,
    environmentId: 'garage',
    titleKey: 'stage2',
    spawnByVehicle: spawns(0, 10, Math.PI),
    drivingBounds: garageBounds,
    regions: {
      setup: region(0, 10, 3, 2.5, Math.PI),
      target: region(0, -7, 1.4, 2.75, Math.PI),
    },
    target: target(0, -7, 2.8, 5.5, Math.PI),
    steps: [
      step('approach-space', 'stepTitleApproachStart', 'lessonSurveySpace', 'setup',
        [{ kind: 'seatbelt', buckled: true }, { kind: 'region', regionId: 'setup' }], 'target'),
      step('stop-and-check', 'stepTitleStopAndCheck', 'lessonStopBeforeReverse', 'setup', [
        { kind: 'stopped', dwellS: 0.5 },
        { kind: 'acknowledgement' },
      ], 'target'),
      step('select-reverse', 'stepTitleSelectReverse', 'lessonConfirmSurroundings', 'target', [
        { kind: 'gear', gear: 'R' },
        { kind: 'parking-brake', applied: false },
      ], 'target'),
      step('reverse-and-secure', 'stepTitleReverseAndSecure', 'lessonReverseIntoBay', 'target', [
        { kind: 'region', regionId: 'target' },
        { kind: 'gear', gear: 'P' },
        { kind: 'parking-brake', applied: true },
        { kind: 'ignition', on: false },
      ]),
    ],
    guidance: 'full',
    conditions: { timeOfDay: 'noon', weather: 'clear' },
    strictness: 'easy',
    actors: [{
      actor: pedestrian('ped-stage2-crossing', [[-9, -3], [9, -3]], turnBackDetour),
      trigger: 'reverse-selected', delayS: 1.5, checkMoment: 'reverse', side: 'rear',
    }],
    obstacles: [
      box('stage2-parked-left', [-3.2, 0.8, -7], [0.8, 0.8, 2.2]),
      box('stage2-parked-right', [3.2, 0.8, -7], [0.8, 0.8, 2.2]),
      wheelStop('stage2-wheel-stop', 0, -8.60),
    ],
  }),
  // Park road along x, traffic on the right: the learner heads +X in the lane at z = 1.25 and pulls
  // forward into the north gravel lay-by (x = -10..4, z = 2.5..8.5). One forward S-curve of radius
  // 5 m covers the 2.75 m sideways step in 6.89 m, so the bay centre is 6.9 m ahead of the spawn.
  3: scenario({
    stageId: 3,
    environmentId: 'park',
    titleKey: 'stage3',
    spawnByVehicle: spawns(-10.5, 1.25, -Math.PI / 2),
    // The road (both lanes) and the lay-by, short of the verge trees at x = -14.5 and x = 9 and
    // of the footpath at x = 6.
    drivingBounds: region(-4.5, 3, 5.5, 9.5, -Math.PI / 2),
    regions: {
      setup: region(-10.5, 1.25, 1.5, 3, -Math.PI / 2),
      target: region(-3.6, 4, 1.3, 3, -Math.PI / 2),
    },
    target: target(-3.6, 4, 2.6, 6, -Math.PI / 2),
    steps: [
      step('signal-and-survey', 'stepTitleSignalRight', 'lessonSignalRight', 'setup',
        [{ kind: 'seatbelt', buckled: true }, { kind: 'indicator', value: 'right' }], 'target'),
      step('select-drive', 'stepTitleSelectDrive', 'lessonApproachForward', 'target',
        [{ kind: 'gear', gear: 'D' }, { kind: 'parking-brake', applied: false }], 'target'),
      step('enter-and-secure', 'stepTitleEnterAndSecure', 'lessonPullIntoLayBy', 'target', [
        { kind: 'region', regionId: 'target' },
        { kind: 'gear', gear: 'P' },
        { kind: 'parking-brake', applied: true },
        { kind: 'ignition', on: false },
      ]),
    ],
    guidance: 'full',
    conditions: { timeOfDay: 'daybreak', weather: 'cloudy' },
    strictness: 'easy',
    actors: [{
      // Comes up the north verge behind the learner's right (in the mirror and over the shoulder
      // as the indicator goes on), then turns off into the park short of the lay-by.
      actor: pedestrian('ped-lesson3-verge', [[-15, 3.1], [-12, 3.1], [-12, 9.2]], turnBackDetour),
      trigger: 'indicator-right', delayS: 0, checkMoment: 'signal-right', side: 'right',
    }],
    obstacles: [],
  }),
  4: scenario({
    stageId: 4,
    environmentId: 'roadside',
    titleKey: 'stage4',
    spawnByVehicle: spawns(0, -7.1, 0),
    drivingBounds: roadsideBounds,
    regions: {
      setup: region(0, -7.1, 1.8, 1.8),
      target: region(2.9, 0, 1.25, 3.5),
    },
    target: target(2.9, 0, 2.5, 7, 0, 'roadside-curb-right'),
    steps: [
      step('signal-and-survey', 'stepTitleSignalRight', 'lessonSignalRight', 'setup',
        [{ kind: 'seatbelt', buckled: true }, { kind: 'indicator', value: 'right' }], 'target'),
      step('set-parallel', 'stepTitleSetParallel', 'lessonSetParallel', 'setup', [
        { kind: 'region', regionId: 'setup' },
        { kind: 'stopped', dwellS: 0.5 },
        { kind: 'acknowledgement' },
      ], 'target'),
      step('reverse-into-space', 'stepTitleSelectReverse', 'lessonReverseParallel', 'target', [
        { kind: 'gear', gear: 'R' },
        { kind: 'parking-brake', applied: false },
      ], 'target'),
      step('align-and-secure', 'stepTitleAlignAndSecure', 'lessonCorrectAlignment', 'target', [
        { kind: 'region', regionId: 'target' },
        { kind: 'gear', gear: 'P' },
        { kind: 'parking-brake', applied: true },
        { kind: 'ignition', on: false },
      ]),
    ],
    guidance: 'full',
    conditions: { timeOfDay: 'afternoon', weather: 'light-rain' },
    strictness: 'easy',
    actors: [{
      actor: car('car-stage3-behind', [[-2.35, 18.5], [-2.35, -18.5]], ROADSIDE_CAR_MPS,
        offsetDetour(0.5)),
      trigger: 'indicator-right', delayS: 0, checkMoment: 'signal-right', side: 'left',
    }],
    obstacles: [
      box('stage3-parked-rear', [2.9, 0.8, -10], [0.9, 0.8, 2.3]),
      box('stage3-parked-front', [2.9, 0.8, 10], [0.9, 0.8, 2.3]),
    ],
  }),
  // Alley cross lane (z = -3.6..-0.4 between house fronts), heading +X with the parallel bay on the
  // right (z = -0.4..2.2): the map's parked car (x = 0.3..4.9) is behind the space and house n7
  // (x = 13.6) ends it. One reverse S-curve of radius 5 m covers the 2.45 m sideways step in
  // 6.56 m. Starting on the bay side of the lane keeps the swinging front clear of house c4 at the
  // mouth of lane C (x = 14.8, z = -3.6) and the mirror clear of n7's front: ~0.13 m each.
  // So the front right sensor reads STOP at the start (0.29 m to n7). The start stays all the same (#176): the
  // sedan's front clears the far side by almost nothing while it swings, and 2 cm further from n7 already loses
  // 45 of the 155 timings of the user guide's keyboard steps (of 350 tried) that park the sedan; 3 cm loses 75.
  5: scenario({
    stageId: 5,
    environmentId: 'alley',
    titleKey: 'stage5',
    spawnByVehicle: spawns(15.16, -1.55, -Math.PI / 2),
    // The cross lane and the bay from x = 0 to the end wall (x = 19.2).
    drivingBounds: region(9.6, -0.7, 2.9, 9.6, -Math.PI / 2),
    regions: {
      setup: region(15.16, -1.55, 1.2, 2, -Math.PI / 2),
      target: region(8.6, 0.9, 1.3, 2.8, -Math.PI / 2),
    },
    // The bay's full depth (z = -0.4..2.2), so a mirror-wide car a few degrees off square fits.
    target: target(8.6, 0.9, 2.6, 5.6, -Math.PI / 2),
    steps: [
      step('signal-and-survey', 'stepTitleSignalRight', 'lessonSignalRight', 'setup',
        [{ kind: 'seatbelt', buckled: true }, { kind: 'indicator', value: 'right' }], 'target'),
      step('set-parallel', 'stepTitleSetParallel', 'lessonSetParallelHazard', 'setup', [
        { kind: 'hazard', on: true },
        { kind: 'region', regionId: 'setup' },
        { kind: 'stopped', dwellS: 0.5 },
        { kind: 'acknowledgement' },
      ], 'target'),
      step('reverse-into-space', 'stepTitleSelectReverse', 'lessonReverseParallel', 'target', [
        { kind: 'gear', gear: 'R' },
        { kind: 'parking-brake', applied: false },
      ], 'target'),
      step('align-and-secure', 'stepTitleAlignAndSecure', 'lessonAlignInBay', 'target', [
        { kind: 'region', regionId: 'target' },
        { kind: 'gear', gear: 'P' },
        { kind: 'parking-brake', applied: true },
        { kind: 'hazard', on: false },
        { kind: 'ignition', on: false },
      ]),
    ],
    guidance: 'reduced',
    conditions: { timeOfDay: 'sunset', weather: 'fog' },
    strictness: 'medium',
    actors: [{
      // Steps out of lane C just behind the learner as reverse goes in, then walks off west along
      // the south side of the cross lane, through the path the car is about to take.
      actor: pedestrian('ped-lesson5-lane', [[11.6, -5.5], [11.6, -2.9], [-0.6, -2.9]],
        turnBackDetour),
      trigger: 'reverse-selected', delayS: 0, checkMoment: 'reverse', side: 'rear',
    }],
    obstacles: [],
  }),
  6: scenario({
    stageId: 6,
    environmentId: 'garage',
    titleKey: 'stage6',
    spawnByVehicle: spawns(5.4, 9, Math.PI),
    drivingBounds: garageBounds,
    regions: {
      setup: region(5.4, 9, 2.5, 2.5, Math.PI),
      target: region(5.4, -7, 1.3, 2.65, Math.PI),
    },
    target: target(5.4, -7, 2.6, 5.3, Math.PI),
    steps: [
      step('assess-pillars', 'stepTitleAssessPillars', 'lessonAssessPillars', 'setup',
        [{ kind: 'seatbelt', buckled: true }, { kind: 'region', regionId: 'setup' }], 'target'),
      step('stop-and-select-reverse', 'stepTitleStopAndReverse', 'lessonStopBeforeReverse',
        'setup', [
        { kind: 'stopped', dwellS: 0.5 },
        { kind: 'gear', gear: 'R' },
        { kind: 'parking-brake', applied: false },
      ], 'target'),
      step('check-clearance', 'stepTitleReverseAndSecure', 'lessonPauseAndCheck', 'target', [
        { kind: 'region', regionId: 'target' },
        { kind: 'gear', gear: 'P' },
        { kind: 'parking-brake', applied: true },
        { kind: 'ignition', on: false },
      ]),
    ],
    guidance: 'reduced',
    conditions: { timeOfDay: 'night', weather: 'clear' },
    strictness: 'medium',
    actors: [{
      actor: car('car-stage4-aisle', [[-12.2, -1], [12.2, -1]], GARAGE_CAR_MPS, turnBackDetour),
      trigger: 'reverse-selected', delayS: 0, checkMoment: 'reverse', side: 'rear',
    }],
    obstacles: [
      box('stage4-adjacent-vehicle', [2.7, 0.8, -7], [0.7, 0.8, 2.1]),
      wheelStop('stage4-wheel-stop', 5.4, -8.60),
    ],
  }),
  // Car park ground deck (L0): northbound up aisle B (x = 7.5..11.9) from beside the ticket barrier,
  // turning right into a 60-degree bay of row e. The spawn keeps to the west side of the aisle so the
  // straight - 5 m arc - straight route has a ~2.4 m final straight along the bay; it starts north of
  // the south cross aisle (z = 17.45..21.75), the barrier arm ~3 m behind the rear bumper.
  7: scenario({
    stageId: 7,
    environmentId: 'carpark',
    titleKey: 'stage7',
    spawnByVehicle: spawns(8.8, 16, 0),
    // Aisle B from 0.4 m behind the spawn's rear bumper north past the bay, and row e's bays east of
    // it (to x = 17.6, short of the east parapet); all on L0, well east of the ramp strip. The south
    // edge (z = 18.9) stops short of the passing car's line (z = 20, its box from z = 18.94), which
    // cannot move further south past the barrier housing (from z = 21.15). The west edge (x = 7.2)
    // runs 0.3 m into row ie's painted bays (empty on L0) so the spawn's mirror (x = 7.78) has
    // 0.58 m to drift; it clips the aisle-corner pillar i-se (x = 7.1..7.5, z = 17.05..17.45), but
    // touching that is a collision failure, which is checked before the bounds.
    drivingBounds: region(12.4, 5.8, 5.2, 13.1),
    regions: {
      setup: region(8.8, 16, 1.5, 2.5),
      target: region(LESSON7_BAY.centerM[0], LESSON7_BAY.centerM[2], 1.25, 2.6, LESSON7_BAY.headingRad),
    },
    // The bay's width; 0.2 m longer than its 5 m because the witness and the driver end with the car's
    // centre of mass on the bay's centre: the sedan's COM is 2.485 m from its rear bumper and 2.115 m
    // from its nose, so centred there it needs 2 x 2.485 m plus the 0.05 m inset either end. Its
    // tail then stands 0.1 m into the aisle, as a real one does.
    target: target(LESSON7_BAY.centerM[0], LESSON7_BAY.centerM[2], 2.5, 5.2, LESSON7_BAY.headingRad),
    steps: [
      step('signal-and-survey', 'stepTitleSignalRight', 'lessonSignalRight', 'setup',
        [{ kind: 'seatbelt', buckled: true }, { kind: 'indicator', value: 'right' }], 'target'),
      step('select-drive', 'stepTitleSelectDrive', 'lessonApproachForward', 'target',
        [{ kind: 'gear', gear: 'D' }, { kind: 'parking-brake', applied: false }], 'target'),
      step('turn-in-and-secure', 'stepTitleEnterAndSecure', 'lessonEnterAngledBay', 'target', [
        { kind: 'region', regionId: 'target' },
        { kind: 'gear', gear: 'P' },
        { kind: 'parking-brake', applied: true },
        { kind: 'ignition', on: false },
      ]),
    ],
    guidance: 'reduced',
    conditions: { timeOfDay: 'afternoon', weather: 'cloudy' },
    strictness: 'medium',
    actors: [{
      // Drives east along the south cross aisle just behind the learner's rear bumper as the
      // indicator goes on (aisle B has no room to pass the learner), into the pocket east of aisle B.
      actor: car('car-lesson7-aisle', [[-4, 20], [15.3, 20]], GARAGE_CAR_MPS, turnBackDetour),
      trigger: 'indicator-right', delayS: 0, checkMoment: 'signal-right', side: 'rear',
    }],
    obstacles: [],
  }),
  // Two-way street (road along x, kerb faces at z = +/-3), heading +X; parked cars hug the north
  // (right) kerb at x = -11.5..-6.9, 0.1..4.7 and 11.7..16.3. The learner stops beside car 2,
  // 0.6 m off it, and reverses one S-curve of radius 5 m (2.32 m sideways in 6.40 m) into the gap
  // behind it (x = -6.9..0.1). The spawn straddles the centre line (about 1.35 m into the oncoming
  // lane) because the reverse S-curve beside parked car 2 needs that room.
  8: scenario({
    stageId: 8,
    environmentId: 'two-way',
    titleKey: 'stage8',
    spawnByVehicle: spawns(2.2, -0.45, -Math.PI / 2),
    // Both lanes from car 1's nose (x = -6.9) to x = 9.5, 2.2 m short of car 3's tail, so the
    // learner can pull ~5 m forward to choose a starting position; out to the target's kerb-side
    // edge (z = 3.17): the mirror-wide tail swings to z = 2.97 on the way in.
    drivingBounds: region(1.3, 0.085, 3.085, 8.2, -Math.PI / 2),
    regions: {
      setup: region(2.2, -0.45, 1.5, 2, -Math.PI / 2),
      target: region(-4.2, 1.87, 1.3, 2.7, -Math.PI / 2),
    },
    // Not the map gap (x = -3.4, z = 1.78, 2.4 x 6.8 m): the witness and the driver end with the
    // car's centre of mass on the target's, and centred at x = -3.4 the front swings into car 2's
    // tail on the way in (the sedan clears it ending at x = -3.93..-4.42). So the target is 5.4 m
    // long, its rear end flush with car 1's nose (x = -6.9). It is 2.6 m wide, as on lesson 5, and
    // reaches 0.17 m past the kerb face, so an end pose a few degrees off square fits within the
    // hard tier's 5 degrees: the gap's 2.4 m (2.3 m inside the insets) holds a mirror-wide car
    // 3 degrees off only within +/-0.02 m of the centre line, and not at all at 5 degrees
    // (2 x (1.02 + 2.115 sin 5 deg) = 2.41 m). The browser driver ends this S-curve ~3 degrees off.
    // Centred at z = 1.87 the body stands 0.23 m off the kerb, inside lesson 4's 0.15-0.30 m curb
    // gap (z = 1.78 gives 0.32 m); above z = 1.89 the mirror-wide tail would touch the kerb on the
    // swing in (it reaches 0.08 m past its end line).
    target: target(-4.2, 1.87, 2.6, 5.4, -Math.PI / 2, 'two-way-curb-north'),
    steps: [
      step('signal-and-survey', 'stepTitleSignalRight', 'lessonSignalRight', 'setup',
        [{ kind: 'seatbelt', buckled: true }, { kind: 'indicator', value: 'right' }], 'target'),
      step('set-parallel', 'stepTitleSetParallel', 'lessonSetParallelHazard', 'setup', [
        { kind: 'hazard', on: true },
        { kind: 'region', regionId: 'setup' },
        { kind: 'stopped', dwellS: 0.5 },
        { kind: 'acknowledgement' },
      ], 'target'),
      step('reverse-into-space', 'stepTitleSelectReverse', 'lessonReverseParallel', 'target', [
        { kind: 'gear', gear: 'R' },
        { kind: 'parking-brake', applied: false },
      ], 'target'),
      step('align-and-secure', 'stepTitleAlignAndSecure', 'lessonAlignAtKerb', 'target', [
        { kind: 'region', regionId: 'target' },
        { kind: 'gear', gear: 'P' },
        { kind: 'parking-brake', applied: true },
        { kind: 'hazard', on: false },
        { kind: 'ignition', on: false },
      ]),
    ],
    guidance: 'reduced',
    conditions: { timeOfDay: 'night', weather: 'heavy-rain' },
    strictness: 'hard',
    // No oncoming car: beside the parked row a stopped learner leaves no room for one to pass
    // (4.18 m from car 2 to the south kerb face against 2.06 + 2.12 m of mirrors), and lesson
    // actors are checked at or behind the driver's eye 1 s after they appear, so an oncoming car
    // would pop up a few metres ahead of the bonnet. Pedestrians instead, both off the road.
    actors: [{
      // Walks up the north sidewalk from behind on the learner's right as the indicator goes on,
      // past the bikes, along the gap the car is about to reverse into.
      actor: pedestrian('ped-lesson8-sidewalk', [[-12, 5.74], [5.5, 5.74]], turnBackDetour),
      trigger: 'indicator-right', delayS: 0, checkMoment: 'signal-right', side: 'right',
    }, {
      // Crosses at the mid-block crossing (x = -14) behind the learner as reverse goes in.
      actor: pedestrian('ped-lesson8-crossing', [[-14, 5.2], [-14, -5.2]], turnBackDetour),
      trigger: 'reverse-selected', delayS: 0, checkMoment: 'reverse', side: 'rear',
    }],
    obstacles: [],
  }),
  9: scenario({
    stageId: 9,
    environmentId: 'roadside',
    titleKey: 'stage9',
    // In the right lane, its body 5 cm over the lane line (x = -1.15): the passing car has room.
    spawnByVehicle: spawns(-0.3, -7.32, 0),
    drivingBounds: roadsideBounds,
    regions: {
      setup: region(-0.3, -7.3, 2, 2),
      target: region(2.9, 1, 1.25, 3.25),
    },
    target: target(2.9, 1, 2.5, 6.5, 0, 'roadside-curb-right'),
    steps: [
      step('recall-sequence', 'stepTitleRecall', 'lessonRecallApproach', 'setup',
        [{ kind: 'seatbelt', buckled: true }, { kind: 'acknowledgement' }], 'target'),
      step('adapt-position', 'stepTitleApproachStart', 'lessonAdaptPosition', 'target',
        [{ kind: 'hazard', on: true }, { kind: 'region', regionId: 'setup' }], 'target'),
      step('reverse-and-align', 'stepTitleAlignAndSecure', 'lessonReverseAndAlign', 'target', [
        { kind: 'region', regionId: 'target' },
        { kind: 'gear', gear: 'P' },
        { kind: 'parking-brake', applied: true },
        { kind: 'hazard', on: false },
        { kind: 'ignition', on: false },
      ]),
    ],
    guidance: 'on-request',
    conditions: { timeOfDay: 'sunset', weather: 'storm' },
    strictness: 'hard',
    actors: [{
      actor: car('car-stage5-behind', [[-2.6, 18.5], [-2.6, -18.5]], ROADSIDE_CAR_MPS, waitDetour),
      trigger: 'reverse-selected', delayS: 0, checkMoment: 'reverse', side: 'left',
    }, {
      actor: pedestrian('ped-stage5-sidewalk', [[6, 9], [6, -9]], turnBackDetour),
      trigger: 'first-stop', delayS: 0, checkMoment: 'signal-right', side: 'right',
    }],
    obstacles: [
      box('stage5-parked-rear', [2.9, 0.8, -10], [0.9, 0.8, 2.3]),
      box('stage5-parked-front', [2.9, 0.8, 11], [0.9, 0.8, 2.3]),
    ],
  }),
});

export { scenarios };
