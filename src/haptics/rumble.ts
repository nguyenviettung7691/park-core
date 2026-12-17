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
  effects?: readonly string[];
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

/** True when the device advertises trigger-rumble; a failing getter counts as unsupported. */
function supportsTriggers(actuator: Actuator): boolean {
  try {
    const { effects } = actuator;
    return Array.isArray(effects) && effects.includes('trigger-rumble');
  } catch {
    return false;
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

/** Stable identity of a pad across `getGamepads()` snapshots, or null. */
function padKey(pad: Gamepad | null): string | null {
  try {
    return pad ? `${pad.index}:${pad.id}` : null;
  } catch {
    return null;
  }
}

export function createRumble(getPad: () => Gamepad | null, now: () => number): Rumble {
  const state = createRumbleState();
  let settings: RumbleSettings = { enabled: true, intensity: DEFAULT_RUMBLE_INTENSITY };
  /** The device last sent an effect; stop paths reset it even after the pad is gone. */
  let last: { readonly key: string | null; actuator: Actuator } | null = null;
  let disposed = false;

  function resetLast() {
    const target = last?.actuator;
    last = null;
    // Property reads stay inside `safely`: a hostile or broken getter must not throw.
    if (target) safely(() => (typeof target.reset === 'function' ? target.reset() : undefined));
  }

  function currentPad(): Gamepad | null {
    try { return getPad(); } catch { return null; }
  }

  function apply(action: RumbleAction, pad: Gamepad | null, actuator: Actuator | null) {
    if (action === null) return;
    if (action.type === 'reset') { resetLast(); return; }
    if (!actuator) return;
    const key = padKey(pad);
    // Chromium may hand out a new actuator object per snapshot: compare devices, not objects.
    if (last !== null && last.key !== key) resetLast();
    if (last === null) last = { key, actuator };
    else last.actuator = actuator;
    const { effect } = action;
    // A trigger pulse needs a pad that offers it; any other pad gets the dual-rumble stand-in.
    const trigger = effect.trigger !== undefined && supportsTriggers(actuator) ? effect.trigger : null;
    safely(() => (typeof actuator.playEffect !== 'function' ? undefined
      : trigger !== null
        // The body motors keep carrying the continuous layers (curb rub, steering, brake, gas).
        ? actuator.playEffect('trigger-rumble', {
          startDelay: 0, duration: effect.durationMs, strongMagnitude: effect.strong,
          weakMagnitude: effect.weak, leftTrigger: trigger, rightTrigger: trigger,
        })
        : actuator.playEffect('dual-rumble', {
          startDelay: 0, duration: effect.durationMs,
          strongMagnitude: effect.fallback?.strong ?? effect.strong,
          weakMagnitude: effect.fallback?.weak ?? effect.weak,
        })));
  }

  return {
    drive(frame) {
      if (disposed) return;
      const pad = currentPad();
      const actuator = actuatorOf(pad);
      if (!actuator) {
        // The pad went away (unplugged, replaced, source changed): stop whatever it was doing.
        if (last) { resetLast(); Object.assign(state, createRumbleState()); }
        return;
      }
      apply(rumbleFrame(state, frame, now(), settings), pad, actuator);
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
