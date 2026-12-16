import { describe, expect, it } from 'vitest';
import type { Gear, Indicator, ObservationRecord, Vec3Data } from '../contracts';
import { ZERO_SEAT, headEyeLocal, type SeatOffset } from '../views/head-pose';
import { createLookController, type Glance, type LookPose } from '../views/look';
import { lookPoseToward, mirrorCentres, mirrorLookPoses, type MirrorCentres } from '../views/look-targets';
import { deriveVehicleAssetContract } from '../vehicle/asset-contract';
import { profiles } from '../vehicle/profiles';
import type { FailureEvent } from './failure';
import {
  MOVING_SPEED_MPS,
  REST_SPEED_MPS,
  REVERSE_REST_S,
  SIGNAL_GRACE_S,
  WINDOW_S,
  createObservationState,
  requiredTargets,
  stepObservation,
  type ObservationPrompt,
  type ObservationRules,
  type ObservationSample,
  type ObservationState,
  type ObservationStep,
} from './observation';
import { lessonSide } from './lesson-direction';
import { scenarios } from './scenarios';
import { STRICTNESS } from './strictness';

const DT = 1 / 120;
const D = Math.PI / 180;
const eye: Vec3Data = [0, 1.2, 0];
const mirrors: MirrorCentres = { rear: [0, 1.285, -0.4], left: [-0.9, 1.048, -0.6], right: [0.9, 1.106, -0.6] };

// Neutral: down at the dash. (Straight ahead is within 12 deg of this fixture's rear mirror.)
const FWD: LookPose = { yawRad: 0, pitchRad: -20 * D };
const REAR = lookPoseToward(eye, mirrors.rear);
const LEFT = lookPoseToward(eye, mirrors.left);
const RIGHT = lookPoseToward(eye, mirrors.right);
const SH_LEFT: LookPose = { yawRad: 100 * D, pitchRad: 0 };
const SH_RIGHT: LookPose = { yawRad: -100 * D, pitchRad: 0 };
const BACK: LookPose = { yawRad: -150 * D, pitchRad: 0 };

/** A held segment; unspecified fields carry over from the previous segment. */
interface Seg {
  readonly s: number;
  readonly v?: number;
  readonly gear?: Gear;
  readonly ind?: Indicator;
  readonly look?: LookPose;
  readonly cockpit?: boolean;
}

/**
 * 0.4 s on each pose, then back to forward. Each pose is a jump, which the 0.1 s look-speed
 * window reads as fast for 12 steps; dwell then runs 0.3 s and completes on the pose's last step.
 */
function looks(...poses: LookPose[]): Seg[] {
  return [...poses.map((look) => ({ s: 0.4, look })), { s: 0.05, look: FWD }];
}

interface Run {
  readonly steps: readonly (ObservationStep & { readonly timeS: number })[];
  readonly records: readonly ObservationRecord[];
  readonly failures: readonly FailureEvent[];
  readonly state: ObservationState;
}

function run(
  segs: readonly Seg[], rules: ObservationRules = STRICTNESS.hard, m: MirrorCentres = mirrors,
  defaultSide: 'left' | 'right' = 'left',
): Run {
  let state = createObservationState(rules, m, defaultSide);
  let cur = { v: 0, gear: 'D' as Gear, ind: 'off' as Indicator, look: FWD, cockpit: true };
  const steps: (ObservationStep & { timeS: number })[] = [];
  let i = 0;
  for (const seg of segs) {
    cur = {
      v: seg.v ?? cur.v,
      gear: seg.gear ?? cur.gear,
      ind: seg.ind ?? cur.ind,
      look: seg.look ?? cur.look,
      cockpit: seg.cockpit ?? cur.cockpit,
    };
    const n = Math.round(seg.s * 120);
    for (let k = 0; k < n; k++) {
      i++;
      const sample: ObservationSample = {
        timeS: i * DT,
        lookPose: cur.look,
        eyeLocal: eye,
        cockpitView: cur.cockpit,
        signedSpeedMps: cur.v,
        gear: cur.gear,
        indicator: cur.ind,
      };
      const step = stepObservation(state, sample, DT);
      state = step.state;
      steps.push({ ...step, timeS: sample.timeS });
    }
  }
  return {
    steps,
    records: steps.flatMap((s) => (s.record ? [s.record] : [])),
    failures: steps.flatMap((s) => (s.failure ? [s.failure] : [])),
    state,
  };
}

const ALL_REVERSE = ['mirror-rear', 'mirror-left', 'mirror-right', 'rear-window'] as const;

describe('constants and required targets', () => {
  it('uses the agreed thresholds', () => {
    expect([MOVING_SPEED_MPS, REST_SPEED_MPS, REVERSE_REST_S, SIGNAL_GRACE_S, WINDOW_S])
      .toEqual([0.2, 0.1, 1.5, 3, 8]);
    expect(STRICTNESS.hard.lookWindowS).toBe(WINDOW_S);
  });
  it('lists targets per moment and side', () => {
    expect(requiredTargets('reverse', null)).toEqual(ALL_REVERSE);
    expect(requiredTargets('reverse', 'left')).toEqual(ALL_REVERSE);
    expect(requiredTargets('moving-off', 'left')).toEqual(['mirror-rear', 'mirror-left', 'shoulder-left']);
    expect(requiredTargets('signal-left', 'left')).toEqual(['mirror-rear', 'mirror-left', 'shoulder-left']);
    expect(requiredTargets('moving-off', 'right')).toEqual(['mirror-rear', 'mirror-right', 'shoulder-right']);
    expect(requiredTargets('signal-right', 'right')).toEqual(['mirror-rear', 'mirror-right', 'shoulder-right']);
  });
});

describe('first move-off', () => {
  it('first move-off needs rear, left mirror, left shoulder', () => {
    const good = run([{ s: 0.2 }, ...looks(REAR, LEFT, SH_LEFT), { s: 0.5, v: 0.5 }]);
    expect(good.records).toHaveLength(1);
    expect(good.records[0]).toMatchObject({
      moment: 'moving-off', side: 'left',
      performed: ['mirror-rear', 'mirror-left', 'shoulder-left'], missed: [],
    });
    const wrongSide = run([{ s: 0.2 }, ...looks(REAR, RIGHT, SH_RIGHT), { s: 0.5, v: 0.5 }]);
    expect(wrongSide.records[0]).toMatchObject({
      moment: 'moving-off', side: 'left', performed: ['mirror-rear'], missed: ['mirror-left', 'shoulder-left'],
    });
  });

  it('commits at the step speed first exceeds 0.2 m/s', () => {
    const r = run([{ s: 1 }, { s: 0.5, v: 0.2 }, { s: 0.5, v: 0.21 }]);
    expect(r.records).toHaveLength(1);
    expect(r.records[0]!.atS).toBeCloseTo(1.5 + DT, 9);
  });

  it('only the first forward start is a move-off', () => {
    const twice = run([{ s: 0.2 }, { s: 1, v: 0.5 }, { s: 1, v: 0 }, { s: 1, v: 0.5 }, { s: 3, v: 0 }, { s: 1, v: 0.5 }]);
    expect(twice.records.map((r) => r.moment)).toEqual(['moving-off']);
    const reverseFirst = run([{ s: 0.2, gear: 'R' }, { s: 1, v: -0.5 }, { s: 1, v: 0, gear: 'D' }, { s: 1, v: 0.5 }]);
    expect(reverseFirst.records.map((r) => r.moment)).toEqual(['reverse']);
  });
});

describe('reverse moments', () => {
  it('every new reverse is checked', () => {
    const r = run([{ s: 0.2, gear: 'R' }, ...looks(REAR, LEFT, RIGHT, BACK), { s: 1, v: -0.5 }]);
    expect(r.records).toHaveLength(1);
    expect(r.records[0]).toMatchObject({ moment: 'reverse', side: null, performed: ALL_REVERSE, missed: [] });
    const none = run([{ s: 0.2, gear: 'R' }, { s: 1, v: -0.5 }]);
    expect(none.records[0]).toMatchObject({ moment: 'reverse', side: null, performed: [], missed: ALL_REVERSE });
  });

  it('a speed dip and a 1 s pause are one reverse', () => {
    const r = run([
      { s: 0.2, gear: 'R' }, { s: 1, v: -0.5 }, { s: 0.5, v: -0.15 }, { s: 1, v: -0.5 },
      { s: 1, v: 0 }, { s: 1, v: -0.5 }, { s: 1.4, v: 0 }, { s: 1, v: -0.5 },
    ]);
    expect(r.records.map((x) => x.moment)).toEqual(['reverse']);
  });

  it('a 1.5 s stop makes the next reverse new', () => {
    const r = run([{ s: 0.2, gear: 'R' }, { s: 1, v: -0.5 }, { s: 1.5, v: 0 }, { s: 1, v: -0.5 }]);
    expect(r.records.map((x) => x.moment)).toEqual(['reverse', 'reverse']);
    // creeping at 0.15 m/s is neither rest nor motion: the rest clock restarts
    const creep = run([
      { s: 0.2, gear: 'R' }, { s: 1, v: -0.5 }, { s: 1, v: 0 }, { s: 0.2, v: -0.15 }, { s: 1, v: 0 }, { s: 1, v: -0.5 },
    ]);
    expect(creep.records).toHaveLength(1);
  });

  it('rolling forward makes the next reverse new', () => {
    const r = run([
      { s: 0.2, gear: 'R' }, { s: 1, v: -0.5 }, { s: 0.3, v: 0, gear: 'D' }, { s: 0.5, v: 0.3 },
      { s: 0.2, v: 0, gear: 'R' }, { s: 1, v: -0.5 },
    ]);
    expect(r.records.map((x) => x.moment)).toEqual(['reverse', 'reverse']);
  });

  it('a forward rebound while still in R is the same reverse', () => {
    const r = run([
      { s: 0.2, gear: 'R' }, { s: 1, v: -0.5 }, { s: 0.1, v: 0.3 }, { s: 1, v: -0.5 },
    ]);
    expect(r.records.map((x) => x.moment)).toEqual(['reverse']);
    // the same rebound out of R is a forward manoeuvre
    const outOfR = run([
      { s: 0.2, gear: 'R' }, { s: 1, v: -0.5 }, { s: 0.1, v: 0.3, gear: 'D' }, { s: 1, v: -0.5, gear: 'R' },
    ]);
    expect(outOfR.records.map((x) => x.moment)).toEqual(['reverse', 'reverse']);
  });
});

describe('signal moments', () => {
  it('signal while moving commits after 3 s and counts mirrors 8 s before the signal', () => {
    // move-off at t = dt, then mirrors at ~0.5-1.3 s, signal on at 6 s (mirrors < 8 s before), shoulder after.
    const r = run([{ s: 0.2, v: 0.5 }, ...looks(REAR, LEFT), { s: 4.95 }, { s: 0.5, ind: 'left' }, ...looks(SH_LEFT), { s: 3 }]);
    const onS = 0.2 + 0.85 + 4.95 + DT;
    expect(r.records.map((x) => x.moment)).toEqual(['moving-off', 'signal-left']);
    const sig = r.records[1]!;
    expect(sig.side).toBe('left');
    expect(sig.atS).toBeCloseTo(onS + 3, 6);
    expect(sig.performed).toEqual(['mirror-rear', 'mirror-left', 'shoulder-left']);
    // same mirrors, but more than 8 s before the signal: missed
    const old = run([{ s: 0.2, v: 0.5 }, ...looks(REAR, LEFT), { s: 8 }, { s: 0.5, ind: 'left' }, ...looks(SH_LEFT), { s: 3 }]);
    expect(old.records[1]).toMatchObject({ moment: 'signal-left', performed: ['shoulder-left'] });
  });

  it('at-rest signal merges with the first move-off', () => {
    const r = run([{ s: 0.2, ind: 'right' }, ...looks(REAR, RIGHT, SH_RIGHT), { s: 5, v: 0.5 }]);
    expect(r.records).toHaveLength(1);
    expect(r.records[0]).toMatchObject({
      moment: 'moving-off', side: 'right', performed: ['mirror-rear', 'mirror-right', 'shoulder-right'], missed: [],
    });
  });

  it('at-rest signal after the first move-off is a signal moment at the next forward start', () => {
    const r = run([{ s: 0.2 }, { s: 1, v: 0.5 }, { s: 1, v: 0 }, { s: 0.5, ind: 'left' }, { s: 5, v: 0.5 }]);
    expect(r.records.map((x) => [x.moment, x.side])).toEqual([['moving-off', 'left'], ['signal-left', 'left']]);
    expect(r.records[1]!.atS).toBeCloseTo(2.7 + DT, 9);
  });

  it('at-rest signal before a due reverse is replaced by the reverse', () => {
    const r = run([{ s: 0.2, gear: 'R', ind: 'left' }, { s: 5, v: -0.5 }]);
    expect(r.records.map((x) => x.moment)).toEqual(['reverse']);
    // not due (0.5 s pause): the signal stands on its own
    const notDue = run([
      { s: 0.2, gear: 'R' }, { s: 1, v: -0.5 }, { s: 0.3, v: 0 }, { s: 0.2, ind: 'right' }, { s: 5, v: -0.5 },
    ]);
    expect(notDue.records.map((x) => [x.moment, x.side])).toEqual([['reverse', null], ['signal-right', 'right']]);
  });

  it('an indicator switched on during the crossing step is an at-rest signal', () => {
    const r = run([{ s: 0.5 }, { s: 5, v: 0.5, ind: 'left' }]);
    expect(r.records.map((x) => [x.moment, x.side])).toEqual([['moving-off', 'left']]);
    const later = run([{ s: 0.5 }, { s: 1, v: 0.5 }, { s: 5, ind: 'left' }]);
    expect(later.records.map((x) => x.moment)).toEqual(['moving-off', 'signal-left']);
  });

  it('a moving signal committing mid-looks does not discard looks for the next reverse', () => {
    const r = run([
      { s: 0.2, v: 0.5 }, { s: 1 }, { s: 0.4, ind: 'left' }, { s: 0.2, v: 0, gear: 'R' },
      ...looks(REAR, LEFT), { s: 2 }, ...looks(RIGHT, BACK), { s: 1, v: -0.5 },
    ], STRICTNESS.hard);
    expect(r.records.map((x) => x.moment)).toEqual(['moving-off', 'signal-left', 'reverse']);
    expect(r.records[2]!.missed).toEqual([]);
    expect(r.failures).toEqual([]);
  });

  it('a moving signal deferred behind a start record keeps its pre-signal mirrors', () => {
    // steps 1-144 moving with mirrors; indicator on at step 145; rearward start exactly at step 145 + 360.
    const r = run([
      { s: 0.2, v: 0.5 }, ...looks(REAR, LEFT), { s: 0.15 }, { s: 0.5, ind: 'left' },
      { s: 0, v: 0, gear: 'R' }, ...looks(SH_LEFT), { s: 246 / 120 }, { s: 0.5, v: -0.5 },
    ], STRICTNESS.easy);
    expect(r.records.map((x) => x.moment)).toEqual(['moving-off', 'reverse', 'signal-left']);
    expect(r.records[1]!.atS).toBeCloseTo(505 * DT, 9);
    expect(r.records[2]!.atS).toBeCloseTo(506 * DT, 9);
    expect(r.records[2]!.performed).toEqual(['mirror-rear', 'mirror-left', 'shoulder-left']);
  });

  it('cancelled and switched indicators leave no stray records', () => {
    const cancelled = run([{ s: 0.2, v: 0.5 }, { s: 1, ind: 'left' }, { s: 5, ind: 'off' }]);
    expect(cancelled.records.map((x) => x.moment)).toEqual(['moving-off']);
    const switched = run([{ s: 0.2, v: 0.5 }, { s: 1, ind: 'left' }, { s: 5, ind: 'right' }]);
    expect(switched.records.map((x) => x.moment)).toEqual(['moving-off', 'signal-right']);
    expect(switched.records[1]!.atS).toBeCloseTo(1.2 + DT + 3, 6);
    const atRest = run([{ s: 0.2, ind: 'left' }, { s: 0.5, ind: 'right' }, { s: 0.5, ind: 'off' }, { s: 5, v: 0.5 }]);
    expect(atRest.records.map((x) => [x.moment, x.side])).toEqual([['moving-off', 'left']]);
    const atRestSwitched = run([{ s: 0.2, ind: 'left' }, { s: 0.5, ind: 'right' }, { s: 5, v: 0.5 }]);
    expect(atRestSwitched.records.map((x) => [x.moment, x.side])).toEqual([['moving-off', 'right']]);
  });
});

describe('window', () => {
  it('looks older than 8 s or before the previous commit do not count', () => {
    const old = run([{ s: 0.2 }, ...looks(REAR), { s: 8.2 }, { s: 0.5, v: 0.5 }]);
    expect(old.records[0]!.missed).toContain('mirror-rear');
    const recent = run([{ s: 0.2 }, ...looks(REAR), { s: 7.2 }, { s: 0.5, v: 0.5 }]);
    expect(recent.records[0]!.performed).toContain('mirror-rear');
    const reused = run([
      { s: 0.2, gear: 'R' }, ...looks(REAR, LEFT, RIGHT, BACK), { s: 1, v: -0.5 }, { s: 1.6, v: 0 }, { s: 1, v: -0.5 },
    ]);
    expect(reused.records).toHaveLength(2);
    expect(reused.records[0]!.missed).toEqual([]);
    expect(reused.records[1]!.missed).toEqual(ALL_REVERSE);
  });

  it('counts a look completed on the commit step', () => {
    // Pose held from step 1, so the 0.3 s dwell completes on step 36.
    const onTime = run([{ s: 35 / 120, look: REAR }, { s: 0.1, v: 0.5 }]);
    expect(onTime.records[0]!.atS).toBeCloseTo(36 * DT, 9);
    expect(onTime.records[0]!.performed).toEqual(['mirror-rear']);
    const early = run([{ s: 34 / 120, look: REAR }, { s: 0.1, v: 0.5 }]);
    expect(early.records[0]!.performed).toEqual([]);
  });

  it('only the cockpit view counts', () => {
    const r = run([{ s: 0.2, cockpit: false }, ...looks(REAR, LEFT, SH_LEFT), { s: 0.5, v: 0.5 }]);
    expect(r.records[0]!.performed).toEqual([]);
  });
});

describe('verdict', () => {
  it('easy: a missed reverse check records but does not fail', () => {
    const r = run([{ s: 0.2, gear: 'R' }, { s: 1, v: -0.5 }], STRICTNESS.easy);
    expect(r.records).toHaveLength(1);
    expect(r.records[0]!.missed).toEqual(ALL_REVERSE);
    expect(r.failures).toEqual([]);
  });

  it('medium/hard: a missed reverse check fails with missed-observation', () => {
    const medium = run([{ s: 0.2, gear: 'R' }, { s: 1, v: -0.5 }], STRICTNESS.medium);
    expect(medium.failures).toEqual([{ reason: 'missed-observation', obstacleId: null }]);
    const r = run([{ s: 0.2, gear: 'R' }, ...looks(REAR, LEFT, RIGHT), { s: 1, v: -0.5 }], STRICTNESS.hard);
    expect(r.failures).toEqual([{ reason: 'missed-observation', obstacleId: null }]);
    const step = r.steps.find((s) => s.record !== null)!;
    expect(step.failure).toEqual({ reason: 'missed-observation', obstacleId: null });
    expect(step.record!.missed).toEqual(['rear-window']);
    const passed = run([{ s: 0.2, gear: 'R' }, ...looks(REAR, LEFT, RIGHT, BACK), { s: 1, v: -0.5 }], STRICTNESS.hard);
    expect(passed.records).toHaveLength(1);
    expect(passed.failures).toEqual([]);
  });

  it('hard: a missed move-off is a warning only', () => {
    const r = run([{ s: 0.2 }, { s: 1, v: 0.5 }, { s: 0.5, ind: 'right' }, { s: 4 }], STRICTNESS.hard);
    expect(r.records.map((x) => x.moment)).toEqual(['moving-off', 'signal-right']);
    expect(r.records.every((x) => x.missed.length > 0)).toBe(true);
    expect(r.failures).toEqual([]);
  });
});

describe('tier windows', () => {
  it('easy: a look 30 s before the first move-off still counts', () => {
    const r = run([{ s: 0.2 }, ...looks(REAR, LEFT, SH_LEFT), { s: 30 }, { s: 0.5, v: 0.5 }], STRICTNESS.easy);
    expect(r.records).toHaveLength(1);
    expect(r.records[0]).toMatchObject({ moment: 'moving-off', missed: [] });
  });

  it('easy: a look before a committed reverse does not count for the next reverse', () => {
    const r = run([
      { s: 0.2, gear: 'R' }, ...looks(REAR, LEFT, RIGHT, BACK), { s: 1, v: -0.5 }, { s: 1.6, v: 0 },
      ...looks(REAR, LEFT, RIGHT), { s: 1, v: -0.5 },
    ], STRICTNESS.easy);
    expect(r.records.map((x) => x.moment)).toEqual(['reverse', 'reverse']);
    expect(r.records[0]!.missed).toEqual([]);
    expect(r.records[1]!.missed).toEqual(['rear-window']);
    expect(r.failures).toEqual([]);
  });

  it('medium: a look 12 s before reverse counts, 16 s does not', () => {
    // The rear look completes at 0.6 s; the reverse starts one step after the hold ends.
    const at = (ageS: number): Seg[] => [{ s: 0.2, gear: 'R' }, ...looks(REAR), { s: ageS - 0.05 - DT }, { s: 1, v: -0.5 }];
    const recent = run(at(12), STRICTNESS.medium);
    expect(recent.records[0]!.performed).toEqual(['mirror-rear']);
    const old = run(at(16), STRICTNESS.medium);
    expect(old.records[0]!.performed).toEqual([]);
  });

  it('easy: a moving signal counts looks since the last start commit', () => {
    const r = run([
      { s: 0.2, v: 0.5 }, ...looks(REAR, LEFT), { s: 20 }, { s: 0.5, ind: 'left' }, ...looks(SH_LEFT), { s: 3 },
    ], STRICTNESS.easy);
    expect(r.records[1]).toMatchObject({ moment: 'signal-left', missed: [] });
  });
});

describe('prompt', () => {
  const promptAt = (r: Run, t: number): ObservationPrompt | null =>
    r.steps.find((s) => s.timeS >= t - 1e-9)!.prompt;

  it('prompt lists required targets and ticks done ones', () => {
    const r = run([
      { s: 0.2 }, ...looks(REAR), { s: 0.5 }, { s: 0.5, ind: 'right' }, { s: 1, ind: 'off', gear: 'R' },
      { s: 8 }, { s: 1, v: -0.5 }, { s: 0.5, v: 0 },
    ]);
    // at rest before the first start: move-off checklist, nothing done
    expect(promptAt(r, 0.1)).toEqual({
      moment: 'moving-off', side: 'left', required: ['mirror-rear', 'mirror-left', 'shoulder-left'], done: [],
    });
    expect(promptAt(r, 0.7)!.done).toEqual(['mirror-rear']);
    // at-rest signal before the first move-off shows as moving-off with that side
    expect(promptAt(r, 1.5)).toEqual({
      moment: 'moving-off', side: 'right', required: ['mirror-rear', 'mirror-right', 'shoulder-right'], done: ['mirror-rear'],
    });
    // R selected: reverse checklist; the rear mirror tick expires after 8 s
    expect(promptAt(r, 2.5)).toEqual({ moment: 'reverse', side: null, required: ALL_REVERSE, done: ['mirror-rear'] });
    expect(promptAt(r, 10)).toEqual({ moment: 'reverse', side: null, required: ALL_REVERSE, done: [] });
    // moving rearward: nothing pending; after a short stop the reverse is not due again
    expect(promptAt(r, 11)).toBeNull();
    expect(promptAt(r, 12)).toBeNull();
  });

  it('a moving signal shows its own moment and ticks mirrors checked before it', () => {
    const r = run([{ s: 0.2, v: 0.5 }, ...looks(REAR, LEFT), { s: 1 }, { s: 1, ind: 'left' }]);
    expect(promptAt(r, 1.2)).toBeNull();
    expect(promptAt(r, 2.5)).toEqual({
      moment: 'signal-left', side: 'left', required: ['mirror-rear', 'mirror-left', 'shoulder-left'],
      done: ['mirror-rear', 'mirror-left'],
    });
  });

  it('promptChanged only on change', () => {
    const r = run([{ s: 1 }, ...looks(REAR), { s: 1 }, { s: 1, gear: 'R' }, { s: 1, v: -0.5 }, { s: 1, v: 0 }]);
    let prev: ObservationPrompt | null = null;
    for (const s of r.steps) {
      expect(s.promptChanged).toBe(JSON.stringify(s.prompt) !== JSON.stringify(prev));
      prev = s.prompt;
    }
    // first prompt, rear tick, R selected, reverse committed (null)
    expect(r.steps.filter((s) => s.promptChanged)).toHaveLength(4);
  });

  it('the coach prompt uses the tier window', () => {
    const script: Seg[] = [{ s: 0.2, gear: 'R' }, ...looks(REAR), { s: 30 }];
    expect(promptAt(run(script, STRICTNESS.easy), 30)!.done).toEqual(['mirror-rear']);
    expect(promptAt(run(script, STRICTNESS.hard), 30)!.done).toEqual([]);
  });
});

describe('lesson default side', () => {
  const promptAt = (r: Run, t: number): ObservationPrompt | null =>
    r.steps.find((s) => s.timeS >= t - 1e-9)!.prompt;
  const RIGHT_SIDE = ['mirror-rear', 'mirror-right', 'shoulder-right'];

  it('a right-side lesson prompts the right side before any indicator', () => {
    const r = run([{ s: 0.2 }], STRICTNESS.hard, mirrors, 'right');
    expect(promptAt(r, 0.1)).toEqual({ moment: 'moving-off', side: 'right', required: RIGHT_SIDE, done: [] });
  });

  it('an unsignalled move-off records the lesson side', () => {
    const r = run([{ s: 0.2 }, ...looks(REAR, RIGHT, SH_RIGHT), { s: 0.5, v: 0.5 }], STRICTNESS.hard, mirrors, 'right');
    expect(r.records).toHaveLength(1);
    expect(r.records[0]).toMatchObject({ moment: 'moving-off', side: 'right', performed: RIGHT_SIDE, missed: [] });
  });

  it('the indicator overrides the lesson side', () => {
    const r = run([{ s: 0.2 }, { s: 0.5, ind: 'left' }, { s: 0.5, v: 0.5 }], STRICTNESS.hard, mirrors, 'right');
    expect(promptAt(r, 0.5)!.side).toBe('left');
    expect(r.records).toHaveLength(1);
    expect(r.records[0]!.side).toBe('left');
  });

  it('lesson 3 prompt and record list the same targets', () => {
    const r = run([{ s: 0.2 }, ...looks(REAR, RIGHT, SH_RIGHT), { s: 0.5, v: 0.5 }], STRICTNESS.hard, mirrors,
      lessonSide(scenarios[3])!);
    const prompt = promptAt(r, 0.1)!;
    expect(r.records).toHaveLength(1);
    const record = r.records[0]!;
    expect(prompt.side).toBe('right');
    expect(record.side).toBe('right');
    expect(prompt.required).toEqual([...record.performed, ...record.missed]);
  });
});

describe('determinism', () => {
  it('deterministic', () => {
    const script: Seg[] = [
      { s: 0.3, ind: 'left' }, ...looks(REAR, LEFT, SH_LEFT), { s: 2, v: 0.6 }, { s: 1, ind: 'right' }, { s: 4 },
      { s: 2, v: 0, gear: 'R', ind: 'off' }, ...looks(REAR, LEFT, RIGHT, BACK), { s: 2, v: -0.4 },
    ];
    expect(run(script)).toEqual(run(script));
  });
});

describe('staged glances with the real look controller', () => {
  const HELD: readonly (readonly [Glance | null, number])[] = [
    ['right', 2.4], [null, 0.5], ['left', 1.6], [null, 0.5], ['back', 0.8], [null, 0.5],
  ];

  function glanceThenReverse(id: keyof typeof profiles, seat: SeatOffset): Run {
    const profile = profiles[id];
    const contract = deriveVehicleAssetContract(profile);
    const centres = mirrorCentres(contract.mirrors);
    const look = createLookController(mirrorLookPoses(profile.driverEyeLocalM, centres));
    let state = createObservationState(STRICTNESS.hard, centres);
    const steps: (ObservationStep & { timeS: number })[] = [];
    let i = 0;
    const tick = (glance: Glance | null, v: number): void => {
      look.step({ mouseDx: 0, mouseDy: 0, stickX: 0, stickY: 0, glance, recenter: false }, DT);
      const pose = look.pose();
      i++;
      const step = stepObservation(state, {
        timeS: i * DT,
        lookPose: pose,
        eyeLocal: headEyeLocal(profile.driverEyeLocalM, seat, pose.yawRad, contract.headClearance),
        cockpitView: true,
        signedSpeedMps: v,
        gear: 'R',
        indicator: 'off',
      }, DT);
      state = step.state;
      steps.push({ ...step, timeS: i * DT });
    };
    for (const [glance, s] of HELD) for (let k = 0; k < Math.round(s * 120); k++) tick(glance, 0);
    for (let k = 0; k < 120; k++) tick(null, -0.5);
    return {
      steps,
      records: steps.flatMap((s) => (s.record ? [s.record] : [])),
      failures: steps.flatMap((s) => (s.failure ? [s.failure] : [])),
      state,
    };
  }

  it('staged glances pass the hard reverse check for both vehicles', () => {
    for (const id of Object.keys(profiles) as (keyof typeof profiles)[]) {
      const r = glanceThenReverse(id, ZERO_SEAT);
      expect(r.records, id).toHaveLength(1);
      expect(r.records[0], id).toMatchObject({ moment: 'reverse', missed: [] });
      expect(r.failures, id).toEqual([]);
    }
  });

  it('staged glances pass at seat extremes for both vehicles', () => {
    for (const id of Object.keys(profiles) as (keyof typeof profiles)[]) {
      const { seatRangeM } = deriveVehicleAssetContract(profiles[id]);
      for (const foreAftM of seatRangeM.foreAft) for (const heightM of seatRangeM.height) {
        const r = glanceThenReverse(id, { foreAftM, heightM });
        const label = `${id} ${foreAftM} ${heightM}`;
        expect(r.records[0], label).toMatchObject({ moment: 'reverse', missed: [] });
        expect(r.failures, label).toEqual([]);
      }
    }
  });
});
