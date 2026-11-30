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
}

export type RumbleAction =
  | { readonly type: 'play'; readonly effect: RumbleEffect }
  | { readonly type: 'reset' }
  | null;

export interface RumbleState {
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
    oneShotEndMs: -Infinity, oneShotRank: 0, lastScrubMs: -Infinity, active: false,
    oneShotInLastFrame: false,
  };
}

const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

/** Tie-break order when two one-shots have the same strength: higher wins. */
const PRIORITY: Readonly<Record<string, number>> = {
  impact: 6, climb: 5, bump: 4, 'parking-brake': 3, gear: 2, stalk: 1,
};

interface Candidate { strong: number; weak: number; durationMs: number; priority: number }

/** Level before intensity for one event, or null for events that do not rumble. */
function levelOf(event: DrivingEvent): Candidate | null {
  switch (event.kind) {
    case 'impact': {
      const s = clamp01(event.strength);
      return { strong: 0.4 + 0.6 * s, weak: 0.3 + 0.5 * s, durationMs: 200 + 200 * s, priority: PRIORITY.impact! };
    }
    case 'thump': {
      if (event.edge === 'curb' && event.to === 'climbing') {
        return { strong: 0.8, weak: 0.5, durationMs: 160, priority: PRIORITY.climb! };
      }
      // Floored so a creep-speed wheel-stop or curb touch is still felt (spec: strong 0.35-0.6).
      const s = clamp01(event.strength);
      return { strong: 0.35 + 0.25 * s, weak: 0.3, durationMs: 90, priority: PRIORITY.bump! };
    }
    case 'gear': return { strong: 0, weak: 0.25, durationMs: 50, priority: PRIORITY.gear! };
    case 'parking-brake': return { strong: 0.2, weak: 0.2, durationMs: 70, priority: PRIORITY['parking-brake']! };
    case 'stalk': return { strong: 0, weak: 0.15, durationMs: 35, priority: PRIORITY.stalk! };
    case 'tick': return null;
  }
}

const rankOf = (c: Candidate) => Math.max(c.strong, c.weak);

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

function effectOf(strong: number, weak: number, durationMs: number, intensity: number): RumbleEffect {
  return {
    strong: clamp01(strong * intensity),
    weak: clamp01(weak * intensity),
    durationMs: Math.min(MAX_EFFECT_MS, Math.max(0, Math.round(durationMs))),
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
    if (!state.active) return null;
    Object.assign(state, createRumbleState());
    return { type: 'reset' };
  }
  let best: Candidate | null = null;
  for (const event of frame.events) {
    const candidate = levelOf(event);
    if (!candidate) continue;
    if (!best || rankOf(candidate) > rankOf(best)
      || (rankOf(candidate) === rankOf(best) && candidate.priority > best.priority)) best = candidate;
  }
  const oneShotRunning = nowMs < state.oneShotEndMs;
  const scrub = scrubLevel(frame);
  if (best && (!oneShotRunning || rankOf(best) >= state.oneShotRank)) {
    // The one-shot replaces the running effect, so carry the curb rub on its weak motor and keep
    // it at least one scrub piece long; otherwise a light tap would make the rub drop out.
    const effect = effectOf(
      best.strong, Math.max(best.weak, scrub),
      scrub > 0 ? Math.max(best.durationMs, SCRUB_PIECE_MS) : best.durationMs, intensity,
    );
    if (scrub > 0) state.lastScrubMs = nowMs;
    state.oneShotEndMs = nowMs + effect.durationMs;
    state.oneShotRank = rankOf(best);
    state.active = true;
    state.oneShotInLastFrame = true;
    return { type: 'play', effect };
  }
  if (oneShotRunning) {
    // A weaker hit from this frame was absorbed by the stronger one still running; on a stop,
    // that one rings out in its place so the final event is still felt.
    if (best) state.oneShotInLastFrame = true;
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
  if (!state.active) return null;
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
  state.active = ringing;
  if (!ringing) { state.oneShotEndMs = -Infinity; state.oneShotRank = 0; }
  return owed ? 'reset' : 'none';
}
