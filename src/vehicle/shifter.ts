import type { Gear } from '../contracts';

/** Gate row, top to bottom: P, R, N, D. */
export type ShifterRow = 0 | 1 | 2 | 3;

/** `seated` is in a notch on the left; otherwise the stick is in the right-hand channel. */
export interface ShifterState {
  readonly row: ShifterRow;
  readonly seated: boolean;
}

export type ShiftMove = 'left' | 'right' | 'up' | 'down';

export const GATE_GEARS = Object.freeze(['P', 'R', 'N', 'D'] as const);

export const PARKED_SHIFTER: ShifterState = Object.freeze({ row: 0, seated: true });

/** One gate move, or null when the gate does not allow it. */
export function stepShifter(state: ShifterState, move: ShiftMove): ShifterState | null {
  if (state.seated) {
    return move === 'right' ? { row: state.row, seated: false } : null;
  }
  if (move === 'left') return { row: state.row, seated: true };
  if (move === 'up' && state.row > 0) return { row: (state.row - 1) as ShifterRow, seated: false };
  if (move === 'down' && state.row < 3) return { row: (state.row + 1) as ShifterRow, seated: false };
  return null;
}

/** Nothing is engaged in the channel, so it reads as neutral. */
export function engagedGear(state: ShifterState): Gear {
  return state.seated ? GATE_GEARS[state.row] : 'N';
}

export function seatedAt(gear: Gear): ShifterState {
  return { row: GATE_GEARS.indexOf(gear) as ShifterRow, seated: true };
}

/** Shortest legal moves from the current stick position to the target notch. */
export function pathTo(state: ShifterState, gear: Gear): ShiftMove[] {
  const target = seatedAt(gear);
  if (state.seated && state.row === target.row) return [];
  const moves: ShiftMove[] = state.seated ? ['right'] : [];
  const diff = target.row - state.row;
  for (let i = 0; i < Math.abs(diff); i++) moves.push(diff > 0 ? 'down' : 'up');
  moves.push('left');
  return moves;
}

export function shifterOf(t: { gear: Gear; shifter?: ShifterState }): ShifterState {
  return t.shifter ?? seatedAt(t.gear);
}
