import { afterAll, describe, expect, it } from 'vitest';
import type { InputFrame, VehicleId } from '../contracts';
import { profiles } from './profiles';
import {
  RAMP_GRADE,
  RAMP_LANE_WIDTH_M,
  createRampFixture,
  driveOverRamp,
  rampTestBoxes,
  type RampDriveOptions,
  type RampDriveResult,
  type RampFixture,
} from './ramp-test-world';
import { topSurfaceY } from '../world/oriented-box';

const IDS: readonly VehicleId[] = ['sedan', 'cuv'];
const RISE_M = 2.8;
const RUN_M = RISE_M / RAMP_GRADE;
const boxes = rampTestBoxes({ gradeRise: RAMP_GRADE, rampLengthM: RUN_M, riseM: RISE_M });
/** Ramp foot on the floor line z = 0, top on z = -RUN_M (the ramp climbs along -Z). */
const MID_Z = -RUN_M / 2;
const MID_Y = RISE_M / 2;

const measurements: string[] = [];
const record = (line: string) => measurements.push(line);
// Set PARK_CORE_RAMP_MEASURE=1 to print the measured values after the run.
afterAll(() => {
  if (process.env.PARK_CORE_RAMP_MEASURE === '1' && measurements.length) {
    console.info(`MEASUREMENTS\n${measurements.join('\n')}`);
  }
});

const idle: InputFrame = { source: 'gamepad', steering: 0, throttle: 0, brake: 0 };
const fullThrottle: InputFrame = { ...idle, throttle: 1 };

const fmt = (r: RampDriveResult) =>
  `pitchRate=${r.peakPitchRateRadps.toFixed(3)} ` +
  `joins=[${r.joins.map((j) => `${j.peakPitchRateRadps.toFixed(3)}/` +
    `${j.peakGeometricPitchRateRadps.toFixed(3)}`).join(' ')}] wheelLoss=${r.wheelContactLossSteps} ` +
  `ground=${r.groundContacts} contacts=[${r.contactIds.join(',')}] ` +
  `y=${r.finalGroundY.toFixed(3)} t=${r.durationS.toFixed(2)}`;

describe('synthetic ramp geometry', () => {
  it('meets L0 at the foot and the upper slab at the top, with parapets 3.6 m apart', () => {
    const ramp = boxes.find((b) => b.id === 'ramp')!;
    expect(ramp.kind).toBe('ground');
    expect(ramp.pitchRad).toBeCloseTo(Math.atan(RAMP_GRADE), 12);
    expect(topSurfaceY(ramp, 0, 0)).toBeCloseTo(0, 9);
    expect(topSurfaceY(ramp, 0, -RUN_M)).toBeCloseTo(RISE_M, 9);
    expect(topSurfaceY(ramp, 0, MID_Z)).toBeCloseTo(MID_Y, 9);
    const upper = boxes.find((b) => b.id === 'upper-slab')!;
    expect(upper.centerM[1] + upper.halfExtentsM[1]).toBeCloseTo(RISE_M, 9);
    expect(upper.halfExtentsM[1] * 2).toBeCloseTo(0.25, 9);
    const parapets = boxes.filter((b) => b.id.startsWith('ramp-parapet'));
    expect(parapets.map((b) => b.kind)).toEqual(['obstacle', 'obstacle']);
    const inner = parapets.map((b) => Math.abs(b.centerM[0]) - b.halfExtentsM[0]);
    expect(inner[0]! + inner[1]!).toBeCloseTo(RAMP_LANE_WIDTH_M, 9);
    expect(RAMP_LANE_WIDTH_M).toBe(3.6);
  });

  it('uses a grade of 1:8 or gentler, but no gentler than 1:10', () => {
    expect(RAMP_GRADE).toBeLessThanOrEqual(1 / 8);
    expect(RAMP_GRADE).toBeGreaterThanOrEqual(1 / 10);
  });
});

describe.each(IDS)('ramp physics: %s', (id) => {
  const profile = profiles[id];

  it('climbs from standstill', () => {
    const r = driveOverRamp(boxes, profile, {
      start: { x: 0, y: 0, z: 3, yawRad: 0 },
      input: fullThrottle,
      maxDurationS: 30,
      until: (s) => s.groundY >= 2.75 && s.z < -RUN_M - 1,
    });
    record(`${id} climb 1:${(1 / RAMP_GRADE).toFixed(0)}: reached=${r.reachedUntil} ${fmt(r)}`);
    expect(r.reachedUntil).toBe(true);
    expect(r.maxGroundY).toBeGreaterThanOrEqual(2.75);
    expect(r.durationS).toBeLessThanOrEqual(30);
  });

  /**
   * Mid-ramp car (settle is flat-only): facing up it drives from L0, facing down from the upper
   * slab at creep, and stops with the service brake when its centre passes the ramp's middle.
   */
  function midRamp(facing: 'up' | 'down'): RampFixture {
    const f = facing === 'up'
      ? createRampFixture(boxes, profile, { x: 0, y: 0, z: 3, yawRad: 0 })
      : createRampFixture(boxes, profile, { x: 0, y: RISE_M, z: -RUN_M - 3, yawRad: Math.PI });
    const snap = f.driveAndStop(facing === 'up' ? fullThrottle : idle, (s) => facing === 'up'
      ? s.telemetry.pose.positionM[2] < MID_Z : s.telemetry.pose.positionM[2] > MID_Z);
    expect(Math.abs(snap.telemetry.pose.positionM[2] - MID_Z)).toBeLessThan(4);
    expect(f.groundY()).toBeGreaterThan(MID_Y - 0.6);
    expect(f.groundY()).toBeLessThan(MID_Y + 0.6);
    return f;
  }

  for (const facing of ['up', 'down'] as const) {
    it(`holds in P facing ${facing}`, () => {
      const f = midRamp(facing);
      f.engage('P', false);
      const from = f.position();
      f.run(idle, 5);
      const moved = f.distanceFrom(from);
      record(`${id} hold P ${facing}: moved=${moved.toExponential(3)}`);
      expect(f.gear()).toBe('P');
      expect(f.parkingBrake()).toBe(false);
      expect(moved).toBeLessThan(0.02);
      f.dispose();
    });

    it(`holds on parking brake facing ${facing}`, () => {
      const f = midRamp(facing);
      f.engage('N', true);
      const from = f.position();
      f.run(idle, 5);
      const moved = f.distanceFrom(from);
      record(`${id} hold parking brake ${facing}: moved=${moved.toExponential(3)}`);
      expect(f.gear()).toBe('N');
      expect(f.parkingBrake()).toBe(true);
      expect(moved).toBeLessThan(0.02);
      f.dispose();
    });
  }

  it('rolls back without throttle', () => {
    const f = midRamp('up');
    const snap = f.run(idle, 3);
    record(`${id} roll back: signedSpeed=${snap.telemetry.signedSpeedMps.toFixed(3)}`);
    expect(snap.telemetry.gear).toBe('D');
    expect(snap.telemetry.signedSpeedMps).toBeLessThan(0);
    f.dispose();
  });

  /**
   * Join bound: a join tips the car by the grade-angle change while the wheelbase passes over it,
   * so the ground alone forces a pitch rate of about speed x grade change / wheelbase (the
   * harness's per-join peakGeometricPitchRateRadps). Flat-ground driving is no reference (its
   * peaks, 0.01-0.03 rad/s, are far below any join crossing). A car thrown or caught at a join
   * shows a peak well above that geometric rate; the bound allows 1.5x, join by join, so a kick at
   * a slowly crossed join cannot hide under a fast-crossed join's reference.
   */
  function crossJoins(label: string, options: RampDriveOptions) {
    const r = driveOverRamp(boxes, profile, options);
    const ratios = r.joins.map((j) => j.peakPitchRateRadps / j.peakGeometricPitchRateRadps);
    record(`${id} joins ${label}: reached=${r.reachedUntil} ${fmt(r)} ` +
      `ratios=[${ratios.map((x) => x.toFixed(2)).join(' ')}]`);
    expect(r.reachedUntil).toBe(true);
    expect(r.allWheelsContactEveryStep).toBe(true);
    expect(r.groundContacts).toBe(0);
    expect(r.contactIds).toEqual([]);
    // One ramp crossing passes its foot join and its head join.
    expect(r.joins.length).toBeGreaterThanOrEqual(2);
    r.joins.forEach((j, i) => {
      expect(j.peakGeometricPitchRateRadps, `join ${i}`).toBeGreaterThan(0);
      expect(j.peakPitchRateRadps, `join ${i}`).toBeLessThanOrEqual(1.5 * j.peakGeometricPitchRateRadps);
    });
  }

  it('crosses joins smoothly going up at full throttle', () => {
    crossJoins('up full throttle', {
      start: { x: 0, y: 0, z: 3, yawRad: 0 },
      input: fullThrottle,
      maxDurationS: 30,
      until: (s) => s.z < -RUN_M - 4,
    });
  });

  it('crosses joins smoothly going down at full throttle', () => {
    crossJoins('down full throttle', {
      start: { x: 0, y: RISE_M, z: -RUN_M - 3, yawRad: Math.PI },
      input: fullThrottle,
      maxDurationS: 30,
      until: (s) => s.z > 4,
    });
  });

  it('crosses joins smoothly descending at creep with the brake', () => {
    crossJoins('down creep with brake', {
      start: { x: 0, y: RISE_M, z: -RUN_M - 3, yawRad: Math.PI },
      // Creep, braking whenever gravity pushes the car past walking pace.
      input: (snap) => ({ ...idle, brake: snap.telemetry.signedSpeedMps > 1.2 ? 0.3 : 0 }),
      maxDurationS: 60,
      until: (s) => s.z > 4,
    });
  });
});
