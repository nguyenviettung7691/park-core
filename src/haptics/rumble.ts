import type { DrivingFrame } from '../audio/driving';
import {
  createRumbleState, DEFAULT_RUMBLE_INTENSITY, rumbleFrame, rumbleStop, type RumbleAction,
  type RumbleSettings,
} from './rumble-model';

/** Controller rumble driven by the same per-step frames as the driving sounds. Never throws. */
export interface Rumble {
  drive(frame: DrivingFrame): void;
  /** Ends rumble on a stop path; a one-shot from the final frame rings out (bounded). */
  stop(): void;
  setSettings(settings: RumbleSettings): void;
  dispose(): void;
}

interface Actuator {
  playEffect?: (type: string, params: Record<string, number>) => unknown;
  reset?: () => unknown;
}

/** Runs an actuator call, swallowing synchronous throws and promise rejections. */
function safely(call: () => unknown): void {
  try {
    const result = call();
    if (result && typeof (result as Promise<unknown>).catch === 'function') {
      (result as Promise<unknown>).catch(() => {});
    }
  } catch {
    // Rumble is best-effort feedback; a failing device must never disturb the drive.
  }
}

function actuatorOf(pad: Gamepad | null): Actuator | null {
  try {
    const actuator = (pad as { vibrationActuator?: unknown } | null)?.vibrationActuator;
    return actuator && typeof actuator === 'object' ? actuator as Actuator : null;
  } catch {
    return null;
  }
}

export function createRumble(getPad: () => Gamepad | null, now: () => number): Rumble {
  const state = createRumbleState();
  let settings: RumbleSettings = { enabled: true, intensity: DEFAULT_RUMBLE_INTENSITY };
  /** The actuator last sent an effect; stop paths reset this one even after the pad is gone. */
  let last: Actuator | null = null;
  let disposed = false;

  function resetLast() {
    const actuator = last;
    last = null;
    if (actuator && typeof actuator.reset === 'function') safely(() => actuator.reset!());
  }

  function currentPad(): Gamepad | null {
    try { return getPad(); } catch { return null; }
  }

  function apply(action: RumbleAction, actuator: Actuator | null) {
    if (action === null) return;
    if (action.type === 'reset') { resetLast(); return; }
    if (!actuator || typeof actuator.playEffect !== 'function') return;
    if (last !== null && last !== actuator) resetLast();
    last = actuator;
    const { effect } = action;
    safely(() => actuator.playEffect!('dual-rumble', {
      startDelay: 0, duration: effect.durationMs,
      strongMagnitude: effect.strong, weakMagnitude: effect.weak,
    }));
  }

  return {
    drive(frame) {
      if (disposed) return;
      const actuator = actuatorOf(currentPad());
      if (!actuator) {
        // The pad went away (unplugged, replaced, source changed): stop whatever it was doing.
        if (last) { resetLast(); Object.assign(state, createRumbleState()); }
        return;
      }
      apply(rumbleFrame(state, frame, now(), settings), actuator);
    },
    stop() {
      if (disposed) return;
      if (rumbleStop(state, now()) === 'reset') resetLast();
    },
    setSettings(value) {
      if (disposed) return;
      settings = value;
      if (!value.enabled || !(value.intensity > 0)) {
        Object.assign(state, createRumbleState());
        resetLast();
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      resetLast();
    },
  };
}
