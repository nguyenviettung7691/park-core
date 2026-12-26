import { describe, expect, it } from 'vitest';
import { vi as messages } from '../messages';
import type { ParkingUpdate } from './parking';
import {
  NO_PARKING_HINTS, PARKING_HINT_MESSAGES, parkingHints, steadyHints, type ParkingHint,
} from './parking-hints';
import { scenarios } from './scenarios';

/** Standing still and secured; the hints read nothing else of the car. */
const still = { totalSpeedMps: 0, gear: 'P', parkingBrake: true, ignition: false } as const;
const parking = (overrides: Partial<ParkingUpdate> = {}): ParkingUpdate => ({
  inBay: true, reasons: [], eligible: false, dwellS: 0, complete: false, ...overrides,
});

describe('parking hints', () => {
  it('lists every reason while the car stands still in the bay, with steps left or none', () => {
    const wrong = parking({ reasons: ['rear-outside', 'crooked', 'kerb-far'] });
    for (const stepsDone of [false, true]) {
      expect(parkingHints(wrong, still, stepsDone)).toEqual(['rear-outside', 'crooked', 'kerb-far']);
    }
  });

  it('says nothing while the car moves or its middle is outside the bay', () => {
    const wrong = parking({ reasons: ['crooked'] });
    expect(parkingHints(wrong, { ...still, totalSpeedMps: 0.1 }, true)).toEqual([]);
    expect(parkingHints(wrong, { ...still, totalSpeedMps: 0.099 }, true)).toEqual(['crooked']);
    expect(parkingHints({ ...wrong, inBay: false }, still, true)).toEqual([]);
  });

  it('asks to hold still only when the rule holds and every step is done', () => {
    expect(parkingHints(parking({ eligible: true }), still, true)).toEqual(['hold']);
    // Hazard lights still on: the last step is open and its check item says so.
    expect(parkingHints(parking({ eligible: true }), still, false)).toEqual([]);
  });

  it('lists what the rule still needs of the controls once no step is open to say it', () => {
    const unsecured = { ...still, gear: 'R', parkingBrake: false, ignition: true } as const;
    expect(parkingHints(parking(), unsecured, true)).toEqual(['gear-p', 'parking-brake', 'engine-off']);
    expect(parkingHints(parking(), { ...still, gear: 'D' }, true)).toEqual(['gear-p']);
    expect(parkingHints(parking(), { ...still, parkingBrake: false }, true)).toEqual(['parking-brake']);
    expect(parkingHints(parking(), { ...still, ignition: true }, true)).toEqual(['engine-off']);
    expect(parkingHints(parking({ reasons: ['crooked'] }), { ...still, ignition: true }, true))
      .toEqual(['crooked', 'engine-off']);
    // With a step still open its check items say so, and a moving car is told nothing.
    expect(parkingHints(parking(), unsecured, false)).toEqual([]);
    expect(parkingHints(parking(), { ...unsecured, totalSpeedMps: 0.5 }, true)).toEqual([]);
  });

  it('names the controls as the check items do', () => {
    expect(PARKING_HINT_MESSAGES).toMatchObject({
      'gear-p': 'checkItemGearP', 'parking-brake': 'checkItemBrakeOn', 'engine-off': 'checkItemIgnitionOff',
    });
  });

  it('has a message for each hint, true to the lessons\' kerb gap', () => {
    const texts = Object.values(PARKING_HINT_MESSAGES).map((key) => messages[key]);
    expect(new Set(texts).size).toBe(texts.length);
    expect(messages[PARKING_HINT_MESSAGES['rear-outside']]).toBe('Đuôi xe còn ngoài vạch');
    expect(messages[PARKING_HINT_MESSAGES['rear-near-line']]).toBe('Đuôi xe còn sát vạch');
    expect(messages[PARKING_HINT_MESSAGES.backwards]).toBe('Xe đang quay ngược đầu so với ô');
    for (const { target } of Object.values(scenarios)) {
      expect(target.stationaryDwellS).toBe(2);
      if (!target.curbGapRangeM) continue;
      const range = target.curbGapRangeM.map((m) => Math.round(m * 100)).join('–');
      for (const hint of ['kerb-near', 'kerb-far'] as const) {
        expect(messages[PARKING_HINT_MESSAGES[hint]]).toContain(`${range} cm`);
      }
    }
    expect(messages[PARKING_HINT_MESSAGES.hold]).toContain('hai giây');
  });
});

describe('steadying the hints', () => {
  /** Runs `hints` for each step of 1/120 s and returns what was shown after each. */
  function play(steps: readonly (readonly ParkingHint[])[]) {
    let state = NO_PARKING_HINTS;
    return steps.map((hints) => { state = steadyHints(state, hints, 1 / 120); return state.shown; });
  }
  const repeat = (hints: readonly ParkingHint[], count: number) => Array.from({ length: count }, () => [...hints]);

  it('shows a list once it has held for 0.3 s, and keeps the same array while nothing changes', () => {
    const shown = play(repeat(['crooked'], 120));
    expect(shown[30]).toEqual([]);
    expect(shown[40]).toEqual(['crooked']);
    expect(shown[119]).toBe(shown[40]);
  });

  it('does not flicker while the car rocks to a stop or a reason comes and goes', () => {
    const rocking = Array.from({ length: 10 }, () => [...repeat(['crooked'], 12), ...repeat([], 12)]).flat();
    expect(play(rocking).every((shown) => shown.length === 0)).toBe(true);
    const settled = [...repeat(['crooked'], 60),
      ...Array.from({ length: 20 }, () => [...repeat(['rear-near-line', 'crooked'], 6), ...repeat(['crooked'], 6)]).flat()];
    expect(new Set(play(settled).slice(60)).size).toBe(1);
  });

  it('goes away at once when the car moves off, and swaps when a new list has held', () => {
    const shown = play([...repeat(['crooked'], 60), [], ...repeat(['hold'], 60)]);
    expect(shown[59]).toEqual(['crooked']);
    expect(shown[60]).toEqual([]);
    expect(shown.at(-1)).toEqual(['hold']);
    const swapped = play([...repeat(['crooked'], 60), ...repeat(['hold'], 60)]);
    expect(swapped[61]).toEqual(['crooked']);
    expect(swapped.at(-1)).toEqual(['hold']);
  });
});
