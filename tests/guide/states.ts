import { expect, test, type Page } from '@playwright/test';
import type { AttemptSummary, EnvironmentId, StageId, Vec3Data } from '../../src/contracts';
import { STAGE_IDS } from '../../src/lessons/stage-ids';
import { vi } from '../../src/messages';
import type { SettingsSaveV1, SettingsTab } from '../../src/runtime-types';
import { versionLine } from '../../src/ui/info-content';
import type { TimeOfDay, Weather } from '../../src/world/weather/conditions';
import { openCapture } from '../browser/capture-page';
import type {} from '../browser/fixtures/reversing-camera';
import { calibrateThroughUi, driveLesson, installObservationAndPad } from '../browser/lesson-driver';
import { choose, openSettings, showInHeader, startFreeDrive } from '../ui-journey';
import { CORRECTED } from './attempt-from-above';

/* Brings a fresh page to each state the user guide pictures (#3). */

export type State = (page: Page, args: Record<string, unknown>) => Promise<void>;

interface Saved {
  completed?: readonly StageId[];
  progress?: Record<string, unknown>;
  settings?: Partial<SettingsSaveV1>;
}

/** Opens the lesson menu with the app's own saved records: tutorial dismissed, lessons completed. */
async function openMenu(page: Page, { completed = [], progress = {}, settings }: Saved = {}): Promise<void> {
  const records: Record<string, unknown> = {
    'park-core.onboarding.v1': { version: 1, dismissed: true },
    // A slow capture computer must not put the offer of lower graphics into the pictures.
    'park-core.graphics-offer.v1': { version: 1, answered: 'performance' },
    'park-core.progress.v1': { version: 2, completedStages: completed, lastVehicle: 'sedan', ...progress },
  };
  if (settings) {
    records['park-core.settings.v1'] = {
      version: 1, volume: 0.5, muted: false, driverFovDeg: 60, cameraMode: 'driver',
      overhead: false, trajectory: false, inputSource: 'keyboard', ...settings,
    };
  }
  await page.addInitScript((saved) => {
    for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, JSON.stringify(value));
  }, records);
  await page.goto('/');
  await expect(page.locator('#start-stage')).toBeVisible();
}

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

async function selectStage(page: Page, stage: StageId): Promise<void> {
  const card = page.locator(`[data-stage-id="${stage}"]`);
  await card.click();
  await expect(card).toHaveAttribute('aria-pressed', 'true');
}

const onboarding: State = async (page) => {
  await page.goto('/');
  await expect(page.locator('.onboarding')).toBeVisible();
};

/** Lesson `select` chosen, with every lesson before it completed. */
const menu: State = async (page, args) => {
  const { select, map } = args as { select: StageId; map?: EnvironmentId };
  await openMenu(page, {
    completed: STAGE_IDS.slice(0, STAGE_IDS.indexOf(select)),
    progress: map ? { lastFreeDriveMap: map } : {},
  });
  await selectStage(page, select);
};

/** The header when a new version is waiting. The version and the build are an example, as in a published app. */
const updateReady: State = async (page) => {
  await openMenu(page);
  await showInHeader(page, { ready: true, updateReady: true });
  await page.locator('#app-version [aria-hidden]').evaluate((element, line) => { element.textContent = line; },
    versionLine('0.5.0', '61fce57'.padEnd(40, '0')));
};

const briefing: State = async (page, args) => {
  const { stage } = args as { stage: StageId };
  await openMenu(page, { completed: STAGE_IDS.slice(0, STAGE_IDS.indexOf(stage)) });
  await selectStage(page, stage);
  await press(page, vi.startStage);
  await expect(page.locator('.briefing')).toBeVisible();
};

const history: State = async (page) => {
  await openMenu(page);
  await writeAttempts(page, EVENING);
  await press(page, vi.openHistory);
  await expect(page.locator('.history-list')).toBeVisible();
};

/** One attempt of the history with its drawing from above (#205). */
const attemptPath: State = async (page) => {
  await openMenu(page);
  await writeAttempts(page, [['2026-03-16T19:40:00+07:00', attempt(CORRECTED)]]);
  await press(page, vi.openHistory);
  await page.locator('[data-attempt-id]').click();
  // As drawn from the lesson of today: with another bay, the drawing would leave out what stands around it.
  await expect(page.locator('.path-drawing [data-part="solid"]')).not.toHaveCount(0);
};

const attempt = (change: Partial<AttemptSummary>): AttemptSummary => ({
  stageId: 1, vehicleId: 'sedan', outcome: 'success', failureReason: null, obstacleId: null,
  elapsedSimulationS: 62.4, closestSampledClearanceM: 0.62, peakSpeedMps: 1.4, directionChanges: 0,
  curbTouches: 0, acknowledgedStepIds: [], usedAids: [], nearMisses: [], observations: [], ...change,
});

type Attempts = readonly (readonly [date: string, summary: AttemptSummary])[];

/** A learner's evening: two tries at lesson 1, one at lesson 2, and lesson 2 done the next day. */
const EVENING: Attempts = [
  ['2026-03-14T19:05:00+07:00', attempt({ outcome: 'fail', failureReason: 'wheel-stop-mounted' })],
  ['2026-03-14T19:12:00+07:00', attempt({})],
  ['2026-03-14T19:26:00+07:00', attempt({ stageId: 2, outcome: 'fail', failureReason: 'missed-observation' })],
  ['2026-03-15T20:03:00+07:00', attempt({ stageId: 2, directionChanges: 1 })],
];

async function writeAttempts(page: Page, attempts: Attempts): Promise<void> {
  // The app's own store writes them, so they are always in the format it reads.
  await page.evaluate(async (attempts) => {
    const path = '/src/storage/attempt-history.ts';
    const { createAttemptHistoryStore } =
      await import(path) as typeof import('../../src/storage/attempt-history');
    for (const [index, [date, summary]] of attempts.entries()) {
      const store = createAttemptHistoryStore(indexedDB, () => new Date(date), () => `attempt-${index}`);
      await store.append(summary);
    }
  }, attempts);
}

const help: State = async (page) => {
  await openMenu(page, { settings: { inputSource: 'gamepad' } });
  await press(page, vi.help);
  await expect(page.locator('.gamepad-guide')).toBeVisible();
};

const settings: State = async (page, args) => {
  const { tab } = args as { tab: SettingsTab };
  await openMenu(page);
  await openSettings(page, tab);
};

const calibration: State = async (page, args) => {
  const { mode } = args as { mode: 'profile' | 'manual' };
  await installObservationAndPad(page);
  await page.addInitScript((manual) => {
    // Any id shows on the page; a wheel has no standard layout and is set up by hand.
    window.lessonPad.id = 'Tay lái';
    if (manual) window.lessonPad.mapping = '';
  }, mode === 'manual');
  await openMenu(page);
  await openSettings(page, 'input');
  await choose(page, 'input-source', 'gamepad');
  await choose(page, 'input-device', '0');
  if (mode === 'profile') await page.locator('[data-controller-profile="xbox-series-x"]').click();
  else await page.locator('#calibrate-device').click();
  await expect(page.locator('.calibration')).toBeVisible();
};

/* ---------- Driving ---------- */

/*
 * A drive runs on a stopped clock that only `runFor` moves, so that every run draws the same
 * frames: people, traffic, rain and wipers are where they were the last time.
 */
const installClock = (page: Page) => page.clock.install({ time: new Date('2026-01-01T08:00:00Z') });

/** Starts a drive with `start` and lets one second of it pass. */
async function beginDrive(page: Page, start: () => Promise<void>): Promise<void> {
  await page.clock.pauseAt(new Date('2026-01-01T09:00:00Z'));
  await start();
  await expect.poll(() => page.evaluate(() =>
    document.pointerLockElement === document.querySelector('#simulation'))).toBe(true);
  await expect(page.locator('#session-controls')).toBeVisible();
  await page.clock.runFor(1000);
  await expect(page.locator('#telemetry')).toBeVisible();
}

/** Holds `key` down for `seconds` of the drive. */
async function hold(page: Page, key: string, seconds: number): Promise<void> {
  await page.keyboard.down(key);
  await page.clock.runFor(seconds * 1000);
  await page.keyboard.up(key);
}

/** Moves the lever from P with the brake held, then releases the parking brake. */
async function engage(page: Page, gear: 'R' | 'D'): Promise<void> {
  await page.keyboard.down('s');
  const lever = ['ArrowRight', ...Array<string>(gear === 'R' ? 1 : 3).fill('ArrowDown'), 'ArrowLeft'];
  for (const key of [...lever, 'Space']) await hold(page, key, 0.2);
  await expect(page.locator('[data-telemetry="gear"]')).toHaveText(gear);
  await page.keyboard.up('s');
}

/** Drives with `key` held until `selector` shows. */
async function driveUntil(page: Page, key: string, selector: string): Promise<void> {
  await page.keyboard.down(key);
  await expect(async () => {
    await page.clock.runFor(250);
    expect(await page.locator(selector).count()).toBeGreaterThan(0);
  }).toPass({ intervals: [0], timeout: 40_000 });
}

/** The driving screen of a lesson, after its briefing. */
const lesson: State = async (page, args) => {
  await installClock(page);
  await briefing(page, args);
  await beginDrive(page, () => press(page, vi.startDriving));
  await expect(page.locator('.proximity-warning')).toBeVisible();
};

const pause: State = async (page) => {
  await lesson(page, { stage: 1 });
  await page.keyboard.press('Escape');
  await expect(page.locator('.pause-dock')).toBeVisible();
};

type Lamp = 'left' | 'right' | 'headlights' | 'wipers' | 'seatbelt' | 'hazard';

interface DriveArgs {
  map: EnvironmentId;
  time?: TimeOfDay;
  weather?: Weather;
  settings?: Partial<SettingsSaveV1>;
  /** Shifted to after the first second. */
  gear?: 'R' | 'D';
  /** Then pressed in turn, each for this many seconds. */
  keys?: [string, number][];
  /** Then a mouse movement, in pixels. */
  look?: [number, number];
  /** Seconds that pass before the picture. */
  settleS?: number;
  /** The lamps that must be lit on the driving screen in the end, and no others. */
  lamps?: Lamp[];
  /** Parts of the car, by their names in its model, for `crop` and `markers`: `[data-spot="name"]`. */
  spots?: string[];
}

const drive: State = async (page, args) => {
  const {
    map, time = 'noon', weather = 'clear', settings: changes = {}, gear, keys = [], look,
    settleS = 1, lamps = [], spots = [],
  } = args as unknown as DriveArgs;
  await watchDriverView(page);
  await installClock(page);
  await openMenu(page, {
    progress: { lastFreeDriveMap: map, lastTimeOfDay: time, lastWeather: weather },
    settings: changes,
  });
  await beginDrive(page, () => startFreeDrive(page));
  if (gear) await engage(page, gear);
  for (const [key, seconds] of keys) await hold(page, key, seconds);
  if (look) {
    await page.evaluate(([movementX, movementY]) => {
      document.dispatchEvent(new MouseEvent('mousemove', { movementX, movementY }));
    }, look);
  }
  await page.clock.runFor(settleS * 1000);
  const lit = await page.locator('[data-lamp][data-on="true"]').evaluateAll((elements) =>
    elements.map((element) => (element as HTMLElement).dataset.lamp));
  expect(lit.sort(), 'lamps lit on the driving screen').toEqual([...lamps].sort());
  if (spots.length > 0) await markSpots(page, spots);
};

/** What the driver last saw: three.js is told to keep it. */
interface DriverView { scene: import('three').Scene; camera: import('three').Camera }

/** Keeps the scene and the driver's camera of every frame, for `markSpots`. */
const watchDriverView = (page: Page) => page.addInitScript(() => {
  const devtools = new EventTarget();
  // three.js announces its renderers to this object.
  devtools.addEventListener('observe', (event) => {
    const { detail } = event as CustomEvent<import('three').WebGLRenderer & { isWebGLRenderer?: boolean }>;
    if (!detail.isWebGLRenderer) return;
    const render = detail.render.bind(detail);
    detail.render = (scene, camera) => {
      if (camera.name === 'driver-camera') Object.assign(window, { guideDriverView: { scene, camera } });
      render(scene, camera);
    };
  });
  Object.assign(window, { __THREE_DEVTOOLS__: devtools });
});

/** Lays an empty element over each named part of the car, where the driver sees it. */
const markSpots = (page: Page, names: string[]) => page.evaluate(async (names) => {
  const path = '/tests/guide/scene-boxes.ts';
  const { partBoxes } = await import(path) as typeof import('./scene-boxes');
  const { scene, camera } = (window as unknown as { guideDriverView: DriverView }).guideDriverView;
  partBoxes(scene, camera, names, { width: innerWidth, height: innerHeight }).forEach((box, index) => {
    const spot = document.createElement('div');
    spot.dataset.spot = names[index];
    spot.style.cssText =
      `position:fixed;left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px`;
    document.body.append(spot);
  });
}, names);

/** Free drive forwards until the car hits something. */
const contact: State = async (page, args) => {
  await drive(page, { ...args, gear: 'D' });
  await driveUntil(page, 'w', '.pause-dock');
};

const recap: State = async (page, args) => {
  const { result } = args as { result: 'success' | 'fail' };
  if (result === 'success') {
    // The test driver steers by the real clock, for most of a minute.
    test.setTimeout(180_000);
    await installObservationAndPad(page);
    await openMenu(page);
    await calibrateThroughUi(page);
    await press(page, vi.startStage);
    await press(page, vi.startDriving);
    await driveLesson(page, 1, 'sedan');
  } else {
    await lesson(page, { stage: 1 });
    await engage(page, 'D');
    await driveUntil(page, 'w', '.recap-popup');
  }
  await expect(page.locator('.recap-popup')).toContainText(vi.historyPersistent);
};

/* ---------- Maps ---------- */

/** What three.js announced on the asset review page. */
interface Overhead { scene: import('three').Scene; renderer: import('three').WebGLRenderer }

/**
 * A whole map from above, on the asset review page. That page has no light without rain, so it
 * gets the app's own noon light here, and the camera moves to `from`, looking `at`.
 */
const mapOverview: State = async (page, args) => {
  interface View { from: Vec3Data; at: Vec3Data }
  const { map, actorsAtS, menu, ...guide } = args as unknown as View & { map: EnvironmentId; actorsAtS: number; menu?: View };
  // Set by tools/menu-pictures.mjs.
  const { from, at } = process.env.MENU_VIEWS && menu ? menu : guide;
  // three.js announces its scenes and renderers to this object.
  await page.addInitScript(() => {
    const overhead: Record<string, unknown> = {};
    const devtools = new EventTarget();
    devtools.addEventListener('observe', (event) => {
      const { detail } = event as CustomEvent<{ isScene?: boolean; isWebGLRenderer?: boolean }>;
      if (detail.isScene) overhead.scene ??= detail;
      if (detail.isWebGLRenderer) overhead.renderer ??= detail;
    });
    Object.assign(window, { __THREE_DEVTOOLS__: devtools, guideOverhead: overhead });
  });
  const opened = await openCapture(page,
    `/tests/browser/fixtures/phase-8.html?environment=${map}&actorsAtS=${actorsAtS}`);
  expect(opened).toBe('ready');
  await page.evaluate(async ({ map, from, at }) => {
    const paths = ['/src/render/weather-scene.ts', '/src/vehicle/profiles.ts', '/src/render/lamp-switch.ts'] as const;
    const { createWeatherScene } = await import(paths[0]) as typeof import('../../src/render/weather-scene');
    const { profiles } = await import(paths[1]) as typeof import('../../src/vehicle/profiles');
    const { switchLamps } = await import(paths[2]) as typeof import('../../src/render/lamp-switch');
    const { scene, renderer } = (window as unknown as { guideOverhead: Overhead }).guideOverhead;
    const conditions = { timeOfDay: 'noon', weather: 'clear' } as const;
    switchLamps(scene, conditions);
    createWeatherScene({
      scene, vehicle: scene.getObjectByName('Cockpit')!.parent!,
      lit: { setEmissiveFloor() {} }, environmentId: map, conditions, rainCount: 0, profile: profiles.sedan,
    });
    // The driving aid's outline around the car.
    scene.getObjectByName('trajectory-estimate')!.visible = false;
    const render = renderer.render.bind(renderer);
    renderer.render = (target, camera) => {
      camera.position.set(...from);
      camera.lookAt(...at);
      // Nothing is near the camera; a far near plane tells flat road and paint apart.
      const view = camera as import('three').PerspectiveCamera;
      view.near = 10;
      view.updateProjectionMatrix();
      render(target, camera);
    };
    window.phase8Capture.setShot('overview');
  }, { map, from, at });
};

/**
 * From the driver's seat, looking at a round mirror of the map while a car comes round the corner. On the page of the
 * reversing camera, which starts a drive at any place. The mirror gets an empty element over it, for `crop`.
 */
const roundMirror: State = async (page, args) => {
  interface Place {
    map: EnvironmentId; mirror: number; startAt: { x: number; y: number; z: number; yawRad: number };
    look: [number, number]; car: string; between: [Vec3Data, Vec3Data];
  }
  await page.goto('/tests/browser/fixtures/reversing-camera.html');
  await page.waitForFunction(() => window.openReversing !== undefined);
  await page.evaluate(async ({ map, mirror, startAt, look: [movementX, movementY], car: name, between: [low, high] }) => {
    await window.openReversing!({
      environmentId: map, vehicleId: 'sedan', conditions: { timeOfDay: 'noon', weather: 'clear' }, startAt, startGear: 'P',
      worldElements: { cars: true, pedestrians: false, obstacles: true },
      settings: { cameraMode: 'driver', overhead: false, reversingCamera: false },
    });
    const drive = window.reversing!;
    drive.run(0.1);
    document.dispatchEvent(new MouseEvent('mousemove', { movementX, movementY }));
    const comes = () => {
      const car = drive.scene().getObjectByName(name);
      return car?.visible && car.position.toArray().every((value, axis) => value >= low[axis]! && value <= high[axis]!);
    };
    for (let steps = 0; !comes(); steps++) {
      if (steps > 1200) throw new Error(`"${name}" did not come by`);
      drive.run(0.1);
    }
    const path = '/src/world/maps/index.ts';
    const { mapLayouts } = await import(path) as typeof import('../../src/world/maps/index');
    const { at, glassM } = mapLayouts[map].roundMirrors![mirror]!, camera = drive.cameras().get('driver-camera')!;
    const [middle, top] = [0, glassM].map((up) => camera.position.clone().set(at[0], at[1] + up, at[2]).project(camera));
    const x = (middle!.x + 1) / 2 * innerWidth, y = (1 - middle!.y) / 2 * innerHeight, half = (top!.y - middle!.y) / 2 * innerHeight;
    const spot = document.createElement('div');
    spot.dataset.spot = 'round-mirror';
    spot.style.cssText = `position:fixed;left:${x - half}px;top:${y - half}px;width:${2 * half}px;height:${2 * half}px`;
    document.body.append(spot);
  }, args as unknown as Place);
};

export const STATES: Record<string, State> = {
  onboarding, menu, 'update-ready': updateReady, briefing, history, attemptPath, help, settings, calibration,
  lesson, pause, drive, contact, recap, mapOverview, roundMirror,
};
