import { describe, expect, it } from 'vitest';
import {
  GEAR_PEAK_GAIN, HANDBRAKE_PEAK_GAIN, HAZARD_BUTTON_PEAK_GAIN, HEADLIGHT_PEAK_GAIN,
  SEATBELT_PEAK_GAIN, STALK_PEAK_GAIN,
} from '../mix';
import type { BurstOptions, VoiceKit } from './core';
import { playSwitch, type SwitchEvent } from './switches';

function stubKit() {
  const bursts: BurstOptions[] = [];
  const kit = { burst: (o: BurstOptions) => { bursts.push(o); } } as unknown as VoiceKit;
  return { bursts, kit };
}

function play(event: SwitchEvent, gear: 'P' | 'R' | 'D' | 'N' = 'D') {
  const { bursts, kit } = stubKit();
  playSwitch(kit, event, gear);
  return bursts;
}

describe('switch voices', () => {
  it('handbrake on ratchets 4 to 6 clicks and off clunks once', () => {
    const on = play({ kind: 'parking-brake', on: true });
    expect(on.length).toBeGreaterThanOrEqual(4);
    expect(on.length).toBeLessThanOrEqual(6);
    expect(on[0]!.cutoffHz).toBeGreaterThan(on[on.length - 1]!.cutoffHz);
    expect(play({ kind: 'parking-brake', on: false })).toHaveLength(1);
  });

  it('headlights on and off are one burst each, off lower', () => {
    const on = play({ kind: 'headlights', on: true });
    const off = play({ kind: 'headlights', on: false });
    expect(on).toHaveLength(1);
    expect(off).toHaveLength(1);
    expect(off[0]!.cutoffHz).toBeLessThan(on[0]!.cutoffHz);
  });

  it('seatbelt snaps twice on buckle and once on release', () => {
    expect(play({ kind: 'seatbelt', on: true })).toHaveLength(2);
    expect(play({ kind: 'seatbelt', on: false })).toHaveLength(1);
  });

  it('P and R clunk harder than D', () => {
    const peak = (gear: 'P' | 'R' | 'D') => Math.max(...play({ kind: 'gear' }, gear).map((b) => b.peak));
    expect(peak('P')).toBeGreaterThan(peak('D'));
    expect(peak('R')).toBeGreaterThan(peak('D'));
  });

  it('every burst stays at or under its voice peak', () => {
    const cases: [SwitchEvent, number][] = [
      [{ kind: 'parking-brake', on: true }, HANDBRAKE_PEAK_GAIN],
      [{ kind: 'parking-brake', on: false }, HANDBRAKE_PEAK_GAIN],
      [{ kind: 'headlights', on: true }, HEADLIGHT_PEAK_GAIN],
      [{ kind: 'headlights', on: false }, HEADLIGHT_PEAK_GAIN],
      [{ kind: 'gear' }, GEAR_PEAK_GAIN],
      [{ kind: 'stalk' }, STALK_PEAK_GAIN],
      [{ kind: 'seatbelt', on: true }, SEATBELT_PEAK_GAIN],
      [{ kind: 'seatbelt', on: false }, SEATBELT_PEAK_GAIN],
      [{ kind: 'hazard', on: true }, HAZARD_BUTTON_PEAK_GAIN],
    ];
    for (const [event, max] of cases) {
      for (const gear of ['P', 'R', 'D'] as const) {
        const bursts = play(event, gear);
        expect(bursts.length).toBeGreaterThan(0);
        for (const b of bursts) {
          expect(b.peak).toBeGreaterThan(0);
          expect(b.peak).toBeLessThanOrEqual(max);
        }
      }
    }
  });
});
