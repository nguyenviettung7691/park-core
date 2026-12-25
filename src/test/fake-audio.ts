import { vi } from 'vitest';

/** Test doubles for the Web Audio nodes the soundscape builds. */
export class FakeParam {
  value = 0;
  readonly setValueAtTime = vi.fn((value: number) => { this.value = value; });
  readonly setTargetAtTime = vi.fn((value: number) => { this.value = value; });
  readonly linearRampToValueAtTime = vi.fn((value: number) => { this.value = value; });
  readonly exponentialRampToValueAtTime = vi.fn();
  readonly cancelScheduledValues = vi.fn();
}

class FakeNode {
  readonly connect = vi.fn();
  readonly disconnect = vi.fn();
}

class FakeGain extends FakeNode { readonly gain = new FakeParam(); }
export class FakePanner extends FakeNode { readonly pan = new FakeParam(); }
class FakeFilter extends FakeNode {
  type = 'lowpass';
  readonly frequency = new FakeParam();
  readonly Q = new FakeParam();
}
class FakeOscillator extends FakeNode {
  type = 'sine';
  readonly frequency = new FakeParam();
  readonly start = vi.fn();
  readonly stop = vi.fn();
}
class FakeSource extends FakeNode {
  buffer: unknown = null;
  loop = false;
  onended: (() => void) | null = null;
  readonly start = vi.fn();
  readonly stop = vi.fn();
}

/** Records every node so tests can inspect the graph. */
export class RecordingContext {
  state: AudioContextState = 'suspended';
  currentTime = 0;
  readonly resume = vi.fn(async () => { this.state = 'running'; });
  readonly suspend = vi.fn(async () => { this.state = 'suspended'; });
  readonly close = vi.fn(async () => { this.state = 'closed'; });
  readonly sampleRate = 8000;
  readonly destination = new FakeNode();
  readonly gains: FakeGain[] = [];
  readonly filters: FakeFilter[] = [];
  readonly oscillators: FakeOscillator[] = [];
  readonly sources: FakeSource[] = [];
  readonly panners: FakePanner[] = [];
  createGain() { const node = new FakeGain(); this.gains.push(node); return node; }
  createBiquadFilter() { const node = new FakeFilter(); this.filters.push(node); return node; }
  createOscillator() { const node = new FakeOscillator(); this.oscillators.push(node); return node; }
  createBufferSource() { const node = new FakeSource(); this.sources.push(node); return node; }
  createStereoPanner() { const node = new FakePanner(); this.panners.push(node); return node; }
  createBuffer(_channels: number, length: number, sampleRate: number) {
    // A browser need only support 8000 to 96000 Hz; Firefox throws below 8000.
    if (!(sampleRate >= 8000 && sampleRate <= 96000)) {
      throw new DOMException(`Unsupported sample rate: ${sampleRate}`, 'NotSupportedError');
    }
    const data = new Float32Array(length);
    return { length, getChannelData: () => data };
  }
}

/**
 * Node factories the driving layer needs, for hand-written beep fakes: the first gain and
 * oscillator stay the fake's own beep nodes, later ones are recorded in `driving`.
 */
export function drivingNodes(beep: { gainNode: unknown; oscillator: unknown }) {
  const driving = new RecordingContext();
  let gains = 0;
  let oscillators = 0;
  return {
    driving,
    sampleRate: driving.sampleRate,
    createGain: () => (gains++ === 0 ? beep.gainNode : driving.createGain()),
    createOscillator: () => (oscillators++ === 0 ? beep.oscillator : driving.createOscillator()),
    createBiquadFilter: () => driving.createBiquadFilter(),
    createBuffer: (channels: number, length: number, sampleRate: number) =>
      driving.createBuffer(channels, length, sampleRate),
    createBufferSource: () => driving.createBufferSource(),
    createStereoPanner: () => driving.createStereoPanner(),
  };
}
