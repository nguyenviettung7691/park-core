import { expect, type Page } from '@playwright/test';
import { enterLessonMenu, startFreeDrive } from '../ui-journey';
import { untilSimulated } from './frames';

interface TestAudioStats {
  contexts: number; resumes: number; suspends: number; closes: number; gainValues: number[];
}
declare global {
  interface Window { testAudioStats: TestAudioStats }
}

export async function open(page: Page) {
  await page.goto('/');
  await enterLessonMenu(page);
  await startFreeDrive(page);
  await expect(page.locator('#simulation')).toBeFocused();
  await expect(page.locator('#telemetry')).toBeVisible();
}

export async function waitForPointerLock(page: Page) {
  // The id, not the element: before the canvas exists both sides of a comparison would be null.
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.id)).toBe('simulation');
}

export async function installAudioMock(page: Page, unavailable = false) {
  await page.addInitScript((isUnavailable) => {
    const stats = { contexts: 0, resumes: 0, suspends: 0, closes: 0, gainValues: [] as number[] };
    window.testAudioStats = stats;
    const param = () => ({
      value: 0,
      setValueAtTime: () => undefined,
      setTargetAtTime: () => undefined,
      linearRampToValueAtTime: () => undefined,
      exponentialRampToValueAtTime: () => undefined,
      cancelScheduledValues: () => undefined,
    });
    const node = () => ({ connect: () => undefined, disconnect: () => undefined });
    const source = () => ({
      ...node(), start: () => undefined, stop: () => undefined, onended: null,
      buffer: null as unknown, loop: false,
    });
    class TestAudioContext {
      state: AudioContextState = 'suspended';
      currentTime = 0;
      sampleRate = 8000;
      destination = {};
      private gains = 0;
      constructor() { stats.contexts++; }
      createOscillator() {
        return { ...source(), type: 'sine', frequency: param() };
      }
      /** The first gain is the sensor beep: only its values are recorded in gainValues. */
      createGain() {
        if (this.gains++ > 0) return { ...node(), gain: param() };
        const gain = {
          ...param(),
          setValueAtTime(value: number) {
            gain.value = value;
            stats.gainValues.push(value);
          },
        };
        return { gain, ...node() };
      }
      createBiquadFilter() {
        return { ...node(), type: 'lowpass', frequency: param(), Q: param() };
      }
      createBuffer(_channels: number, length: number) {
        const data = new Float32Array(length);
        return { length, getChannelData: () => data };
      }
      createBufferSource() { return source(); }
      resume() {
        stats.resumes++;
        if (isUnavailable) return Promise.reject(new DOMException('Denied', 'NotAllowedError'));
        this.state = 'running';
        return Promise.resolve();
      }
      suspend() {
        stats.suspends++;
        this.state = 'suspended';
        return Promise.resolve();
      }
      close() {
        stats.closes++;
        this.state = 'closed';
        return Promise.resolve();
      }
    }
    Object.defineProperty(globalThis, 'AudioContext', {
      configurable: true, value: TestAudioContext,
    });
  }, unavailable);
}

type GateMoves = readonly (readonly [key: string, label: string])[];
// Each arrow is one gate move; the HUD shows the row with '…' while the stick is in the channel.
export const PARK_TO_DRIVE: GateMoves = [
  ['ArrowRight', 'P…'], ['ArrowDown', 'R…'], ['ArrowDown', 'N…'], ['ArrowDown', 'D…'], ['ArrowLeft', 'D'],
];

/** Moves the stick through the gate with S held, checking the gear label after every move. */
export async function shiftThroughGate(page: Page, moves: GateMoves) {
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 1);
  for (const [key, label] of moves) {
    await page.keyboard.press(key);
    await expect(page.locator('[data-telemetry="gear"]')).toHaveText(label);
  }
}

/** Shifts P→D (unless already in D), releases the parking brake and checks D, all with S held. */
export async function keyboardDrive(page: Page, { fromPark = true } = {}) {
  await page.keyboard.down('s');
  if (fromPark) await shiftThroughGate(page, PARK_TO_DRIVE);
  await page.keyboard.press('Space');
  await expect(page.locator('[data-telemetry="gear"]')).toHaveText('D');
  await page.keyboard.up('s');
}

/**
 * Waits until the text of `selector` matches, for `seconds` of simulated drive time. A wall-clock
 * timeout is wrong here: CI's software GL draws a few frames a second, so the simulation (and the
 * speed, contact or distance it produces) runs well below real time.
 */
export async function untilText(page: Page, selector: string, expected: string | RegExp, seconds: number, what: string) {
  await untilSimulated(page, seconds, async () => {
    const text = await page.locator(selector).textContent() ?? '';
    return typeof expected === 'string' ? text.includes(expected) : expected.test(text);
  }, what);
}
