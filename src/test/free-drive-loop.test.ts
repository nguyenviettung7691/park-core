import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppObservation } from '../app-observation';
import { runFreeDrive } from '../../tests/browser/fixtures/free-drive-loop';

/** The page's window as the browser tests set it up: a pad, and what was observed so far. */
function page(paused: string | null) {
  const target = Object.assign(new EventTarget(), {
    lessonPad: { axes: [0], buttons: Array.from({ length: 8 }, () => ({ value: 1, pressed: true, touched: true })) },
    parkObs: { pausedFor: () => paused },
  });
  vi.stubGlobal('window', target);
  return target;
}

const plan = { route: null, speedMps: 1, lookaheadSamples: 0, limitS: 10, hangMs: 60_000 };

describe('the free drive of the browser tests', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fails at once when the app paused before it began to listen', async () => {
    const { lessonPad } = page('contact');
    const settled = await Promise.race([
      runFreeDrive(plan).then(() => 'ended', (error: Error) => error.message),
      Promise.resolve().then(() => undefined).then(() => undefined).then(() => undefined).then(() => 'still driving'),
    ]);
    expect(settled).toBe('paused (contact) before the drive began');
    expect(lessonPad.buttons[7]!.value).toBe(0);
  });

  it('ends with what the app pauses for after that', async () => {
    const target = page(null);
    const drive = runFreeDrive(plan);
    const detail = { kind: 'paused', reason: 'contact' } as unknown as AppObservation;
    target.dispatchEvent(new CustomEvent('park-core:observation', { detail }));
    await expect(drive).resolves.toEqual({ paused: 'contact', positionM: [] });
  });

  it('gives the place of the stop, not of the last reading before it', async () => {
    const target = Object.assign(page(null), { __parkCoreRenderStats: () => ({ simulationS: 5.8 }) });
    const drive = runFreeDrive(plan);
    // Heading +X at 3 m/s, last read 0.8 simulated seconds before the contact.
    const telemetry = { simulationTimeS: 5, headingRad: -Math.PI / 2, signedSpeedMps: 3, pose: { positionM: [10, 0.5, 2] } };
    for (const detail of [{ kind: 'telemetry', telemetry }, { kind: 'paused', reason: 'contact' }]) {
      target.dispatchEvent(new CustomEvent('park-core:observation', { detail }));
    }
    const { paused, positionM } = await drive;
    expect(paused).toBe('contact');
    [12.4, 0.5, 2].forEach((at, i) => expect(positionM[i]).toBeCloseTo(at, 9));
  });
});
