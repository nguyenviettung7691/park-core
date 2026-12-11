// Test helper (not imported by production code): a synthetic straight ramp between two floors
// and a headless rig harness that drives over any ground colliders, for the ramp physics proof
// (ramp.test.ts) and for the car park's real ramps (#53).
import * as CANNON from 'cannon-es';
import type { Gear, InputAction, InputFrame, Vec3Data, VehicleProfile } from '../contracts';
import type { ColliderBox, PhysicsSnapshot } from '../runtime-types';
import { addColliderBoxes, createWorld, type ColliderCleanup } from '../world/colliders';
import { groundBelow } from '../world/oriented-box';
import { createVehicleRig, type VehicleRig } from './rig';

/** Ramp grade (rise over run) both vehicles climb from a standstill (ramp.test.ts). */
export const RAMP_GRADE = 1 / 8;
/** Clear lane between the ramp's parapets. */
export const RAMP_LANE_WIDTH_M = 3.6;

const H = 1 / 120;
const SLAB_THICKNESS_M = 0.25;
const RAMP_THICKNESS_M = 0.25;
/** The ramp runs on past its foot line, dipping its top under L0's top (inside the slab). */
const RAMP_FOOT_OVERLAP_M = 0.4;
const PARAPET_THICKNESS_M = 0.2;
const PARAPET_HEIGHT_M = 1.05;
const SLAB_HALF_WIDTH_M = 10;
const LANDING_M = 15;
const LENGTH_TOLERANCE_M = 1e-3;

/**
 * L0 slab (top y = 0), one straight ramp climbing along -Z from its foot line z = 0 to its top line
 * z = -rampLengthM (plan run), the upper slab (top y = riseM) beyond it, and parapets along both
 * ramp sides RAMP_LANE_WIDTH_M apart. Join convention (copied by the car park): each ramp box
 * overlaps the slab inside the slab's thickness, and the top surfaces meet on the floor line.
 * At the foot the ramp runs RAMP_FOOT_OVERLAP_M past the floor line with its top under L0's top;
 * at the head it stops on the floor line, its end face buried in the upper slab.
 */
export function rampTestBoxes(options: {
  gradeRise: number; rampLengthM: number; riseM: number;
}): readonly ColliderBox[] {
  const { gradeRise, rampLengthM: run, riseM: rise } = options;
  if (!(gradeRise > 0) || Math.abs(run * gradeRise - rise) > LENGTH_TOLERANCE_M) {
    throw new RangeError(`Ramp run ${run} m at grade ${gradeRise} does not rise ${rise} m`);
  }
  const pitch = Math.atan(gradeRise);
  const cos = Math.cos(pitch), sin = Math.sin(pitch);
  // Up-slope direction (0, sin, -cos) and the top face's normal (0, cos, sin).
  const along = (start: number, end: number) => (start + end) / 2;
  /** Box whose local +Y face starts `below` under the ramp's top line and spans [z0, z1] in plan. */
  const onSlope = (id: string, kind: ColliderBox['kind'], x: number, hx: number,
    z0: number, z1: number, below: number, above: number): ColliderBox => {
    const zMid = along(z0, z1);
    const topY = -zMid * gradeRise;
    const offset = (above - below) / 2;
    return {
      id, kind, yawRad: 0, pitchRad: pitch,
      centerM: [x, topY + offset * cos, zMid + offset * sin],
      halfExtentsM: [hx, (above + below) / 2, (z0 - z1) / 2 / cos],
    };
  };
  const lane = RAMP_LANE_WIDTH_M / 2;
  const parapetX = lane + PARAPET_THICKNESS_M / 2;
  const l0Far = -run - LANDING_M;
  return Object.freeze([
    {
      id: 'l0-slab', kind: 'ground', yawRad: 0,
      centerM: [0, -SLAB_THICKNESS_M / 2, along(LANDING_M, l0Far)],
      halfExtentsM: [SLAB_HALF_WIDTH_M, SLAB_THICKNESS_M / 2, (LANDING_M - l0Far) / 2],
    },
    onSlope('ramp', 'ground', 0, lane + PARAPET_THICKNESS_M, RAMP_FOOT_OVERLAP_M, -run,
      RAMP_THICKNESS_M, 0),
    {
      id: 'upper-slab', kind: 'ground', yawRad: 0,
      centerM: [0, rise - SLAB_THICKNESS_M / 2, -run - LANDING_M / 2],
      halfExtentsM: [SLAB_HALF_WIDTH_M, SLAB_THICKNESS_M / 2, LANDING_M / 2],
    },
    onSlope('ramp-parapet-left', 'obstacle', -parapetX, PARAPET_THICKNESS_M / 2, 0, -run,
      RAMP_THICKNESS_M, PARAPET_HEIGHT_M),
    onSlope('ramp-parapet-right', 'obstacle', parapetX, PARAPET_THICKNESS_M / 2, 0, -run,
      RAMP_THICKNESS_M, PARAPET_HEIGHT_M),
  ] satisfies ColliderBox[]);
}

/** Plan spawn; `y` is the floor the car starts on (the highest ground at or below y + 1 m is used). */
export interface RampStart { readonly x: number; readonly y: number; readonly z: number; readonly yawRad: number }

export interface RampFixture {
  readonly rig: VehicleRig;
  /** The collider bodies added for `boxes` (idForBody, edges, groundBodies). */
  readonly colliders: ColliderCleanup;
  /** Applies one input for one fixed step and returns the snapshot after it. */
  step(input: InputFrame, actions?: readonly InputAction[]): PhysicsSnapshot;
  run(input: InputFrame, seconds: number): PhysicsSnapshot;
  /** Holds the service brake fully while the stick travels to `gear` and sets the parking brake. */
  engage(gear: Gear, parkingBrake: boolean): void;
  /**
   * Places the car where settle cannot (settle is flat-only): shifts to D, drives with `input`
   * until `until` holds, then holds full service brake until stopped. Leaves D, parking brake off,
   * and the snapshot after the stop.
   */
  driveAndStop(input: InputFrame, until: (snapshot: PhysicsSnapshot) => boolean): PhysicsSnapshot;
  position(): Vec3Data;
  distanceFrom(point: Vec3Data): number;
  /** Chassis ground-contact y: COM height above the floor subtracted from the body position. */
  groundY(): number;
  gear(): Gear;
  parkingBrake(): boolean;
  /** Angular velocity about the chassis's own right axis (signed). */
  pitchRateRadps(): number;
  /** Collider ids from the rig's onContact events since the settle (null for unknown bodies). */
  readonly contactIds: readonly (string | null)[];
  dispose(): void;
}

const ENGAGE_MAX_S = 2;
const DRIVE_MAX_S = 30;
const STOP_MAX_S = 5;
const STOPPED_MPS = 0.005;
const STOPPED_HOLD_S = 0.5;

export function createRampFixture(
  boxes: readonly ColliderBox[], profile: VehicleProfile, start: RampStart,
): RampFixture {
  const world = createWorld();
  const colliders = addColliderBoxes(world, boxes);
  const rig = createVehicleRig(world, profile, colliders.idForBody, colliders.edges);
  // Spawn level, high enough that the chassis clears a slope under either end, and let it settle.
  const reach = profile.bodySizeM[2] / 2 + 0.2;
  const fx = -Math.sin(start.yawRad), fz = -Math.cos(start.yawRad);
  const probes = [-reach, 0, reach].map((d) =>
    groundBelow(boxes, start.x + fx * d, start.y + 1, start.z + fz * d));
  if (probes.some((y) => y === null)) throw new Error('Ramp fixture start is off the ground');
  const floorY = Math.max(...(probes as number[]));
  rig.settle({ positionM: [start.x, floorY + profile.centerOfMassHeightM, start.z], yawRad: start.yawRad });
  const contactIds: (string | null)[] = [];
  const stopListening = rig.onContact((id) => { contactIds.push(id); });
  const right = new CANNON.Vec3();
  let t = 0;

  const fixture: RampFixture = {
    rig,
    colliders,
    contactIds,
    step(input, actions = []) {
      const notices = rig.applyInput(input, actions, H);
      if (notices.length) throw new Error(`Unexpected notices: ${JSON.stringify(notices)}`);
      world.step(H);
      t += H;
      return rig.snapshot(t);
    },
    run(input, seconds) {
      let snap = rig.snapshot(t);
      for (let i = Math.round(seconds / H); i > 0; i--) snap = fixture.step(input);
      return snap;
    },
    engage(gear, parkingBrake) {
      const hold: InputFrame = { source: 'gamepad', steering: 0, throttle: 0, brake: 1 };
      const actions: InputAction[] = [{ type: 'request-gear', gear }];
      if (fixture.parkingBrake() !== parkingBrake) actions.push({ type: 'toggle-parking-brake' });
      let snap = fixture.step(hold, actions);
      for (let i = Math.round(ENGAGE_MAX_S / H); i > 0; i--) {
        if (snap.telemetry.gear === gear && snap.telemetry.shifter?.seated) return;
        snap = fixture.step(hold);
      }
      throw new Error(`Gear ${gear} not engaged`);
    },
    driveAndStop(input, until) {
      fixture.engage('D', false);
      let snap = rig.snapshot(t);
      for (let i = Math.round(DRIVE_MAX_S / H); !until(snap); i--) {
        if (i <= 0) throw new Error('Drive target not reached');
        snap = fixture.step(input);
      }
      const brake: InputFrame = { source: 'gamepad', steering: 0, throttle: 0, brake: 1 };
      let still = 0;
      for (let i = Math.round(STOP_MAX_S / H); still < STOPPED_HOLD_S / H; i--) {
        if (i <= 0) throw new Error('Car did not stop');
        snap = fixture.step(brake);
        still = snap.telemetry.totalSpeedMps < STOPPED_MPS ? still + 1 : 0;
      }
      return snap;
    },
    position: () => [rig.body.position.x, rig.body.position.y, rig.body.position.z],
    distanceFrom: ([x, y, z]) => Math.hypot(
      rig.body.position.x - x, rig.body.position.y - y, rig.body.position.z - z),
    groundY: () => rig.body.position.y - profile.centerOfMassHeightM,
    gear: () => rig.snapshot(t).telemetry.gear,
    parkingBrake: () => rig.snapshot(t).telemetry.parkingBrake,
    pitchRateRadps() {
      rig.body.quaternion.vmult(CANNON.Vec3.UNIT_X, right);
      return rig.body.angularVelocity.dot(right);
    },
    dispose() {
      stopListening();
      rig.dispose();
      colliders();
    },
  };
  return fixture;
}

export interface RampDriveState {
  readonly x: number; readonly z: number; readonly groundY: number;
  readonly snapshot: PhysicsSnapshot;
}

export interface RampDriveOptions {
  readonly start: RampStart;
  /** A fixed frame, or one chosen each step from the previous snapshot (step index from 0). */
  readonly input: InputFrame | ((snapshot: PhysicsSnapshot, stepIndex: number) => InputFrame);
  readonly maxDurationS: number;
  /** Stop as soon as this holds after a step; without it the drive runs maxDurationS. */
  readonly until?: (state: RampDriveState) => boolean;
}

/**
 * A join crossing: it opens on the first step a grade change lies between the axles and runs
 * until the next crossing opens (or the drive ends), so the suspension's after-ride counts too.
 */
export interface RampJoinWindow {
  /** Drive time at which the window opens. */
  readonly startS: number;
  /** Peak |angular velocity about the chassis's right axis| in the window. */
  readonly peakPitchRateRadps: number;
  /**
   * Pitch rate the ground's shape alone forces, peak in the window: |signed speed| x the
   * grade-angle difference between the ground under the front and rear axles / wheelbase.
   */
  readonly peakGeometricPitchRateRadps: number;
}

export interface RampDriveResult {
  /** `until` held before maxDurationS (always false without `until`). */
  readonly reachedUntil: boolean;
  readonly allWheelsContactEveryStep: boolean;
  readonly wheelContactLossSteps: number;
  /** Peak |angular velocity about the chassis's right axis| over the drive. */
  readonly peakPitchRateRadps: number;
  /** onContact events whose collider is a `ground` box. */
  readonly groundContacts: number;
  /** Every onContact collider id, in order (null for bodies the colliders do not know). */
  readonly contactIds: readonly (string | null)[];
  readonly finalGroundY: number;
  readonly maxGroundY: number;
  readonly durationS: number;
  /** One window per join crossing, in drive order (see RampJoinWindow). */
  readonly joins: readonly RampJoinWindow[];
  readonly finalSnapshot: PhysicsSnapshot;
}

const GRADE_PROBE_M = 0.1;
/** Axle grade difference above which a join counts as between the axles. */
const GRADE_CHANGE_EPSILON_RAD = 1e-6;

/**
 * Grade angle (rise along the car's forward direction) of the ground under the axle whose first
 * wheel is `wheel` (0 front, 2 rear), probed GRADE_PROBE_M either side of the axle's centre.
 */
function axleGradeRad(rig: VehicleRig, boxes: readonly ColliderBox[], wheel: 0 | 2): number {
  const a = rig.vehicle.wheelInfos[wheel]!.chassisConnectionPointWorld;
  const b = rig.vehicle.wheelInfos[wheel + 1]!.chassisConnectionPointWorld;
  const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2, z = (a.z + b.z) / 2;
  const q = rig.body.quaternion;
  const forward = q.vmult(new CANNON.Vec3(0, 0, -1));
  const length = Math.hypot(forward.x, forward.z);
  const fx = forward.x / length * GRADE_PROBE_M, fz = forward.z / length * GRADE_PROBE_M;
  const ahead = groundBelow(boxes, x + fx, y, z + fz);
  const behind = groundBelow(boxes, x - fx, y, z - fz);
  if (ahead === null || behind === null) return 0;
  return Math.atan2(ahead - behind, 2 * GRADE_PROBE_M);
}

/**
 * Settles the car at `start` (P, parking brake), shifts to D and releases the parking brake under
 * full service brake, then drives with `input` until `until` holds or maxDurationS passes.
 */
export function driveOverRamp(
  boxes: readonly ColliderBox[], profile: VehicleProfile, options: RampDriveOptions,
): RampDriveResult {
  const kinds = new Map(boxes.map((b) => [b.id, b.kind]));
  const f = createRampFixture(boxes, profile, options.start);
  try {
    f.engage('D', false);
    let snapshot = f.rig.snapshot(0);
    let lossSteps = 0, peakPitch = 0, maxGroundY = f.groundY(), reached = false;
    const joins: { startS: number; peakPitchRateRadps: number; peakGeometricPitchRateRadps: number }[] = [];
    let onJoin = false;
    let steps = 0;
    const maxSteps = Math.round(options.maxDurationS / H);
    for (; steps < maxSteps && !reached; steps++) {
      const input = typeof options.input === 'function' ? options.input(snapshot, steps) : options.input;
      snapshot = f.step(input);
      if (!f.rig.supports().every(Boolean)) lossSteps++;
      const pitchRate = Math.abs(f.pitchRateRadps());
      peakPitch = Math.max(peakPitch, pitchRate);
      const gradeChange = Math.abs(axleGradeRad(f.rig, boxes, 0) - axleGradeRad(f.rig, boxes, 2));
      const wasOnJoin = onJoin;
      onJoin = gradeChange > GRADE_CHANGE_EPSILON_RAD;
      if (onJoin && !wasOnJoin) {
        joins.push({ startS: steps * H, peakPitchRateRadps: 0, peakGeometricPitchRateRadps: 0 });
      }
      const join = joins.at(-1);
      if (join) {
        join.peakPitchRateRadps = Math.max(join.peakPitchRateRadps, pitchRate);
        join.peakGeometricPitchRateRadps = Math.max(join.peakGeometricPitchRateRadps,
          Math.abs(snapshot.telemetry.signedSpeedMps) * gradeChange / profile.wheelbaseM);
      }
      const groundY = f.groundY();
      maxGroundY = Math.max(maxGroundY, groundY);
      const [x, , z] = snapshot.telemetry.pose.positionM;
      reached = options.until?.({ x, z, groundY, snapshot }) ?? false;
    }
    return Object.freeze({
      reachedUntil: reached,
      allWheelsContactEveryStep: lossSteps === 0,
      wheelContactLossSteps: lossSteps,
      peakPitchRateRadps: peakPitch,
      joins: Object.freeze(joins.map((j) => Object.freeze({ ...j }))),
      groundContacts: f.contactIds.filter((id) => id !== null && kinds.get(id) === 'ground').length,
      contactIds: Object.freeze([...f.contactIds]),
      finalGroundY: f.groundY(),
      maxGroundY,
      durationS: steps * H,
      finalSnapshot: snapshot,
    });
  } finally {
    f.dispose();
  }
}
