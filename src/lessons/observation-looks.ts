import type { ObservationTarget, Vec3Data } from '../contracts';
import type { LookPose } from '../views/look';
import { angleBetween, viewDirection, type MirrorCentres } from '../views/look-targets';

export const MIRROR_CONE_RAD = (18 * Math.PI) / 180;
export const DWELL_S = 0.3;
export const MAX_LOOK_SPEED_RAD_S = (90 * Math.PI) / 180;
export const SHOULDER_YAW_RAD = (90 * Math.PI) / 180;
export const REAR_WINDOW_YAW_RAD = (135 * Math.PI) / 180;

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
): ReadonlySet<ObservationTarget> {
  const on = new Set<ObservationTarget>();
  const dir = viewDirection(pose);
  for (const [target, id] of MIRROR_TARGETS) {
    const c = mirrors[id];
    const toMirror: Vec3Data = [c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]];
    if (angleBetween(dir, toMirror) <= MIRROR_CONE_RAD) on.add(target);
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
  readonly previousDirection: Vec3Data | null;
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
  return { mirrors, dwellS: record(0), lastCompletedS: record<number | null>(null), previousDirection: null };
}

export function stepLookTargets(
  state: LookTargetState,
  sample: LookSample,
  timeS: number,
  dtS: number,
): LookTargetState {
  const dir = viewDirection(sample.lookPose);
  const speed = state.previousDirection === null ? 0 : angleBetween(state.previousDirection, dir) / dtS;
  const counting = sample.cockpitView && speed <= MAX_LOOK_SPEED_RAD_S;
  const on = counting ? targetsOn(sample.lookPose, sample.eyeLocal, state.mirrors) : new Set<ObservationTarget>();
  const dwellS = record(0);
  const completed = { ...state.lastCompletedS };
  for (const t of LOOK_TARGETS) {
    dwellS[t] = on.has(t) ? state.dwellS[t] + dtS : 0;
    if (dwellS[t] >= DWELL_S - DWELL_EPSILON_S) completed[t] = timeS;
  }
  return { mirrors: state.mirrors, dwellS, lastCompletedS: completed, previousDirection: dir };
}

export function lastCompletedS(state: LookTargetState, target: ObservationTarget): number | null {
  return state.lastCompletedS[target];
}
