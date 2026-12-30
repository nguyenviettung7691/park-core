import type { ObservationTarget, Vec3Data } from '../contracts';
import type { LookPose } from '../views/look';
import { angleBetween, viewDirection, type MirrorCentres } from '../views/look-targets';

export const MIRROR_CONE_RAD = (18 * Math.PI) / 180;
/** Whoever looks this close to a round mirror of the map looks into it. */
const ROUND_MIRROR_CONE_RAD = (5 * Math.PI) / 180;
/** One that hangs this close to the middle of a mirror of the car is behind it, out of sight. */
const BEHIND_MIRROR_RAD = (5 * Math.PI) / 180;
export const DWELL_S = 0.3;
export const MAX_LOOK_SPEED_RAD_S = (90 * Math.PI) / 180;
export const SHOULDER_YAW_RAD = (90 * Math.PI) / 180;
export const REAR_WINDOW_YAW_RAD = (135 * Math.PI) / 180;
/**
 * Look speed is measured over this many fixed steps (0.1 s at 120 Hz), not step to step, so a
 * whole render frame of mouse movement landing on one fixed step does not read as a fast spin.
 */
export const LOOK_SPEED_WINDOW_STEPS = 12;

const DWELL_EPSILON_S = 1e-9;

export const LOOK_TARGETS: readonly ObservationTarget[] = [
  'mirror-rear',
  'mirror-left',
  'mirror-right',
  'shoulder-left',
  'shoulder-right',
  'rear-window',
];

export interface LookSample {
  readonly lookPose: LookPose;
  readonly eyeLocal: Vec3Data;
  readonly cockpitView: boolean;
  /** Where the round mirrors of the map that can be seen hang, seen from the car: whoever looks at one checks no mirror. */
  readonly roundMirrors?: () => readonly Vec3Data[];
}

const MIRROR_TARGETS: readonly (readonly [ObservationTarget, keyof MirrorCentres])[] = [
  ['mirror-rear', 'rear'],
  ['mirror-left', 'left'],
  ['mirror-right', 'right'],
];

export function targetsOn(
  pose: LookPose,
  eye: Vec3Data,
  mirrors: MirrorCentres,
  roundMirrors?: () => readonly Vec3Data[],
): ReadonlySet<ObservationTarget> {
  const on = new Set<ObservationTarget>();
  const dir = viewDirection(pose);
  for (const [target, id] of MIRROR_TARGETS) {
    const c = mirrors[id];
    const toMirror: Vec3Data = [c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]];
    const off = angleBetween(dir, toMirror);
    if (off > MIRROR_CONE_RAD) continue;
    const atRound = roundMirrors?.().some(([x, y, z]) => {
      const toRound: Vec3Data = [x - eye[0], y - eye[1], z - eye[2]];
      return angleBetween(dir, toRound) < Math.min(off, ROUND_MIRROR_CONE_RAD) && angleBetween(toMirror, toRound) > BEHIND_MIRROR_RAD;
    });
    if (!atRound) on.add(target);
  }
  if (pose.yawRad >= SHOULDER_YAW_RAD) on.add('shoulder-left');
  if (pose.yawRad <= -SHOULDER_YAW_RAD) on.add('shoulder-right');
  if (pose.yawRad <= -REAR_WINDOW_YAW_RAD) on.add('rear-window');
  return on;
}

export interface LookTargetState {
  readonly mirrors: MirrorCentres;
  readonly dwellS: Readonly<Record<ObservationTarget, number>>;
  readonly lastCompletedS: Readonly<Record<ObservationTarget, number | null>>;
  /** View directions of up to the last LOOK_SPEED_WINDOW_STEPS steps, oldest first. */
  readonly recentDirections: readonly TimedDirection[];
}

interface TimedDirection {
  readonly direction: Vec3Data;
  readonly timeS: number;
}

function record<T>(value: T): Record<ObservationTarget, T> {
  return {
    'mirror-rear': value,
    'mirror-left': value,
    'mirror-right': value,
    'shoulder-left': value,
    'shoulder-right': value,
    'rear-window': value,
  };
}

export function createLookTargets(mirrors: MirrorCentres): LookTargetState {
  return { mirrors, dwellS: record(0), lastCompletedS: record<number | null>(null), recentDirections: [] };
}

export function stepLookTargets(
  state: LookTargetState,
  sample: LookSample,
  timeS: number,
  dtS: number,
): LookTargetState {
  const dir = viewDirection(sample.lookPose);
  // Angle from the oldest remembered direction (up to 0.1 s ago) over the time since then.
  const oldest = state.recentDirections[0];
  const elapsedS = oldest === undefined ? 0 : timeS - oldest.timeS;
  const speed = oldest === undefined || elapsedS <= 0 ? 0 : angleBetween(oldest.direction, dir) / elapsedS;
  const counting = sample.cockpitView && speed <= MAX_LOOK_SPEED_RAD_S;
  const on = counting ? targetsOn(sample.lookPose, sample.eyeLocal, state.mirrors, sample.roundMirrors) : new Set<ObservationTarget>();
  const dwellS = record(0);
  const completed = { ...state.lastCompletedS };
  for (const t of LOOK_TARGETS) {
    dwellS[t] = on.has(t) ? state.dwellS[t] + dtS : 0;
    if (dwellS[t] >= DWELL_S - DWELL_EPSILON_S) completed[t] = timeS;
  }
  const recentDirections = [...state.recentDirections, { direction: dir, timeS }]
    .slice(-LOOK_SPEED_WINDOW_STEPS);
  return { mirrors: state.mirrors, dwellS, lastCompletedS: completed, recentDirections };
}

export function lastCompletedS(state: LookTargetState, target: ObservationTarget): number | null {
  return state.lastCompletedS[target];
}
