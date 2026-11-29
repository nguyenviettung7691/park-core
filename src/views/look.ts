import { LOOK_LEFT_LIMIT_RAD, LOOK_RIGHT_LIMIT_RAD } from './head-pose';
import type { MirrorLookPoses } from './look-targets';

export type Glance = 'left' | 'right' | 'back';

/** Yaw is positive when looking left (see cameras.ts); pitch is positive when looking up. */
export interface LookPose {
  readonly yawRad: number;
  readonly pitchRad: number;
}

export interface LookStepInput {
  readonly mouseDx: number;
  readonly mouseDy: number;
  /** Gamepad right stick, -1..1; +X is right, +Y is pushed down. */
  readonly stickX: number;
  readonly stickY: number;
  readonly glance: Glance | null;
  /** While true the pose eases to 0/0 and wins over mouse/stick input. Pass it as a one-shot. */
  readonly recenter: boolean;
  /** Stage held side glances through the mirrors. Defaults to true; false goes straight to the shoulder (chase view). */
  readonly staged?: boolean;
}

const DEG = Math.PI / 180;
const PITCH_DOWN_LIMIT_RAD = 45 * DEG;
const PITCH_UP_LIMIT_RAD = 35 * DEG;
const MOUSE_RAD_PER_PX = 0.002;
const STICK_DEADZONE = 0.15;
const STICK_YAW_RATE_RAD_S = 180 * DEG;
const STICK_PITCH_RATE_RAD_S = 120 * DEG;
const SPRING_OMEGA = 16;
const SNAP_ANGLE_RAD = 0.05 * DEG;
const SNAP_SPEED_RAD_S = 0.5 * DEG;

/** Seconds a held glance dwells on each mirror stage before moving on. */
export const GLANCE_MIRROR_STAGE_S = 0.8;

const GLANCE_TARGETS: Record<Glance, LookPose> = {
  left: { yawRad: 110 * DEG, pitchRad: 0 },
  right: { yawRad: -110 * DEG, pitchRad: 0 },
  back: { yawRad: -160 * DEG, pitchRad: -5 * DEG },
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function stickAxis(v: number): number {
  const a = Math.abs(v);
  if (a < STICK_DEADZONE) return 0;
  return Math.sign(v) * Math.min(1, (a - STICK_DEADZONE) / (1 - STICK_DEADZONE));
}

function clampYaw(yaw: number): number {
  return clamp(yaw, -LOOK_RIGHT_LIMIT_RAD, LOOK_LEFT_LIMIT_RAD);
}

function clampPitch(pitch: number): number {
  return clamp(pitch, -PITCH_DOWN_LIMIT_RAD, PITCH_UP_LIMIT_RAD);
}

/**
 * Fixed-step look controller. The free pose (mouse/stick) is frozen while a glance is held,
 * and the displayed pose follows its target with a critically damped spring.
 *
 * With `mirrors` (the vehicle's mirror look poses), held side glances are staged so they cover
 * the mirror checks: look-left holds the left mirror for GLANCE_MIRROR_STAGE_S, then turns to
 * the left shoulder; look-right holds the rear-view mirror, then the right mirror (each for
 * GLANCE_MIRROR_STAGE_S), then turns to the right shoulder. Look-back is never staged. Without
 * `mirrors`, every glance goes straight to its shoulder / rear-window pose.
 */
export function createLookController(mirrors?: MirrorLookPoses): {
  step(input: LookStepInput, dtS: number): void;
  pose(): LookPose;
  reset(): void;
} {
  let freeYaw = 0;
  let freePitch = 0;
  let yaw = 0;
  let pitch = 0;
  let yawVel = 0;
  let pitchVel = 0;
  /** True while the displayed pose equals the free pose and follows it directly. */
  let tracking = true;
  let heldGlance: Glance | null = null;
  let heldS = 0;

  function glanceTarget(glance: Glance, staged: boolean): LookPose {
    if (!staged) return GLANCE_TARGETS[glance];
    if (mirrors && glance === 'left') return heldS < GLANCE_MIRROR_STAGE_S ? mirrors.left : GLANCE_TARGETS.left;
    if (mirrors && glance === 'right') {
      if (heldS < GLANCE_MIRROR_STAGE_S) return mirrors.rear;
      if (heldS < 2 * GLANCE_MIRROR_STAGE_S) return mirrors.right;
    }
    return GLANCE_TARGETS[glance];
  }

  function spring(x: number, v: number, target: number, dt: number): [number, number] {
    const acc = SPRING_OMEGA * SPRING_OMEGA * (target - x) - 2 * SPRING_OMEGA * v;
    const nv = v + acc * dt;
    return [x + nv * dt, nv];
  }

  return {
    step(input, dtS) {
      const values = [input.mouseDx, input.mouseDy, input.stickX, input.stickY, dtS];
      if (values.some((v) => !Number.isFinite(v))) throw new RangeError('Look inputs must be finite');
      if (dtS <= 0) throw new RangeError('dtS must be positive');

      const glance = input.glance;
      if (glance !== heldGlance) {
        heldGlance = glance;
        heldS = 0;
      }
      if (glance !== null) heldS += dtS;
      if (input.recenter) {
        freeYaw = 0;
        freePitch = 0;
        tracking = false;
      } else if (glance === null) {
        const dYaw = -input.mouseDx * MOUSE_RAD_PER_PX - stickAxis(input.stickX) * STICK_YAW_RATE_RAD_S * dtS;
        const dPitch = -input.mouseDy * MOUSE_RAD_PER_PX - stickAxis(input.stickY) * STICK_PITCH_RATE_RAD_S * dtS;
        // During an ease (glance release, recenter) input moves the spring's target, the free
        // pose, so small mouse/stick noise never cancels the return.
        if (dYaw !== 0 || dPitch !== 0) {
          freeYaw = clampYaw(freeYaw + dYaw);
          freePitch = clampPitch(freePitch + dPitch);
        }
      }

      if (glance !== null) tracking = false;

      if (tracking) {
        yaw = freeYaw;
        pitch = freePitch;
        return;
      }

      const target = glance !== null ? glanceTarget(glance, input.staged ?? true) : { yawRad: freeYaw, pitchRad: freePitch };
      [yaw, yawVel] = spring(yaw, yawVel, target.yawRad, dtS);
      [pitch, pitchVel] = spring(pitch, pitchVel, target.pitchRad, dtS);

      if (
        glance === null &&
        Math.abs(yaw - freeYaw) < SNAP_ANGLE_RAD &&
        Math.abs(pitch - freePitch) < SNAP_ANGLE_RAD &&
        Math.abs(yawVel) < SNAP_SPEED_RAD_S &&
        Math.abs(pitchVel) < SNAP_SPEED_RAD_S
      ) {
        yaw = freeYaw;
        pitch = freePitch;
        yawVel = 0;
        pitchVel = 0;
        tracking = true;
      }
    },
    pose() {
      return { yawRad: yaw, pitchRad: pitch };
    },
    reset() {
      freeYaw = freePitch = yaw = pitch = yawVel = pitchVel = 0;
      tracking = true;
      heldGlance = null;
      heldS = 0;
    },
  };
}
