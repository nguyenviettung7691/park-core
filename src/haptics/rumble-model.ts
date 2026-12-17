import type { DrivingFrame } from '../audio/driving';
import type { DrivingEvent } from '../audio/driving-events';

/** Default rumble intensity when the setting is absent. */
export const DEFAULT_RUMBLE_INTENSITY = 0.7;
/** Each continuous scrub piece; it overlaps the next refresh and ends by itself if refreshes stop. */
export const SCRUB_PIECE_MS = 120;
/** Minimum interval between scrub refreshes, so a long rub never re-sends every frame. */
export const SCRUB_REFRESH_MS = 80;
/** Upper bound for every effect, so a missed stop can never leave the device rumbling for long. */
export const MAX_EFFECT_MS = 500;
const SCRUB_MIN_SPEED_MPS = 0.05;

export interface RumbleSettings {
  readonly enabled: boolean;
  readonly intensity: number;
}

export interface RumbleEffect {
  readonly strong: number;
  readonly weak: number;
  readonly durationMs: number;
  /** Trigger-motor magnitude: sent as trigger-rumble where supported, else strong/weak stand in. */
  readonly trigger?: number;
  /** Dual-rumble stand-in for a trigger pulse on pads without trigger motors. */
  readonly fallback?: { readonly strong: number; readonly weak: number };
}

export type RumbleAction =
  | { readonly type: 'play'; readonly effect: RumbleEffect }
  | { readonly type: 'reset' }
  | null;

interface Candidate {
  strong: number; weak: number; durationMs: number; priority: number; trigger?: number;
  fallback?: { strong: number; weak: number };
  /** Part of a multi-piece sequence: waits for a running piece instead of being dropped. */
  seq?: boolean;
  /** A short click that must not be stretched to a scrub piece. */
  click?: boolean;
}

/** One piece of a one-shot, due at an absolute wall-clock time. */
interface PendingPiece {
  readonly atMs: number;
  readonly piece: Candidate;
  /** Held back by a running piece: plays only once nothing is running, never cutting it. */
  readonly late?: boolean;
}

export interface RumbleState {
  /** Pieces of one-shots that have not played yet, such as the second wiper swish. */
  pending: PendingPiece[];
  /** Steering-wheel angle and simulation time of the previous frame, for the turning rate. */
  prevSteeringRad: number | null;
  prevSteeringS: number;
  /** Wall-clock end of the running one-shot, or -Infinity. */
  oneShotEndMs: number;
  oneShotRank: number;
  /** Wall-clock time of the last scrub piece, or -Infinity. */
  lastScrubMs: number;
  /** True while something may still be playing and a reset is owed when it should stop. */
  active: boolean;
  /** True when the latest frame started a one-shot: only that one may ring out on a stop. */
  oneShotInLastFrame: boolean;
}

export function createRumbleState(): RumbleState {
  return {
    pending: [], prevSteeringRad: null, prevSteeringS: 0, oneShotEndMs: -Infinity, oneShotRank: 0, lastScrubMs: -Infinity, active: false,
    oneShotInLastFrame: false,
  };
}

const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

/** Tie-break order when two one-shots have the same strength: higher wins. */
const PRIORITY: Readonly<Record<string, number>> = {
  impact: 6, climb: 5, bump: 4, 'parking-brake': 3, gear: 2, stalk: 1, switch: 1,
};

/** The pieces of an event with their start offsets; empty for events that do not rumble. */
function piecesOf(event: DrivingEvent): readonly { readonly offsetMs: number; readonly piece: Candidate }[] {
  const one = (piece: Candidate) => [{ offsetMs: 0, piece }];
  const sw = PRIORITY.switch!;
  switch (event.kind) {
    case 'impact': {
      const s = clamp01(event.strength);
      return one({ strong: 0.4 + 0.6 * s, weak: 0.3 + 0.5 * s, durationMs: 200 + 200 * s, priority: PRIORITY.impact! });
    }
    case 'thump': {
      if (event.edge === 'curb' && event.to === 'climbing') {
        return one({ strong: 0.8, weak: 0.5, durationMs: 160, priority: PRIORITY.climb! });
      }
      // Floored so a creep-speed wheel-stop or curb touch is still felt (spec: strong 0.35-0.6).
      const s = clamp01(event.strength);
      return one({ strong: 0.35 + 0.25 * s, weak: 0.3, durationMs: 90, priority: PRIORITY.bump! });
    }
    case 'gear': return one({ strong: 0.3, weak: 0.5, durationMs: 90, priority: PRIORITY.gear! });
    case 'parking-brake':
      return one({ strong: 0.6, weak: 0.5, durationMs: 140, priority: PRIORITY['parking-brake']! });
    case 'stalk': return one({ strong: 0, weak: 0.15, durationMs: 35, priority: PRIORITY.stalk! });
    case 'wipers': {
      const swish = { strong: 0, weak: 0.45, durationMs: 70, priority: sw, seq: true };
      return [{ offsetMs: 0, piece: swish }, { offsetMs: 160, piece: swish }];
    }
    case 'headlights':
      return one({
        strong: 0, weak: 0, trigger: 0.5, fallback: { strong: 0.2, weak: 0.35 }, durationMs: 90, priority: sw,
      });
    case 'seatbelt': {
      const click = { strong: 0.25, weak: 0.3, durationMs: 25, priority: sw, seq: true, click: true };
      return [{ offsetMs: 0, piece: click }, { offsetMs: 85, piece: click }];
    }
    case 'hazard': return one({ strong: 0.15, weak: 0.2, durationMs: 25, priority: sw, click: true });
    case 'ignition': {
      if (!event.on) return one({ strong: 0.5, weak: 0.3, durationMs: 100, priority: sw });
      const pieces: { offsetMs: number; piece: Candidate }[] = [];
      for (let i = 0; i < 5; i += 1) {
        pieces.push({ offsetMs: 140 * i, piece: { strong: 0.35, weak: 0.5, durationMs: 80, priority: sw, seq: true } });
      }
      pieces.push({ offsetMs: 700, piece: { strong: 0.9, weak: 0.6, durationMs: 120, priority: sw, seq: true } });
      for (let i = 0; i < 6; i += 1) {
        pieces.push({ offsetMs: 820 + 100 * i,
          piece: { strong: 0, weak: 0.3 - 0.05 * i, durationMs: 100, priority: sw, seq: true } });
      }
      return pieces;
    }
    case 'tick': return [];
  }
}

const rankOf = (c: Candidate) => Math.max(c.strong, c.weak, c.trigger ?? 0);

/** Weak-motor scrub level before intensity, or 0 when no curb is rubbing. */
function scrubLevel(frame: DrivingFrame): number {
  const speed = Math.abs(frame.snapshot.telemetry.signedSpeedMps);
  if (!(speed > SCRUB_MIN_SPEED_MPS)) return 0;
  let touching = 0;
  for (const edge of frame.snapshot.wheelEdges) {
    if (edge.kind === 'curb' && edge.state === 'touching') touching += 1;
  }
  if (touching === 0) return 0;
  return Math.min(0.35, 0.15 + 0.1 * Math.min(speed, 1.5) + 0.03 * (touching - 1));
}

/**
 * Weak-motor level of everything that rumbles continuously: the curb scrub plus, with the engine
 * on, steering (by wheel rate), brake (by pressure) and gas (by throttle, wobbling with time).
 */
function continuousLevel(frame: DrivingFrame, state: RumbleState, nowMs: number): number {
  const t = frame.snapshot.telemetry;
  let rate = 0;
  if (state.prevSteeringRad !== null) {
    const dt = t.simulationTimeS - state.prevSteeringS;
    if (dt > 0) rate = Math.abs(t.steeringWheelRad - state.prevSteeringRad) / dt;
  }
  state.prevSteeringRad = t.steeringWheelRad;
  state.prevSteeringS = t.simulationTimeS;
  let level = scrubLevel(frame);
  if (!t.ignition) return clamp01(level);
  const speed = Math.abs(t.signedSpeedMps);
  if (speed > 0.05 && rate > 0.05) level += 0.05 + 0.07 * Math.min(1, rate);
  if (speed > 0.2 && t.brake > 0.05) level += 0.04 + 0.06 * clamp01(t.brake);
  const throttle = clamp01(t.throttle ?? 0);
  if (throttle > 0.02) {
    // Engine-like flutter: the pulse rate climbs with speed. The refresh pieces are coarse, so
    // this reads as an irregular idle-to-revving shudder rather than a clean tone.
    const hz = 8 + 14 * Math.min(1, speed / 10);
    const wobble = (1 + Math.sin(2 * Math.PI * hz * nowMs / 1000)) / 2;
    level += 0.05 + 0.1 * throttle * wobble;
  }
  return clamp01(level);
}

function effectOf(
  strong: number, weak: number, durationMs: number, intensity: number, trigger?: number,
  fallback?: { strong: number; weak: number },
): RumbleEffect {
  return {
    strong: clamp01(strong * intensity),
    weak: clamp01(weak * intensity),
    durationMs: Math.min(MAX_EFFECT_MS, Math.max(0, Math.round(durationMs))),
    ...(trigger === undefined ? {} : { trigger: clamp01(trigger * intensity) }),
    ...(fallback === undefined ? {} : {
      fallback: { strong: clamp01(fallback.strong * intensity), weak: clamp01(fallback.weak * intensity) },
    }),
  };
}

/**
 * Turns one flushed driving frame into at most one actuator action. The strongest one-shot wins
 * and is never cut by scrub or by a weaker one-shot; scrub is refreshed in short pieces.
 */
export function rumbleFrame(
  state: RumbleState, frame: DrivingFrame, nowMs: number, settings: RumbleSettings,
): RumbleAction {
  state.oneShotInLastFrame = false;
  const intensity = clamp01(settings.intensity);
  if (!settings.enabled || intensity === 0) {
    const owed = state.active;
    Object.assign(state, createRumbleState());
    return owed ? { type: 'reset' } : null;
  }
  for (const event of frame.events) {
    // Switching the engine off cancels a start sequence that is still cranking.
    if (event.kind === 'ignition') state.pending = [];
    for (const { offsetMs, piece } of piecesOf(event)) state.pending.push({ atMs: nowMs + offsetMs, piece });
  }
  let best: Candidate | null = null;
  let bestEntry: PendingPiece | null = null;
  const later: PendingPiece[] = [];
  const due: PendingPiece[] = [];
  for (const entry of state.pending) {
    if (entry.atMs > nowMs) { later.push(entry); continue; }
    due.push(entry);
    const candidate = entry.piece;
    if (!best || rankOf(candidate) > rankOf(best)
      || (rankOf(candidate) === rankOf(best) && candidate.priority > best.priority)) {
      best = candidate;
      bestEntry = entry;
    }
  }
  state.pending = later;
  const oneShotRunning = nowMs < state.oneShotEndMs;
  const scrub = continuousLevel(frame, state, nowMs);
  const waiting = (entries: readonly PendingPiece[]): PendingPiece[] => entries
    .filter((entry) => entry.piece.seq === true).map((entry) => ({ ...entry, late: true }));
  const lateBest = bestEntry?.late === true;
  // A piece of a sequence never cuts a running piece of the same rank (a backlog would blur the
  // crank pulses into one buzz); anything else cuts at equal rank or above.
  const cuts = best !== null && (best.seq === true
    ? rankOf(best) > state.oneShotRank : rankOf(best) >= state.oneShotRank);
  if (best && (!oneShotRunning || (cuts && !lateBest))) {
    // The one-shot replaces the running effect, so carry the curb rub on its weak motor and keep
    // it at least one scrub piece long; otherwise a light tap would make the rub drop out.
    const effect = effectOf(
      best.strong, Math.max(best.weak, scrub),
      scrub > 0 && best.click !== true ? Math.max(best.durationMs, SCRUB_PIECE_MS) : best.durationMs,
      intensity, best.trigger, best.fallback === undefined ? undefined : {
        strong: best.fallback.strong, weak: Math.max(best.fallback.weak, scrub),
      },
    );
    // Pieces of a sequence that were due but did not play wait for the next frame, so uneven
    // frame timing never drops a part of the start sequence.
    state.pending.push(...waiting(due.filter((entry) => entry !== bestEntry)));
    // A short click replaces the running rub for only its own length: the rub is due again
    // the moment the click ends.
    if (scrub > 0) {
      state.lastScrubMs = best.click === true ? nowMs + effect.durationMs - SCRUB_REFRESH_MS : nowMs;
    }
    state.oneShotEndMs = nowMs + effect.durationMs;
    state.oneShotRank = rankOf(best);
    state.active = true;
    state.oneShotInLastFrame = true;
    return { type: 'play', effect };
  }
  if (oneShotRunning) {
    // Sequence pieces that were absorbed by the running piece wait for it to end.
    state.pending.push(...waiting(due));
    // A weaker hit from this frame was absorbed by the stronger one still running; on a stop,
    // that one rings out in its place so the final event is still felt. A piece that has only
    // been waiting behind it does not count: the running effect did not start in this frame.
    if (best && !lateBest) state.oneShotInLastFrame = true;
    return null;
  }
  if (scrub > 0) {
    // Refreshing every 80 ms with 120 ms pieces leaves 40 ms of overlap, so the rub stays
    // continuous without re-sending on every frame.
    if (nowMs - state.lastScrubMs < SCRUB_REFRESH_MS) return null;
    state.lastScrubMs = nowMs;
    state.active = true;
    return { type: 'play', effect: effectOf(0, scrub, SCRUB_PIECE_MS, intensity) };
  }
  if (!state.active || state.pending.length > 0) return null;
  state.active = false;
  state.lastScrubMs = -Infinity;
  return { type: 'reset' };
}

/**
 * Call on a stop path after the final flush. Returns 'none' when the final flush started a
 * one-shot that is still running (it is bounded and rings out, e.g. the curb climb that failed
 * a lesson); otherwise 'reset' if anything was active. Scrub state is cleared either way.
 */
export function rumbleStop(state: RumbleState, nowMs: number): 'reset' | 'none' {
  const ringing = state.oneShotInLastFrame && nowMs < state.oneShotEndMs;
  state.oneShotInLastFrame = false;
  const owed = state.active && !ringing;
  state.lastScrubMs = -Infinity;
  state.pending = [];
  state.active = ringing;
  if (!ringing) { state.oneShotEndMs = -Infinity; state.oneShotRank = 0; }
  return owed ? 'reset' : 'none';
}
