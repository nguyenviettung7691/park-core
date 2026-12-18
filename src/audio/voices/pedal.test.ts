import { describe, expect, it } from 'vitest';
import { PEDAL_PEAK_GAIN } from '../mix';
import type { BurstOptions, VoiceKit } from './core';
import { pedalEdge, playPedal } from './pedal';

describe('pedalEdge', () => {
  it('detects press and release across 0.05 only', () => {
    expect(pedalEdge(0, 0.2, 0.01)?.kind).toBe('press');
    expect(pedalEdge(0.2, 0, 0.01)?.kind).toBe('release');
    expect(pedalEdge(0.2, 0.3, 0.01)).toBeNull();
    expect(pedalEdge(0, 0.04, 0.01)).toBeNull();
  });

  it('rejects non-finite input and non-positive dt', () => {
    expect(pedalEdge(Number.NaN, 0.2, 0.01)).toBeNull();
    expect(pedalEdge(0, Number.NaN, 0.01)).toBeNull();
    expect(pedalEdge(0, 0.2, 0)).toBeNull();
    expect(pedalEdge(0, 0.2, -1)).toBeNull();
    expect(pedalEdge(0, 0.2, Number.NaN)).toBeNull();
  });

  it('scales strength with speed, clamped to 0.2..1', () => {
    expect(pedalEdge(0, 0.5, 0.01)!.strength).toBe(1);
    expect(pedalEdge(0, 0.1, 10)!.strength).toBe(0.2);
  });
});

describe('playPedal', () => {
  it('plays one burst, quieter on release', () => {
    const bursts: BurstOptions[] = [];
    const kit = { burst: (o: BurstOptions) => { bursts.push(o); } } as unknown as VoiceKit;
    playPedal(kit, { kind: 'press', strength: 1 });
    playPedal(kit, { kind: 'release', strength: 1 });
    expect(bursts).toHaveLength(2);
    expect(bursts[0]!.peak).toBeLessThanOrEqual(PEDAL_PEAK_GAIN);
    expect(bursts[1]!.peak).toBeLessThan(bursts[0]!.peak);
  });
});
