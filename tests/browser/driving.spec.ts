import { expect, test, type Browser, type Page } from '@playwright/test';
import type { AppObservation } from '../../src/app-observation';
import type { VehicleTelemetry } from '../../src/contracts';
import { choose, closeSettings, enterLessonMenu, freeDriveStart, openSettings, startFreeDrive } from '../ui-journey';
import { untilSimulated, waitForAnimationFrames, waitForFrames } from './frames';
import { vi } from '../../src/messages';

interface TestPad {
  id: string; index: number; connected: boolean; mapping: string; timestamp: number;
  axes: number[]; buttons: { value: number; pressed: boolean; touched: boolean }[];
  vibrationActuator: null;
  hapticActuators: never[];
}
interface TestAudioStats {
  contexts: number; resumes: number; suspends: number; closes: number; gainValues: number[];
}
declare global {
  interface Window { testPad: TestPad; testAudioStats: TestAudioStats; gateTelemetry: VehicleTelemetry | null }
}

async function open(page: Page) {
  await page.goto('/');
  await enterLessonMenu(page);
  await startFreeDrive(page);
  await expect(page.locator('#simulation')).toBeFocused();
  await expect(page.locator('#telemetry')).toBeVisible();
}

async function waitForPointerLock(page: Page) {
  // The id, not the element: before the canvas exists both sides of a comparison would be null.
  await expect.poll(() => page.evaluate(() => document.pointerLockElement?.id)).toBe('simulation');
}

async function installAudioMock(page: Page, unavailable = false) {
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

async function checkFreshViewport(browser: Browser, url: string, width: number, height: number) {
  const context = await browser.newContext({ viewport: { width, height } });
  try {
    const page = await context.newPage();
    await installAudioMock(page);
    await page.goto(url);
    await enterLessonMenu(page);
    await startFreeDrive(page);
    await waitForPointerLock(page);
    const canvas = page.locator('#simulation');
    await expect(canvas).toHaveAttribute('data-engine', /three\.js/i);
    await expect.poll(() => canvas.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return [Math.round(bounds.width), Math.round(bounds.height)];
    })).toEqual([width, height]);
    await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) =>
      element.width <= 2560 && element.height <= 1440)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await canvas.screenshot();
  } finally {
    await context.close();
  }
}

type GateMoves = readonly (readonly [key: string, label: string])[];
// Each arrow is one gate move; the HUD shows the row with '…' while the stick is in the channel.
const PARK_TO_DRIVE: GateMoves = [
  ['ArrowRight', 'P…'], ['ArrowDown', 'R…'], ['ArrowDown', 'N…'], ['ArrowDown', 'D…'], ['ArrowLeft', 'D'],
];

/** Moves the stick through the gate with S held, checking the gear label after every move. */
async function shiftThroughGate(page: Page, moves: GateMoves) {
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 1);
  for (const [key, label] of moves) {
    await page.keyboard.press(key);
    await expect(page.locator('[data-telemetry="gear"]')).toHaveText(label);
  }
}

/** Shifts P→D (unless already in D), releases the parking brake and checks D, all with S held. */
async function keyboardDrive(page: Page, { fromPark = true } = {}) {
  await page.keyboard.down('s');
  if (fromPark) await shiftThroughGate(page, PARK_TO_DRIVE);
  await page.keyboard.press('Space');
  await expect(page.locator('[data-telemetry="gear"]')).toHaveText('D');
  await page.keyboard.up('s');
}

/**
 * Idle creep in D out of the basement's starting bay. The rear sensors read the wall behind the bay
 * from the start, so wait until they have lost it: between there and the pillar nothing is in range.
 */
async function creepOutOfBay(page: Page) {
  await untilSimulated(page, 30, async () => await page.locator('#proximity').textContent() === '2.5m+',
    'the wall behind the starting bay out of sensor range');
}

/**
 * Creeps on until the front sensors read the pillar across the aisle, which stands between two rays until
 * 0.7 m, and stops there with S held. The page itself presses S in the frame that shows the reading: at the
 * few frames a second of CI's software GL, one look from here takes about half a simulated second, and the
 * car reaches the pillar in less than two of them.
 */
async function creepToPillar(page: Page) {
  const outcome = await page.evaluate((limitS) => new Promise<string>((resolve) => {
    const stats = () => (window as unknown as {
      __parkCoreRenderStats?: () => { simulationS: number };
    }).__parkCoreRenderStats?.().simulationS;
    const startS = stats() ?? 0;
    const seen: string[] = [];
    const look = () => {
      const reading = document.querySelector('#proximity')?.textContent ?? '';
      const nowS = stats();
      if (seen.at(-1) !== reading) seen.push(reading);
      if (/\d\.\dm$/.test(reading)) {
        document.querySelector('#simulation')!.dispatchEvent(
          new KeyboardEvent('keydown', { code: 'KeyS', key: 's', bubbles: true, cancelable: true }));
        resolve('braked');
      } else if (nowS === undefined || nowS - startS > limitS) {
        resolve(`${nowS === undefined ? 'the drive ended' : 'no reading in time'} after ${seen.join(', ')}`);
      } else requestAnimationFrame(look);
    };
    look();
  }), 30);
  expect(outcome).toBe('braked');
  await page.keyboard.down('s');
  await untilText(page, '[data-telemetry="speed"]', /^0 km\/h$/, 10, 'the car stopped at the pillar');
  const proximity = page.locator('#proximity');
  await expect(proximity).toContainText(/\d\.\dm/);
  await expect(proximity.locator('g[data-end="front"] path:not([data-band="clear"])')).toHaveCount(1);
}

/** Forgets the beeps so far (installAudioMock), to tell the ones that follow from the bay's own. */
async function forgetBeeps(page: Page) {
  await page.evaluate(() => { window.testAudioStats.gainValues.length = 0; });
}

/**
 * Waits until the text of `selector` matches, for `seconds` of simulated drive time. A wall-clock
 * timeout is wrong here: CI's software GL draws a few frames a second, so the simulation (and the
 * speed, contact or distance it produces) runs well below real time.
 */
async function untilText(page: Page, selector: string, expected: string | RegExp, seconds: number, what: string) {
  await untilSimulated(page, seconds, async () => {
    const text = await page.locator(selector).textContent() ?? '';
    return typeof expected === 'string' ? text.includes(expected) : expected.test(text);
  }, what);
}

async function setButton(page: Page, index: number, value: number) {
  await page.evaluate(({ index, value }) => {
    window.testPad.buttons[index] = { value, pressed: value > 0.5, touched: value > 0 };
  }, { index, value });
}

// A hang guard, not a speed check: on CI's software GL, drives in the basement took 44 to 63 s,
// depending on the runner. The waits inside the tests are bound by simulated time.
test.describe.configure({ timeout: 120_000 });

test('real keyboard drivetrain, brake, invalid shift, pause, stale key and reset', { tag: '@smoke' }, async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await open(page);
  const canvas = page.locator('#simulation');
  const before = await canvas.screenshot();
  await keyboardDrive(page);
  await expect(page.locator('#telemetry')).toContainText('D');
  await untilText(page, '#telemetry', '3 km/h', 10, 'the car reaching 3 km/h');
  expect((await canvas.screenshot()).equals(before)).toBe(false);
  // Rolling with no brake: the stick may not leave D.
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#status-message')).toContainText('Chỉ gạt cần số');
  await expect(page.locator('[data-telemetry="gear"]')).toHaveText('D');
  await page.keyboard.down('s');
  await expect(page.locator('#telemetry')).toContainText('0 km/h');
  await page.keyboard.up('s');
  await page.keyboard.down('w');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const resume = page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true });
  await expect(resume).toBeVisible();
  await resume.click();
  await expect(resume).toBeVisible();
  await expect(page.locator('#status-message')).toContainText('nhả hết phím');
  await page.keyboard.up('w');
  await resume.click();
  await expect(resume).toHaveCount(0);
  await waitForPointerLock(page);
  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.pointerLockElement)).toBe(null);
  await page.getByRole('button', { name: 'Đặt lại xe', exact: true }).click();
  await expect(page.locator('[data-telemetry="speed"]')).toHaveText('0 km/h');
  await expect(page.locator('[data-telemetry="gear"]')).toHaveText('P');
  await expect(page.locator('[data-telemetry="parking-brake"]')).toHaveAttribute('aria-label', 'Phanh tay: Bật');
  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại menu', exact: true }).click();
  await expect(canvas).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('arrow keys shift P→D and D→P→R through the gate', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.gateTelemetry = null;
    window.addEventListener('park-core:observation', (raw) => {
      const event = (raw as CustomEvent<AppObservation>).detail;
      if (event.kind === 'session' || event.kind === 'closed') window.gateTelemetry = null;
      else if (event.kind === 'telemetry') window.gateTelemetry = event.telemetry;
    });
  });
  await open(page);
  await waitForPointerLock(page);
  const stick = () => page.evaluate(() => {
    const t = window.gateTelemetry;
    return t && { gear: t.gear, row: t.shifter?.row, seated: t.shifter?.seated };
  });
  const channel = (row: number) => ({ gear: 'N', row, seated: false });
  await page.keyboard.down('s');
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 1);
  await expect.poll(stick).toEqual({ gear: 'P', row: 0, seated: true });
  const presses: readonly (readonly [string, { gear: string; row: number; seated: boolean }])[] = [
    // P→D
    ['ArrowRight', channel(0)], ['ArrowDown', channel(1)], ['ArrowDown', channel(2)], ['ArrowDown', channel(3)],
    ['ArrowLeft', { gear: 'D', row: 3, seated: true }],
    // D→P
    ['ArrowRight', channel(3)], ['ArrowUp', channel(2)], ['ArrowUp', channel(1)], ['ArrowUp', channel(0)],
    ['ArrowLeft', { gear: 'P', row: 0, seated: true }],
    // P→R
    ['ArrowRight', channel(0)], ['ArrowDown', channel(1)], ['ArrowLeft', { gear: 'R', row: 1, seated: true }],
  ];
  for (const [key, expected] of presses) {
    await page.keyboard.press(key);
    await expect.poll(stick, { message: `after ${key}` }).toEqual(expected);
  }
  await expect(page.locator('[data-telemetry="gear"]')).toHaveText('R');
  await page.keyboard.up('s');
  expect(errors).toEqual([]);
});

test('real contact stops the prototype until Reset or Menu', async ({ page }) => {
  await open(page);
  await keyboardDrive(page);
  await page.keyboard.down('w');
  await untilText(page, '#status-message', 'Xe đã chạm', 20, 'the car touching the pillar');
  await page.keyboard.up('w');
  await expect(page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Đặt lại xe', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Đặt lại xe', exact: true }).click();
  await expect(page.locator('[data-telemetry="speed"]')).toHaveText('0 km/h');
  await expect(page.locator('[data-telemetry="gear"]')).toHaveText('P');
});

test('explicit calibration, physical brake and gamepad gear, disconnect and same-ID reconnect', { tag: '@smoke' }, async ({ page }) => {
  await page.addInitScript(() => {
    window.testPad = {
      id: 'Injected calibration wheel', index: 0, connected: true, mapping: 'standard', timestamp: 0,
      axes: [0], buttons: Array.from({ length: 16 }, () => ({ value: 0, pressed: false, touched: false })),
      vibrationActuator: null, hapticActuators: [],
    };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [window.testPad] });
  });
  await page.goto('/');
  await enterLessonMenu(page);
  await choose(page, 'input-source', 'gamepad');
  await choose(page, 'input-device', '0');
  await expect(freeDriveStart(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Hiệu chuẩn thiết bị', exact: true }).click();
  const capture = page.locator('[data-calibration-capture]');
  for (const value of [-1, 0, 1]) {
    await page.evaluate((value) => { window.testPad.axes[0] = value; }, value);
    await capture.click();
  }
  for (const index of [7, 6]) {
    await setButton(page, index, 0);
    await capture.click();
    await setButton(page, index, 1);
    await capture.click();
  }
  // Manual setup runs as the gamepad kind: no R/D steps, so the optional steps and the look stick follow.
  for (const index of [6, 7]) await setButton(page, index, 0);
  await page.evaluate(() => { window.testPad.axes[0] = 0; });
  const skip = page.locator('[data-look-skip]');
  for (let step = 0; step < 20; step++) await skip.click();
  await expect(page.locator('[data-calibration-step]')).toHaveText(vi.lookSetupComplete);
  await page.getByRole('button', { name: 'Lưu hiệu chuẩn', exact: true }).click();
  await startFreeDrive(page);
  await expect(page.locator('#telemetry')).toBeVisible();
  await setButton(page, 6, 1);
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 1);
  const gear = page.locator('[data-telemetry="gear"]');
  await expect(gear).toHaveText('P');
  // P to D through the gate with the D-pad while braking: right, down ×3, left.
  for (const index of [15, 13, 13, 13, 14]) {
    await setButton(page, index, 1);
    await waitForAnimationFrames(page, 3);
    await setButton(page, index, 0);
    await waitForAnimationFrames(page, 3);
  }
  await expect(gear).toHaveText('D');
  await setButton(page, 6, 0);
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 0);
  await page.evaluate(() => { window.testPad.connected = false; });
  const resume = page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true });
  await expect(resume).toBeDisabled();
  await expect(page.locator('#status-message')).toContainText('ngắt kết nối');
  await page.evaluate(() => {
    window.testPad.connected = true;
    const event = new Event('gamepadconnected');
    Object.defineProperty(event, 'gamepad', { value: window.testPad });
    window.dispatchEvent(event);
  });
  await expect(resume).toBeDisabled();
  await choose(page, 'input-source', 'keyboard');
  await expect(resume).toBeEnabled();
  await resume.click();
  await waitForPointerLock(page);
  await expect(page.locator('#telemetry')).toHaveAccessibleName(/Bàn phím/);
});

test('Xbox pad signals, pauses and adjusts a mirror without the keyboard', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.testPad = {
      id: 'Xbox Wireless Controller (Series X) (STANDARD GAMEPAD)', index: 0, connected: true,
      mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false })),
      vibrationActuator: null, hapticActuators: [],
    };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [window.testPad] });
  });
  await page.goto('/');
  await enterLessonMenu(page);
  await choose(page, 'input-source', 'gamepad');
  await choose(page, 'input-device', '0');
  await page.locator('[data-controller-profile="xbox-series-x"]').click();
  // Each required movement check needs the control seen at rest first, registers the hold (the
  // instruction turns to "release"), then advances once the control is back at rest.
  const instruction = page.locator('[data-calibration-step]');
  const hold = async (apply: () => Promise<unknown>, rest: () => Promise<unknown>) => {
    const step = await instruction.getAttribute('data-calibration-step');
    await waitForAnimationFrames(page, 3);
    await apply();
    await expect(instruction).toHaveAttribute('data-tone', 'waiting');
    await rest();
    await expect(instruction).not.toHaveAttribute('data-calibration-step', step ?? '');
  };
  const axis = (value: number) => page.evaluate((v) => { window.testPad.axes[0] = v; }, value);
  for (const value of [-1, 1]) await hold(() => axis(value), () => axis(0));
  for (const index of [7, 6]) await hold(() => setButton(page, index, 1), () => setButton(page, index, 0));
  const skip = page.locator('[data-look-skip]');
  for (let step = 0; step < 19; step++) await skip.click();
  await expect(page.locator('[data-calibration-step]')).toHaveText(vi.lookSetupComplete);
  await page.getByRole('button', { name: 'Lưu hiệu chuẩn', exact: true }).click();
  // Skipping keeps the Xbox profile's defaults: L3 (10) stays the headlights button, wipers stay unbound.
  const savedEntries = await page.evaluate(() =>
    (JSON.parse(localStorage.getItem('park-core.calibration.v1') ?? 'null')?.entries ?? []) as Record<string, unknown>[]);
  expect(savedEntries).toHaveLength(1);
  expect(savedEntries[0]).toMatchObject({ headlightsButton: 10 });
  expect(savedEntries[0]).not.toHaveProperty('wipersButton');
  await startFreeDrive(page);
  await expect(page.locator('#telemetry')).toBeVisible();
  const gear = page.locator('[data-telemetry="gear"]');
  await expect(gear).toHaveText('P');

  // LB (4) signals left.
  await setButton(page, 4, 1);
  await waitForAnimationFrames(page, 3);
  await setButton(page, 4, 0);
  await expect(page.locator('[data-lamp="left"]')).toHaveAttribute('data-on', 'true');

  // The car starts held (gear P, parking brake on). Menu (9) selects the left mirror.
  const press = async (index: number) => {
    await setButton(page, index, 1);
    await waitForAnimationFrames(page, 3);
    await setButton(page, index, 0);
    await waitForAnimationFrames(page, 3);
  };
  await press(9);
  await expect(page.locator('#status-message')).toHaveText(vi.mirrorAdjustLeft.replace('{mirror}', 'Menu'));
  // With LT held, D-pad right would move the stick out of P; in mirror mode it yaws the mirror.
  const savedLeft = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('park-core.settings.v1') ?? '{}').mirrorAdjustments?.sedan?.left);
  await setButton(page, 6, 1);
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 1);
  await setButton(page, 15, 1);
  await waitForAnimationFrames(page, 30);
  await setButton(page, 15, 0);
  await setButton(page, 6, 0);
  await expect(gear).toHaveText('P');
  for (let i = 0; i < 3; i++) await press(9);
  await expect(page.locator('#status-message')).toHaveText(vi.mirrorAdjustDone);
  await expect.poll(async () => Math.abs((await savedLeft())?.yawDeg ?? 0)).toBeGreaterThan(1);
  await expect(gear).toHaveText('P');

  // Menu + Y switches the reversing camera, and chooses no mirror when Menu is let go (#164).
  const reversing = page.locator('[data-quick-setting="reversing-camera"]');
  await expect(reversing.locator('kbd')).toHaveText('Menu Y');
  for (const active of ['true', 'false']) {
    await setButton(page, 9, 1);
    await waitForAnimationFrames(page, 3);
    await press(3);
    await setButton(page, 9, 0);
    await waitForAnimationFrames(page, 3);
    await expect(reversing).toHaveAttribute('data-active', active);
    await expect(page.locator('#status-message')).not.toContainText(vi.mirrorAdjustLeft.split('—')[0]!.trim());
  }

  // View (8) pauses, and a fresh press in the pause menu goes back to the drive (#116).
  const resume = page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true });
  await press(8);
  await expect(resume).toBeVisible();
  await expect(page.locator('#profile-match-status')).toHaveCount(0);
  await press(8);
  await waitForPointerLock(page);
  await expect(resume).toHaveCount(0);
  await expect(page.locator('#telemetry')).toBeVisible();
  expect(errors).toEqual([]);
});

test('unlocks audio on start, pauses silently, and requires explicit pointer-lock resume', async ({ page }) => {
  test.setTimeout(6 * 60_000); // hang guard: the creep below is simulated-time bound
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installAudioMock(page);
  await page.goto('/');
  await enterLessonMenu(page);
  expect(await page.evaluate(() => window.testAudioStats.contexts)).toBe(0);
  await startFreeDrive(page);
  await waitForPointerLock(page);
  await expect.poll(() => page.evaluate(() => window.testAudioStats.resumes)).toBe(1);
  await keyboardDrive(page);
  await creepOutOfBay(page);
  await forgetBeeps(page);
  await creepToPillar(page);
  await expect(page.locator('#telemetry')).toContainText('0 km/h');
  await page.keyboard.press('Space');
  await expect(page.locator('[data-telemetry="parking-brake"]')).toHaveAttribute('aria-label', 'Phanh tay: Bật');
  await page.keyboard.up('s');
  await expect(page.locator('#status-message')).not.toContainText('Xe đã chạm');
  await expect.poll(() => page.evaluate(() =>
    window.testAudioStats.gainValues.some((value) => value > 0))).toBe(true);

  await page.keyboard.press('Escape');
  const resume = page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true });
  await expect(resume).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.testAudioStats.suspends)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() =>
    window.testAudioStats.gainValues.at(-1))).toBe(0);
  await resume.click();
  await waitForPointerLock(page);
  await expect.poll(() => page.evaluate(() => window.testAudioStats.resumes)).toBeGreaterThan(1);
  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await page.getByRole('button', { name: 'Quay lại menu', exact: true }).click();
  await expect(page.locator('#simulation')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('keeps the sensors silhouette and distance visible while warnings are muted', async ({ page }) => {
  test.setTimeout(6 * 60_000); // hang guard: the creep below is simulated-time bound
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installAudioMock(page);
  await open(page);
  await waitForPointerLock(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true })).toBeVisible();
  await openSettings(page, 'audio');
  await page.getByLabel('Tắt toàn bộ âm thanh', { exact: true }).check();
  await expect(page.locator('#mute-audio')).toBeChecked();
  // The wall behind the starting bay beeps until the sound is muted.
  await forgetBeeps(page);
  await closeSettings(page);
  await page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true }).click();
  await waitForPointerLock(page);
  await keyboardDrive(page);
  await creepOutOfBay(page);
  await creepToPillar(page);
  await expect(page.locator('[data-telemetry="speed"]')).toHaveText('0 km/h');
  await expect(page.locator('[data-telemetry="brake"]')).toHaveJSProperty('value', 1);
  await page.keyboard.press('Space');
  await expect(page.locator('[data-telemetry="parking-brake"]')).toHaveAttribute('aria-label', 'Phanh tay: Bật');
  await page.keyboard.up('s');
  await expect(page.locator('#hud')).toHaveAttribute('data-session', 'running');
  await expect(page.locator('#status-message')).not.toContainText('Xe đã chạm');
  const proximity = page.locator('#proximity');
  await expect(proximity).toContainText(/\d\.\dm|2\.5m\+/);
  await expect(page.locator('.sensor-guidance')).toHaveCount(0);
  await page.setViewportSize({ width: 1024, height: 900 });
  for (const locator of [proximity]) {
    await expect(locator).toBeVisible();
    const box = await locator.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(1024);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(900);
  }
  expect(await page.evaluate(() =>
    window.testAudioStats.gainValues.some((value) => value > 0))).toBe(false);
  expect(errors).toEqual([]);
});

test('keeps visual proximity warnings when AudioContext is unavailable', async ({ page }) => {
  test.setTimeout(6 * 60_000); // hang guard: the creep below is simulated-time bound
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installAudioMock(page, true);
  await page.goto('/');
  await enterLessonMenu(page);
  expect(await page.evaluate(() => window.testAudioStats.contexts)).toBe(0);
  await startFreeDrive(page);
  await waitForPointerLock(page);
  await expect(page.locator('#status-message')).toContainText('Âm thanh cảnh báo không khả dụng');
  await keyboardDrive(page);
  await creepOutOfBay(page);
  await creepToPillar(page);
  await expect(page.locator('#proximity')).toBeVisible();
  expect(errors).toEqual([]);
});

test('shows all graphics settings and persists manual choices across reload', async ({ page }) => {
  const benchmarkModuleRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/src/benchmark/page.ts')) benchmarkModuleRequests.push(request.url());
  });
  await page.goto('/');
  await enterLessonMenu(page);
  expect(benchmarkModuleRequests).toHaveLength(0);
  await openSettings(page, 'view');

  const graphics = page.locator('#graphics-controls');
  await expect(graphics).toBeVisible();
  for (const id of [
    'graphics-preset',
    'resolution-scale',
    'frame-rate-cap',
    'anti-aliasing',
    'mirror-quality',
    'overhead-quality',
  ]) {
    await expect(graphics.locator(`#${id}`)).toBeVisible();
    await expect(graphics.locator(`#${id}`)).toBeEnabled();
  }
  await expect(graphics.locator('details')).toHaveCount(0);
  await expect(page.locator('#graphics-preset')).toHaveValue('high');
  await expect(page.locator('#resolution-scale')).toHaveValue('1');
  await expect(page.locator('#frame-rate-cap')).toHaveValue('display');
  await expect(page.locator('#anti-aliasing')).toBeChecked();
  await expect(page.locator('#mirror-quality')).toHaveValue('high');
  await expect(page.locator('#overhead-quality')).toHaveValue('high');

  const benchmarkRoot = page.locator('#graphics-benchmark-root');
  await expect(benchmarkRoot).toBeHidden();
  await page.locator('#graphics-benchmark-toggle').click();
  await expect(benchmarkRoot).toBeVisible();
  await expect(benchmarkRoot.locator('#benchmark-start')).toBeVisible();
  await expect.poll(() => benchmarkModuleRequests.length).toBeGreaterThan(0);
  await expect(benchmarkRoot.locator('#benchmark-status')).toBeHidden();
  await page.locator('#graphics-benchmark-toggle').click();
  await expect(benchmarkRoot).toBeHidden();

  await page.locator('#resolution-scale').selectOption('0.75');
  await expect(page.locator('#graphics-preset')).toHaveValue('custom');
  await closeSettings(page);
  await page.reload();
  await enterLessonMenu(page);
  await openSettings(page, 'view');
  await expect(page.locator('#resolution-scale')).toHaveValue('0.75');
  await expect(page.locator('#graphics-preset')).toHaveValue('custom');
});

test('measures selected graphics on a non-reference setup and keeps tuning manual', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await enterLessonMenu(page);
  await openSettings(page, 'view');
  await page.locator('#resolution-scale').selectOption('0.5');
  await page.locator('#graphics-benchmark-toggle').click();

  const benchmarkRoot = page.locator('#graphics-benchmark-root');
  await benchmarkRoot.locator('#benchmark-start').click();
  await expect(page.locator('#resolution-scale')).toBeDisabled();
  // Between two cases the stage has no canvas yet, and covers the whole page all the same.
  expect(await benchmarkRoot.locator('#benchmark-stage').boundingBox()).toEqual({ x: 0, y: 0, width: 1280, height: 720 });
  const canvas = benchmarkRoot.locator('#benchmark-canvas');
  await expect(canvas).toBeVisible({ timeout: 60000 });
  await expect.poll(async () => canvas.evaluate((node: HTMLCanvasElement) => node.width))
    .toBe(640);
  await expect.poll(async () => canvas.evaluate((node: HTMLCanvasElement) => node.height))
    .toBe(360);

  const result = benchmarkRoot.locator('[data-case-id="basement-noon-clear"][data-status="complete"]');
  // It goes on by itself, until Escape, which leaves the settings open (#227).
  await expect(benchmarkRoot.locator('#benchmark-status')).toContainText('Tình huống 2/6', { timeout: 90000 });
  await page.keyboard.press('Escape');
  await expect(result).toBeVisible();
  await expect(benchmarkRoot.locator('#benchmark-start')).toHaveText('Đo tiếp từ tình huống 2/6');
  await expect(result).toContainText('p95');
  await expect(result).toContainText('không so sánh với mục tiêu tham khảo');
  await expect(result).not.toContainText('đạt mục tiêu tham khảo');
  await expect(canvas).toHaveCount(0);

  await benchmarkRoot.locator('#benchmark-edit-settings').click();
  await expect(result).toHaveCount(0);
  await expect(page.locator('#resolution-scale')).toBeEnabled();
  await page.locator('#resolution-scale').selectOption('0.75');
  await expect(page.locator('#graphics-preset')).toHaveValue('custom');
  await expect(page.locator('#screen-layer > main')).toHaveAttribute('data-screen', 'settings');
});

test('keeps graphics settings read-only from a paused free-drive preview', async ({ page }) => {
  await open(page);
  await waitForPointerLock(page);
  await page.keyboard.press('Escape');
  const resume = page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true });
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');

  for (const id of [
    'graphics-preset',
    'resolution-scale',
    'frame-rate-cap',
    'anti-aliasing',
    'mirror-quality',
    'overhead-quality',
  ]) {
    await expect(page.locator(`#${id}`)).toBeDisabled();
  }
  expect(await page.evaluate(() => document.pointerLockElement === null)).toBe(true);
  await closeSettings(page);
  await expect(resume).toBeVisible();
});

test('quick-setting key O toggles Cam 360° and persists it; the pause panel has no chips', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await open(page);
  await waitForPointerLock(page);
  const hud = page.locator('#hud');
  const savedOverhead = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('park-core.settings.v1') ?? '{}').overhead as boolean | undefined);
  await expect(hud).toHaveAttribute('data-overhead', 'false');

  await page.keyboard.press('o');
  await expect(hud).toHaveAttribute('data-overhead', 'true');
  await expect.poll(savedOverhead).toBe(true);
  await page.keyboard.press('o');
  await expect(hud).toHaveAttribute('data-overhead', 'false');
  await expect.poll(savedOverhead).toBe(false);

  await page.keyboard.press('Escape');
  await expect(page.locator('.pause-dock')).toBeVisible();
  await expect(page.locator('.pause-dock [data-quick-setting]')).toHaveCount(0);
  await expect(page.locator('.pause-dock [data-car-lamp]')).toHaveCount(0);
  const toggle = page.getByRole('button', { name: 'Ẩn hướng dẫn điều khiển', exact: true });
  await expect(page.locator('.pause-dock .controls-guide-list')).toBeVisible();
  await toggle.click();
  await expect(page.locator('.pause-dock .controls-guide-list')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Hiện hướng dẫn điều khiển', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('view settings changed while paused show behind the open Settings popup (#47)', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await open(page);
  await waitForPointerLock(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true })).toBeVisible();
  await openSettings(page, 'view');
  const canvas = page.locator('#simulation');
  // The popup itself changes with the select; mask it so only the scene around it is compared.
  const scene = () => canvas.screenshot({ mask: [page.getByRole('dialog')], animations: 'disabled' });
  const before = await scene();
  await page.locator('#camera-mode').selectOption('chase');
  await expect.poll(async () => (await scene()).equals(before)).toBe(false);
  expect(errors).toEqual([]);
});

test('renders camera modes, bounded look, resized overhead, trajectory and mirror updates', async ({ browser, page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installAudioMock(page);
  await open(page);
  await waitForPointerLock(page);
  const canvas = page.locator('#simulation');
  await expect(canvas).toHaveAttribute('data-engine', /three\.js/i);
  const driverView = await canvas.screenshot();
  await page.keyboard.down('s');
  await shiftThroughGate(page, PARK_TO_DRIVE);
  await expect(page.locator('#telemetry')).toContainText('D');
  await page.keyboard.up('s');
  const resume = page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true });

  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  await page.locator('#camera-mode').selectOption('chase');
  await closeSettings(page);
  await resume.click();
  await waitForPointerLock(page);
  const chaseView = await canvas.screenshot();
  expect(chaseView.equals(driverView)).toBe(false);

  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  await page.locator('#camera-mode').selectOption('driver');
  await page.locator('#overhead-view').check();
  await page.locator('#driver-fov').focus();
  await page.keyboard.press('End');
  await expect(page.locator('#driver-fov')).toHaveValue('80');
  await closeSettings(page);
  await resume.click();
  await waitForPointerLock(page);
  const overheadView = await canvas.screenshot();
  expect(overheadView.equals(driverView)).toBe(false);

  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  await page.locator('#trajectory-view').check();
  await closeSettings(page);
  await resume.click();
  await waitForPointerLock(page);
  const trajectoryView = await canvas.screenshot();
  expect(trajectoryView.equals(overheadView)).toBe(false);

  await page.mouse.move(0, 360);
  await page.mouse.move(1279, 360);
  const lookedView = await canvas.screenshot();
  expect(lookedView.equals(trajectoryView)).toBe(false);

  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  await page.locator('#recenter-view').click();
  await closeSettings(page);
  await resume.click();
  await waitForPointerLock(page);
  const centeredView = await canvas.screenshot();
  expect(centeredView.equals(lookedView)).toBe(false);

  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  await page.locator('#overhead-view').uncheck();
  await page.locator('#trajectory-view').uncheck();
  await closeSettings(page);
  if (browser.browserType().name() === 'chromium') {
    await page.setViewportSize({ width: 1024, height: 600 });
    await expect.poll(() => canvas.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return [Math.round(bounds.width), Math.round(bounds.height)];
    })).toEqual([1024, 600]);
  } else {
    await checkFreshViewport(browser, page.url(), 1024, 600);
  }
  const beforeDrive = await canvas.screenshot();
  await resume.click();
  await waitForPointerLock(page);
  // Already in D from the start of this test; only the parking brake is released here.
  await keyboardDrive(page, { fromPark: false });
  await page.keyboard.down('w');
  await untilText(page, '#telemetry', /[1-9]\d* km\/h/, 10, 'the car moving');
  await page.keyboard.up('w');
  expect((await canvas.screenshot()).equals(beforeDrive)).toBe(false);
  expect(errors).toEqual([]);
});

test('adjusts, saves and resets a side mirror from the cockpit', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installAudioMock(page);
  await open(page);
  await waitForPointerLock(page);
  const canvas = page.locator('#simulation');
  const status = page.locator('#status-message');
  const savedLeft = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('park-core.settings.v1') ?? '{}').mirrorAdjustments?.sedan?.left);
  await waitForFrames(page, 5);
  const original = await canvas.screenshot();

  await page.keyboard.press('m');
  await expect(status).toContainText('gương trái');
  await page.keyboard.down('ArrowLeft');
  // No observable signal: the mirror moves 8°/s of wall-clock time while the key is held (not per
  // frame or per simulated second), and the assertion below needs more than 4°.
  await page.waitForTimeout(1000);
  await page.keyboard.up('ArrowLeft');
  for (let i = 0; i < 3; i++) await page.keyboard.press('m');
  await expect(status).toContainText('Đã lưu vị trí gương');
  await expect.poll(async () => (await savedLeft())?.yawDeg ?? 0).toBeLessThan(-4);
  expect((await savedLeft()).pitchDeg).toBe(0);
  await waitForFrames(page, 5);
  // Only the left mirror's pixels change; the driver view itself has not moved.
  expect((await canvas.screenshot()).equals(original)).toBe(false);
  await expect(page.locator('#telemetry')).toContainText('0 km/h');

  await openSettings(page, 'view');
  await page.locator('#reset-mirrors').click();
  await closeSettings(page);
  // Resuming re-acquires pointer lock, which can turn the view, so the reset is checked
  // through the saved state; unit tests cover the reset reaching the renderer.
  await expect.poll(async () => (await savedLeft())?.yawDeg).toBe(0);
  const resume = page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true });
  await resume.click();
  await waitForPointerLock(page);

  await page.keyboard.down('s');
  await shiftThroughGate(page, PARK_TO_DRIVE);
  await page.keyboard.press('Space');
  await page.keyboard.up('s');
  await page.keyboard.press('m');
  await expect(status).toContainText('Chỉ chỉnh gương khi xe đã dừng và ở số P hoặc đã kéo phanh tay');
  expect(errors).toEqual([]);
});

test('repeatedly opens and closes the preview without uncaught errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installAudioMock(page);
  await page.goto('/');
  await enterLessonMenu(page);
  for (let cycle = 0; cycle < 3; cycle++) {
    await startFreeDrive(page);
    await waitForPointerLock(page);
    await expect(page.locator('#telemetry')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Quay lại menu', exact: true }).click();
    await expect(page.locator('#simulation')).toHaveCount(0);
  }
  await expect.poll(() => page.evaluate(() => window.testAudioStats.closes)).toBe(3);
  expect(errors).toEqual([]);
});

interface Crop { x: number; y: number; width: number; height: number }

/** Mean absolute per-channel difference (0-255) between two PNG captures, optionally cropped. */
async function meanPixelDiff(page: Page, a: Buffer, b: Buffer, crop?: Crop): Promise<number> {
  return page.evaluate(async ({ a, b, crop }) => {
    async function pixels(base64: string) {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const area = crop ?? { x: 0, y: 0, width: image.width, height: image.height };
      return context.getImageData(area.x, area.y, area.width, area.height).data;
    }
    const [first, second] = [await pixels(a), await pixels(b)];
    let total = 0;
    for (let i = 0; i < first.length; i += 4) {
      total += Math.abs(first[i]! - second[i]!) + Math.abs(first[i + 1]! - second[i + 1]!) +
        Math.abs(first[i + 2]! - second[i + 2]!);
    }
    return total / (first.length / 4 * 3);
  }, { a: a.toString('base64'), b: b.toString('base64'), crop });
}

/** Feeds the app's own pointer-locked mousemove handler. Headless Chromium echoes each synthetic move back. */
async function lookByMouse(page: Page, movementX: number, movementY = 0) {
  await page.evaluate(([movementX, movementY]) => {
    document.dispatchEvent(new MouseEvent('mousemove', { movementX, movementY }));
  }, [movementX, movementY]);
}

/**
 * Re-acquiring pointer lock after a pause can turn the view, so pin the look at its yaw and pitch
 * limits first and then travel back the exact distance (0.002 rad per pixel; 110 degrees = 960 px,
 * 45 degrees = 392.7 px) to land on the neutral pose.
 */
async function centerLook(page: Page) {
  await lookByMouse(page, -5000, 5000);
  await waitForFrames(page, 5);
  await lookByMouse(page, 960, -392.7);
  await waitForFrames(page, 5);
}

test('moves the driver seat in P, locks it while rolling in D, and restores it on reset', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installAudioMock(page);
  await open(page);
  await waitForPointerLock(page);
  const canvas = page.locator('#simulation');
  const resume = page.getByRole('button', { name: 'Tiếp tục lái thử', exact: true });
  const savedSeat = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('park-core.settings.v1') ?? '{}').seatPositions?.sedan);
  await centerLook(page);
  const original = await canvas.screenshot();

  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  await expect(page.locator('#seat-height')).toBeEnabled();
  await expect(page.locator('#seat-fore-aft')).toBeEnabled();
  await expect(page.locator('#seat-adjust-hint')).toBeHidden();
  await page.locator('#seat-height').fill('4');
  await expect.poll(savedSeat).toEqual({ foreAftCm: 0, heightCm: 4 });
  await closeSettings(page);
  await resume.click();
  await waitForPointerLock(page);
  await centerLook(page);
  const raised = await canvas.screenshot();
  expect(await meanPixelDiff(page, original, raised)).toBeGreaterThan(1);

  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  await page.locator('#reset-seat').click();
  await expect.poll(savedSeat).toEqual({ foreAftCm: 0, heightCm: 0 });
  await closeSettings(page);
  await resume.click();
  await waitForPointerLock(page);
  await centerLook(page);
  const back = await canvas.screenshot();
  expect(await meanPixelDiff(page, original, back)).toBeLessThan(0.5);

  // Rolling in D: the seat is not adjustable, like the mirrors.
  await keyboardDrive(page);
  await untilText(page, '#telemetry', '3 km/h', 10, 'the car reaching 3 km/h');
  await page.keyboard.press('Escape');
  await expect(resume).toBeVisible();
  await openSettings(page, 'view');
  await expect(page.locator('#seat-height')).toBeDisabled();
  await expect(page.locator('#seat-fore-aft')).toBeDisabled();
  await expect(page.locator('#reset-seat')).toBeDisabled();
  await expect(page.locator('#seat-adjust-hint')).toBeVisible();
  expect(await savedSeat()).toEqual({ foreAftCm: 0, heightCm: 0 });
  expect(errors).toEqual([]);
});

test('shoulder check by mouse moves the head and releases it on return', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await installAudioMock(page);
  await open(page);
  await waitForPointerLock(page);
  const canvas = page.locator('#simulation');
  await centerLook(page);
  const neutral = await canvas.screenshot();
  const leftMirror = { x: 40, y: 390, width: 260, height: 140 };

  // 0.002 rad per pixel: 960 px is the 110 degree left limit; the extra travel clamps there.
  await lookByMouse(page, -1100);
  await waitForFrames(page, 10);
  const shoulder = await canvas.screenshot();
  expect(await meanPixelDiff(page, neutral, shoulder)).toBeGreaterThan(5);
  // The mirror has left the frame at the limit, so its crop shows the cabin side instead.
  expect(await meanPixelDiff(page, neutral, shoulder, leftMirror)).toBeGreaterThan(5);

  // Coming back 960 px releases both the rotation and the head lean.
  await lookByMouse(page, 960);
  await waitForFrames(page, 10);
  expect(await meanPixelDiff(page, neutral, await canvas.screenshot())).toBeLessThan(0.5);
  expect(errors).toEqual([]);
});
