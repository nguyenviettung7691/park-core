import { createHash } from 'node:crypto';
import type { Buffer } from 'node:buffer';
import process from 'node:process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { ClusterState, DriverPose, LampState, Shot } from './fixtures/phase-8';
import {
  deriveVehicleAssetContract, GATE_CHANNEL_X, GATE_NOTCH_X, GATE_ROW_PITCH_M, type MirrorId,
} from '../../src/vehicle/asset-contract';
import type { ShifterState } from '../../src/vehicle/shifter';
import { scenarios } from '../../src/lessons/scenarios';
import { STAGE_IDS } from '../../src/lessons/stage-ids';
import { profiles } from '../../src/vehicle/profiles';
import { openCapture } from './capture-page';

const requested = process.env.PARK_CORE_REVIEW_VEHICLE;
const vehicles = requested ? [requested] : ['sedan', 'cuv'];
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const shots: Shot[] = ['front', 'rear', 'side', 'driver-neutral', 'driver', 'driver-left',
  'driver-right', 'mirror-rear', 'mirror-left', 'mirror-right', 'overhead', 'alignment', 'steering'];
/** Where the mirrors have something to show: the basement's starting bay backs onto a wall. */
const mirrorPose = (environment: string) => environment === 'garage' ? '&pose=lesson-area' : '';
const mirrorIds: MirrorId[] = ['rear', 'left', 'right'];

/** The capture page has lights only when given a time of day or rain. The app always has them. */
const fixture = (query: string) => `/tests/browser/fixtures/phase-8.html?time=noon&${query}`;

// A picture taken without light is not all black: road paint, lamps and the studio floor do not need
// light. So a picture fails when it is almost one colour, and also when much of it is black.
const MAX_ONE_COLOUR_SHARE = 0.98;
const MAX_BLACK_SHARE = 0.05;

/** Takes a review picture and fails the test, without stopping it, when the picture cannot be judged. */
async function takePicture(page: Page, path: string): Promise<Buffer> {
  const screenshot = await page.screenshot({ path });
  const share = await page.evaluate(async (png) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true })!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    // Colours are counted in steps of 8, so that shading noise does not split one colour.
    const counts = new Uint32Array(1 << 15);
    let black = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
      counts[(r >> 3 << 10) | (g >> 3 << 5) | (b >> 3)]!++;
      if (r < 16 && g < 16 && b < 16) black++;
    }
    const pixels = data.length / 4;
    return { oneColour: counts.reduce((most, count) => Math.max(most, count)) / pixels, black: black / pixels };
  }, screenshot.toString('base64'));
  expect.soft(share.oneColour, `${basename(path)}: share of one colour`).toBeLessThan(MAX_ONE_COLOUR_SHARE);
  expect.soft(share.black, `${basename(path)}: share of black, as without light`).toBeLessThan(MAX_BLACK_SHARE);
  return screenshot;
}

function assertLandmarks(result: { left: number[]; right: number[] }) {
  expect(result.left.slice(0, 3), 'mirrored left landmark must be yellow').toEqual([255, 255, 0]);
  expect(result.right.slice(0, 3), 'mirrored right landmark must be red').toEqual([255, 0, 0]);
}

for (const vehicle of vehicles) for (const environment of ['garage', 'roadside']) {
  test(`${vehicle}-${environment} candidate review @assets`, async ({ page, browser }, info) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1280, height: 720 });
    const output = process.env.PARK_CORE_REVIEW_OUTPUT
      ? join(resolve(process.env.PARK_CORE_REVIEW_OUTPUT), `${vehicle}-${environment}`)
      : info.outputPath('review');
    mkdirSync(output, { recursive: true });
    const results: object[] = [];
    let baselineCompatible = true;
    for (const variant of ['baseline', 'candidate']) {
      const root = variant === 'candidate' && process.env.PARK_CORE_REVIEW_CANDIDATE
        ? resolve(process.env.PARK_CORE_REVIEW_CANDIDATE) : process.cwd();
      const bytes = readFileSync(join(root, 'public', 'assets', 'vehicles', `${vehicle}.glb`));
      let served = 0;
      const errors: string[] = [];
      const onError = (error: Error) => errors.push(error.message);
      page.on('pageerror', onError);
      await page.unrouteAll();
      await page.route(`**/assets/vehicles/${vehicle}.glb`, async (route) => {
        served++;
        await route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: bytes });
      });
      await openCapture(page, fixture(`vehicle=${vehicle}&environment=${environment}${mirrorPose(environment)}`),
        { beforeRetry: () => { served = 0; errors.length = 0; } });
      const ready = await page.evaluate(() => Boolean(window.phase8Capture?.ready));
      if (!ready && variant === 'baseline') {
        baselineCompatible = false;
        results.push({ variant, sha256: hash(bytes), status: 'incompatible-with-current-contract', errors });
        page.off('pageerror', onError);
        continue;
      }
      expect(ready, errors.join('\n')).toBe(true);
      expect(served).toBe(1);
      const report = await page.evaluate(() => window.phase8Capture.report());
      for (const id of mirrorIds) expect(report.mirrorVisibility[id], `${id} sightlines`).toBe(9);
      for (const frame of report.frames) {
        expect(frame.find((pass) => pass.name === 'main')!.calls).toBeLessThanOrEqual(100);
      }
      expect(report.frames[1].some((pass) => pass.name.startsWith('mirror'))).toBe(false);
      const captures: { shot: string; sha256: string }[] = [];
      for (const shot of shots) {
        await page.evaluate((value) => window.phase8Capture.setShot(value), shot);
        const screenshot = await takePicture(page, join(output, `${variant}-${shot}.png`));
        captures.push({ shot, sha256: hash(screenshot) });
        if (variant === 'candidate' && process.env.PARK_CORE_ASSET_BASELINES) {
          expect(screenshot).toMatchSnapshot(`${vehicle}-${environment}-${shot}.png`);
        }
      }
      for (const id of mirrorIds) {
        const result = await page.evaluate((value) => window.phase8Capture.checkMirror(value), id);
        assertLandmarks(result);
        await takePicture(page, join(output, `${variant}-landmarks-${id}.png`));
      }
      expect(errors).toEqual([]);
      page.off('pageerror', onError);
      results.push({ variant, status: 'automated-passed', sha256: hash(bytes),
        browser: browser.version(), ...report,
        fullFrameCalls: report.frames.map((frame) => frame.reduce((sum, pass) => sum + pass.calls, 0)),
        captures });
    }
    const evidence = { vehicle, environment, visualApproval: 'pending',
      approvedSnapshots: process.env.PARK_CORE_ASSET_BASELINES ? 'checked' : 'not-established',
      note: 'Reference images stay in the request workspace; inferred details and developer approval belong in the brief.',
      results };
    writeFileSync(join(output, 'captures.json'), JSON.stringify(evidence, null, 2) + '\n');
    writeFileSync(join(output, 'review.html'), `<!doctype html><meta charset="utf-8">
<title>${vehicle} ${environment} asset review</title>
<style>body{font:16px sans-serif;background:#19161d;color:#eee;margin:24px}section{display:flex;gap:12px}figure{width:48%;margin:0}img{width:100%}pre{white-space:pre-wrap}h2{color:#c698d9}</style>
<h1>${vehicle} / ${environment}</h1><p>Developer visual approval pending. Compare the supplied reference separately; these are actual runtime renders.</p>
${shots.map((shot) => `<h2>${shot}</h2><section>${['baseline', 'candidate'].map((variant) =>
    `<figure><figcaption>${variant}</figcaption>${variant === 'baseline' && !baselineCompatible
      ? '<p>Old GLB is incompatible with the current contract. Use the pre-edit baseline review; no before image is available in this run.</p>'
      : `<img src="${variant}-${shot}.png" alt="${variant} ${shot}">`}</figure>`).join('')}</section>`).join('')}
<h2>Mirror orientation check</h2><p>Isolated landmarks: yellow must appear left, red right. This is not optical calibration.</p>
${mirrorIds.map((id) => `<img width="400" src="candidate-landmarks-${id}.png" alt="${id} landmarks">`).join('')}
<pre>${escape(JSON.stringify(evidence, null, 2))}</pre>`);
    await info.attach('asset-review', { path: join(output, 'captures.json'), contentType: 'application/json' });
  });
}

test('review gates expose deliberate mirror flipping and cockpit occlusion @assets', async ({ page }) => {
  const vehicle = requested ?? 'sedan';
  if (process.env.PARK_CORE_REVIEW_CANDIDATE) {
    const bytes = readFileSync(join(resolve(process.env.PARK_CORE_REVIEW_CANDIDATE),
      'public', 'assets', 'vehicles', `${vehicle}.glb`));
    await page.route(`**/assets/vehicles/${vehicle}.glb`, (route) =>
      route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: bytes }));
  }
  expect(await openCapture(page, fixture(`vehicle=${vehicle}&environment=garage`))).toBe('ready');
  const wrong = await page.evaluate(() => window.phase8Capture.checkMirror('rear', true));
  expect(() => assertLandmarks(wrong)).toThrow();
  await page.evaluate(() => window.phase8Capture.setOcclusionFault(true));
  const report = await page.evaluate(() => window.phase8Capture.report());
  expect(report.mirrorVisibility.rear).toBe(0);
});

for (const vehicle of vehicles) {
  test(`${vehicle} neutral and look views support FOV and quality limits @assets`, async ({ page }, info) => {
    test.setTimeout(90000);
    const output = process.env.PARK_CORE_REVIEW_OUTPUT
      ? join(resolve(process.env.PARK_CORE_REVIEW_OUTPUT), `${vehicle}-view-limits`)
      : info.outputPath('view-limits');
    mkdirSync(output, { recursive: true });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    if (process.env.PARK_CORE_REVIEW_CANDIDATE) {
      const bytes = readFileSync(join(resolve(process.env.PARK_CORE_REVIEW_CANDIDATE),
        'public', 'assets', 'vehicles', `${vehicle}.glb`));
      await page.route(`**/assets/vehicles/${vehicle}.glb`, (route) =>
        route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: bytes }));
    }
    const captures: string[] = [];
    for (const width of [1280, 960]) for (const quality of ['high', 'low']) for (const fov of [50, 80]) {
      await page.setViewportSize({ width, height: 720 });
      expect(await openCapture(page, fixture(`vehicle=${vehicle}&environment=garage&quality=${quality}&fov=${fov}`))).toBe('ready');
      const report = await page.evaluate(() => window.phase8Capture.report());
      expect(Object.values(report.mirrorVisibility)).toEqual([9, 9, 9]);
      for (const id of mirrorIds) {
        assertLandmarks(await page.evaluate((value) => window.phase8Capture.checkMirror(value), id));
      }
      for (const shot of ['driver-neutral', 'driver-left', 'driver-right'] as const) {
        await page.evaluate((value) => window.phase8Capture.setShot(value), shot);
        const name = `${width}-${quality}-${fov}-${shot}.png`;
        await takePicture(page, join(output, name));
        captures.push(name);
      }
    }
    expect(errors).toEqual([]);
    writeFileSync(join(output, 'review.html'), `<!doctype html><meta charset="utf-8">
<title>${vehicle} view limits</title><h1>${vehicle}: aspect, FOV and quality limits</h1>
<p>Actual candidate renders. Developer inspection pending; sightline and mirror landmark checks passed.</p>
${captures.map((name) => `<h2>${name}</h2><img width="640" src="${name}" alt="${name}">`).join('')}`);
  });
}

const DEG = Math.PI / 180;
// Seat-review looks (positive yaw = left): shoulder checks at the limits, back over the right
// shoulder, and a look down at the seat. Mirrors are captured at neutral and at the left lean.
const seatLooks = {
  neutral: { yawRad: 0, pitchRad: 0 },
  left: { yawRad: 110 * DEG, pitchRad: 0 },
  right: { yawRad: -110 * DEG, pitchRad: 0 },
  back: { yawRad: -160 * DEG, pitchRad: -5 * DEG },
  down: { yawRad: 30 * DEG, pitchRad: -45 * DEG },
} as const;
const mirrorLooks = ['neutral', 'left'] as const;
const seatShots = [...Object.keys(seatLooks),
  ...mirrorLooks.flatMap((look) => mirrorIds.map((id) => `mirror-${id}-${look}`))];

for (const vehicle of vehicles) {
  test(`${vehicle} seat and shoulder-check review @assets`, async ({ page }, info) => {
    test.setTimeout(300000);
    await page.setViewportSize({ width: 1280, height: 720 });
    const output = process.env.PARK_CORE_REVIEW_OUTPUT
      ? join(resolve(process.env.PARK_CORE_REVIEW_OUTPUT), `${vehicle}-seat`)
      : info.outputPath('seat');
    mkdirSync(output, { recursive: true });
    const range = deriveVehicleAssetContract(profiles[vehicle as 'sedan' | 'cuv']).seatRangeM;
    // Default seat and the two most extreme corners of the fore/aft x height range.
    const seats = {
      default: { foreAftM: 0, heightM: 0 },
      min: { foreAftM: range.foreAft[0], heightM: range.height[0] },
      max: { foreAftM: range.foreAft[1], heightM: range.height[1] },
    };
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const serve = async (bytes: Buffer) => {
      await page.unrouteAll();
      await page.route(`**/assets/vehicles/${vehicle}.glb`, (route) =>
        route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: bytes }));
    };
    const open = async (query: string) => {
      expect(await openCapture(page, fixture(`vehicle=${vehicle}&${query}`))).toBe('ready');
    };
    const pose = (driver: DriverPose) => page.evaluate((value) => window.phase8Capture.setDriverPose(value), driver);
    const results: object[] = [];
    for (const variant of ['baseline', 'candidate']) {
      const root = variant === 'candidate' && process.env.PARK_CORE_REVIEW_CANDIDATE
        ? resolve(process.env.PARK_CORE_REVIEW_CANDIDATE) : process.cwd();
      const bytes = readFileSync(join(root, 'public', 'assets', 'vehicles', `${vehicle}.glb`));
      await serve(bytes);
      await open(`environment=garage${mirrorPose('garage')}`);
      const captures: object[] = [];
      for (const [seatName, seat] of Object.entries(seats)) {
        for (const [look, angles] of Object.entries(seatLooks)) {
          const { eyeLocalM, main } = await pose({ ...seat, ...angles });
          expect(main.calls, `${seatName} ${look} sandbox main-pass calls`).toBeLessThanOrEqual(100);
          const file = `${variant}-${seatName}-${look}.png`;
          const screenshot = await takePicture(page, join(output, file));
          captures.push({ seat: seatName, shot: look, ...seat, ...angles, eyeLocalM,
            mainCalls: main.calls, mainTriangles: main.triangles, file, sha256: hash(screenshot) });
        }
        for (const look of mirrorLooks) {
          const { eyeLocalM } = await pose({ ...seat, ...seatLooks[look] });
          for (const id of mirrorIds) {
            await page.evaluate((value) => window.phase8Capture.setShot(value), `mirror-${id}` as const);
            const file = `${variant}-${seatName}-mirror-${id}-${look}.png`;
            const screenshot = await takePicture(page, join(output, file));
            captures.push({ seat: seatName, shot: `mirror-${id}-${look}`, ...seat, ...seatLooks[look],
              eyeLocalM, file, sha256: hash(screenshot) });
          }
        }
      }
      const lessons: object[] = [];
      if (variant === 'candidate') {
        // Lesson main-pass gate with the candidate: settled frames and the widest looks at the max seat.
        for (const stage of STAGE_IDS) {
          await open(`environment=${scenarios[stage].environmentId}&stage=${stage}`);
          const report = await page.evaluate(() => window.phase8Capture.report());
          const calls = report.frames.map((frame) => frame.find((pass) => pass.name === 'main')!.calls);
          for (const look of ['left', 'back'] as const) {
            calls.push((await pose({ ...seats.max, ...seatLooks[look] })).main.calls);
          }
          for (const count of calls) expect(count, `stage ${stage} lesson main-pass calls`).toBeLessThanOrEqual(140);
          lessons.push({ stage, mainCalls: calls });
        }
      }
      results.push({ variant, sha256: hash(bytes), seats, captures, lessons });
    }
    expect(errors).toEqual([]);
    const evidence = { vehicle, environment: 'garage', visualApproval: 'pending', seatRangeM: range, results };
    writeFileSync(join(output, 'seat-review.json'), JSON.stringify(evidence, null, 2) + '\n');
    writeFileSync(join(output, 'review.html'), `<!doctype html><meta charset="utf-8">
<title>${vehicle} seat review</title>
<style>body{font:16px sans-serif;background:#19161d;color:#eee;margin:24px}section{display:flex;gap:12px}figure{width:48%;margin:0}img{width:100%}pre{white-space:pre-wrap}h2{color:#c698d9}</style>
<h1>${vehicle}: seat positions and shoulder checks (garage)</h1>
<p>Seats: default, min (fore/aft ${range.foreAft[0]} m, height ${range.height[0]} m) and max (fore/aft ${range.foreAft[1]} m, height ${range.height[1]} m); +Z is rearward. Looks: neutral, left 110&deg;, right &minus;110&deg;, back &minus;160&deg; pitch &minus;5&deg;, down at the seat (yaw 30&deg;, pitch &minus;45&deg;); mirrors at neutral and at the left 110&deg; lean. Developer visual approval pending.</p>
${Object.keys(seats).flatMap((seatName) => seatShots.map((shot) => `<h2>${seatName} seat / ${shot}</h2><section>${
    ['baseline', 'candidate'].map((variant) => `<figure><figcaption>${variant}</figcaption><img src="${variant}-${seatName}-${shot}.png" alt="${variant} ${seatName} ${shot}"></figure>`).join('')
  }</section>`)).join('')}
<pre>${escape(JSON.stringify(evidence, null, 2))}</pre>`);
    await info.attach('seat-review', { path: join(output, 'seat-review.json'), contentType: 'application/json' });
  });
}

const lampStates: LampState[] = ['unlit', 'lights', 'brake', 'reverse', 'left', 'right', 'all-lit'];
const lampExpected: Record<LampState, readonly [boolean, boolean, boolean, boolean, boolean]> = {
  unlit: [false, false, false, false, false],
  lights: [true, false, false, false, false],
  brake: [false, true, false, false, false],
  reverse: [false, false, true, false, false],
  left: [false, false, false, true, false],
  right: [false, false, false, false, true],
  'all-lit': [true, true, true, true, true],
};

for (const vehicle of vehicles) {
  test(`${vehicle} exterior lamp states @assets`, async ({ page }, info) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1280, height: 720 });
    const candidate = process.env.PARK_CORE_REVIEW_CANDIDATE;
    const root = candidate ? resolve(candidate) : process.cwd();
    const bytes = readFileSync(join(root, 'public', 'assets', 'vehicles', `${vehicle}.glb`));
    await page.route(`**/assets/vehicles/${vehicle}.glb`, (route) =>
      route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: bytes }));
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    expect(await openCapture(page, fixture(`vehicle=${vehicle}&environment=garage`))).toBe('ready');
    const probe = await page.evaluate(() => window.phase8Capture.setLamps('unlit'));
    const hasLamps = Object.values(probe).every((visible) => visible !== null);
    // The approved lamps are promoted (issue #11): public and candidate GLBs both carry them.
    expect(hasLamps, 'served GLB must have all five lit lamp nodes').toBe(true);
    const output = process.env.PARK_CORE_REVIEW_OUTPUT
      ? join(resolve(process.env.PARK_CORE_REVIEW_OUTPUT), `${vehicle}-lamps`)
      : info.outputPath('lamps');
    mkdirSync(output, { recursive: true });
    const captures: { state: LampState; view: string; file: string; sha256: string }[] = [];
    for (const state of lampStates) {
      const visible = await page.evaluate((value) => window.phase8Capture.setLamps(value), state);
      expect(Object.values(visible), `${state} lit nodes`).toEqual([...lampExpected[state]]);
      for (const view of ['rear', 'front'] as const) {
        await page.evaluate((value) => window.phase8Capture.setShot(value), `lamps-${view}` as const);
        const file = `${vehicle}-${view}-${state}.png`;
        const screenshot = await takePicture(page, join(output, file));
        captures.push({ state, view, file, sha256: hash(screenshot) });
      }
    }
    expect(errors).toEqual([]);
    const evidence = { vehicle, glbSha256: hash(bytes), source: candidate ? 'candidate' : 'public',
      visualApproval: 'pending', captures };
    writeFileSync(join(output, 'lamps.json'), JSON.stringify(evidence, null, 2) + '\n');
    writeFileSync(join(output, 'review.html'), `<!doctype html><meta charset="utf-8">
<title>${vehicle} exterior lamps</title>
<style>body{font:16px sans-serif;background:#19161d;color:#eee;margin:24px}section{display:flex;gap:12px}figure{width:48%;margin:0}img{width:100%}h2{color:#c698d9}</style>
<h1>${vehicle}: exterior lamp states</h1><p>GLB sha256 ${evidence.glbSha256} (${evidence.source}). Lit states come from overridden telemetry (all-lit also shows both indicators). Developer visual approval pending.</p>
${lampStates.map((state) => `<h2>${state}</h2><section>${['rear', 'front'].map((view) =>
    `<figure><figcaption>${view}</figcaption><img src="${vehicle}-${view}-${state}.png" alt="${vehicle} ${view} ${state}"></figure>`).join('')}</section>`).join('')}`);
    await info.attach('lamp-review', { path: join(output, 'lamps.json'), contentType: 'application/json' });
  });
}

// Cluster review (issue #96): the seatbelt and hazard lamps with the other cluster lamps on, then
// ignition off (everything dark except a flashing hazard).
const clusterStates: { name: ClusterState; seatbelt: boolean; hazard: boolean }[] = [
  { name: 'unbuckled', seatbelt: true, hazard: false },
  { name: 'buckled', seatbelt: false, hazard: false },
  { name: 'hazard', seatbelt: false, hazard: true },
  { name: 'ignition-off', seatbelt: false, hazard: false },
  { name: 'ignition-off-hazard', seatbelt: false, hazard: true },
];

for (const vehicle of vehicles) {
  test(`${vehicle} seatbelt and hazard cluster lamps @assets`, async ({ page }, info) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1280, height: 720 });
    const candidate = process.env.PARK_CORE_REVIEW_CANDIDATE;
    const root = candidate ? resolve(candidate) : process.cwd();
    const bytes = readFileSync(join(root, 'public', 'assets', 'vehicles', `${vehicle}.glb`));
    await page.route(`**/assets/vehicles/${vehicle}.glb`, (route) =>
      route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: bytes }));
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    expect(await openCapture(page, fixture(`vehicle=${vehicle}&environment=garage`))).toBe('ready');
    const output = process.env.PARK_CORE_REVIEW_OUTPUT
      ? join(resolve(process.env.PARK_CORE_REVIEW_OUTPUT), `${vehicle}-cluster`)
      : info.outputPath('cluster');
    mkdirSync(output, { recursive: true });
    const captures: object[] = [];
    for (const { name, seatbelt, hazard } of clusterStates) {
      const visible = await page.evaluate((value) => window.phase8Capture.setCluster(value), name);
      // Unpromoted GLBs lack the nodes (null); the candidate must carry both.
      expect(visible, `${name} lamp visibility`).toEqual({ SeatbeltLamp: seatbelt, HazardLamp: hazard });
      await page.evaluate(() => window.phase8Capture.setDriverPose({ foreAftM: 0, heightM: 0, yawRad: 0, pitchRad: 0 }));
      await page.evaluate(() => window.phase8Capture.setShot('driver-neutral'));
      const file = `${vehicle}-${name}-driver-neutral.png`;
      const screenshot = await takePicture(page, join(output, file));
      captures.push({ state: name, file, sha256: hash(screenshot), visible });
    }
    expect(errors).toEqual([]);
    const evidence = { vehicle, glbSha256: hash(bytes), source: candidate ? 'candidate' : 'public',
      visualApproval: 'pending', captures };
    writeFileSync(join(output, 'cluster.json'), JSON.stringify(evidence, null, 2) + '\n');
    writeFileSync(join(output, 'review.html'), `<!doctype html><meta charset="utf-8">
<title>${vehicle} cluster lamps</title>
<style>body{font:16px sans-serif;background:#19161d;color:#eee;margin:24px}img{width:100%;max-width:960px}h2{color:#c698d9}</style>
<h1>${vehicle}: seatbelt and hazard cluster lamps (garage, neutral driver view)</h1><p>GLB sha256 ${evidence.glbSha256} (${evidence.source}). Parking brake, headlights, wipers and gear D are on so the dark ignition-off states are visible. Developer visual approval pending.</p>
${clusterStates.map(({ name }) => `<h2>${name}</h2><img src="${vehicle}-${name}-driver-neutral.png" alt="${vehicle} ${name}">`).join('')}`);
    await info.attach('cluster-review', { path: join(output, 'cluster.json'), contentType: 'application/json' });
  });
}

// Gated-shifter review (issue #32): P with the parking brake on, the stick in the channel at
// row 2 (nothing engaged; the N lamp blinks, captured lit), then R and D with the brake off.
const shifterStates: { name: string; state: ShifterState; parkingBrake: boolean; lamp: string }[] = [
  { name: 'P-brake-on', state: { row: 0, seated: true }, parkingBrake: true, lamp: 'GearLampP' },
  { name: 'transit-row-2', state: { row: 2, seated: false }, parkingBrake: false, lamp: 'GearLampN' },
  { name: 'R-brake-off', state: { row: 1, seated: true }, parkingBrake: false, lamp: 'GearLampR' },
  { name: 'D-brake-off', state: { row: 3, seated: true }, parkingBrake: false, lamp: 'GearLampD' },
];
const shifterShots = ['console', 'driver-neutral'] as const;

for (const vehicle of vehicles) {
  test(`${vehicle} gated shifter states @assets`, async ({ page }, info) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 1280, height: 720 });
    const candidate = process.env.PARK_CORE_REVIEW_CANDIDATE;
    const glb = (root: string) => readFileSync(join(root, 'public', 'assets', 'vehicles', `${vehicle}.glb`));
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const open = async (bytes: Buffer) => {
      await page.unrouteAll();
      await page.route(`**/assets/vehicles/${vehicle}.glb`, (route) =>
        route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: bytes }));
      expect(await openCapture(page, fixture(`vehicle=${vehicle}&environment=garage`))).toBe('ready');
    };
    // The served (candidate, else public) GLB is reviewed first. The gated shifter was promoted
    // (issue #32), so it must carry ShifterPivot. The public GLB is then captured as the "before".
    const served = glb(candidate ? resolve(candidate) : process.cwd());
    await open(served);
    const probe = await page.evaluate(() => window.phase8Capture.setShifter({ row: 0, seated: true }, true));
    expect(probe.pivot, 'served GLB has no ShifterPivot').not.toBeNull();
    const output = process.env.PARK_CORE_REVIEW_OUTPUT
      ? join(resolve(process.env.PARK_CORE_REVIEW_OUTPUT), `${vehicle}-shifter`)
      : info.outputPath('shifter');
    mkdirSync(output, { recursive: true });
    const results: object[] = [];
    for (const variant of ['candidate', 'baseline'] as const) {
      const bytes = variant === 'candidate' ? served : glb(process.cwd());
      if (variant === 'baseline') await open(bytes);
      const captures: object[] = [];
      let parked: number[] | null = null;
      for (const { name, state, parkingBrake, lamp } of shifterStates) {
        const applied = await page.evaluate(([value, brake]) =>
          window.phase8Capture.setShifter(value, brake), [state, parkingBrake] as const);
        if (variant === 'candidate') {
          parked ??= applied.pivot!;
          const expected = [parked[0]! + (state.seated ? GATE_NOTCH_X : GATE_CHANNEL_X), parked[1]!,
            parked[2]! + state.row * GATE_ROW_PITCH_M];
          applied.pivot!.forEach((value, i) => expect(value, `${name} pivot[${i}]`).toBeCloseTo(expected[i]!, 6));
          expect(Object.entries(applied.lamps).filter(([, lit]) => lit).map(([node]) => node),
            `${name} lit gear lamp`).toEqual([lamp]);
          expect(applied.leverRad, `${name} parking lever`).not.toBeNull();
          if (parkingBrake) expect(applied.leverRad!).toBeGreaterThan(0);
          else expect(applied.leverRad).toBe(0);
        }
        const { main } = await page.evaluate(() =>
          window.phase8Capture.setDriverPose({ foreAftM: 0, heightM: 0, yawRad: 0, pitchRad: 0 }));
        expect(main.calls, `${variant} ${name} sandbox main-pass calls`).toBeLessThanOrEqual(100);
        for (const shot of shifterShots) {
          await page.evaluate((value) => window.phase8Capture.setShot(value), shot as Shot);
          const file = `${variant}-${name}-${shot}.png`;
          const screenshot = await takePicture(page, join(output, file));
          captures.push({ state: name, shot, file, sha256: hash(screenshot), ...applied,
            mainCalls: main.calls, mainTriangles: main.triangles });
        }
      }
      results.push({ variant, glbSha256: hash(bytes), source: variant === 'candidate' && candidate
        ? 'candidate' : 'public', captures });
    }
    expect(errors).toEqual([]);
    const evidence = { vehicle, environment: 'garage', glbSha256: hash(served),
      source: candidate ? 'candidate' : 'public', visualApproval: 'pending', results };
    writeFileSync(join(output, 'shifter.json'), JSON.stringify(evidence, null, 2) + '\n');
    writeFileSync(join(output, 'review.html'), `<!doctype html><meta charset="utf-8">
<title>${vehicle} gated shifter</title>
<style>body{font:16px sans-serif;background:#19161d;color:#eee;margin:24px}section{display:flex;gap:12px}figure{width:48%;margin:0}img{width:100%}pre{white-space:pre-wrap}h2{color:#c698d9}</style>
<h1>${vehicle}: gated P/R/N/D shifter (garage)</h1><p>Candidate GLB sha256 ${evidence.glbSha256} (${evidence.source}); baseline is the public GLB (gated shifter promoted in issue #32). States come from overridden telemetry; the channel lamp blinks and is captured lit. Developer visual approval pending.</p>
${shifterStates.flatMap(({ name }) => shifterShots.map((shot) => `<h2>${name} / ${shot}</h2><section>${
    ['baseline', 'candidate'].map((variant) => `<figure><figcaption>${variant}</figcaption><img src="${variant}-${name}-${shot}.png" alt="${variant} ${name} ${shot}"></figure>`).join('')
  }</section>`)).join('')}
<pre>${escape(JSON.stringify(evidence, null, 2))}</pre>`);
    await info.attach('shifter-review', { path: join(output, 'shifter.json'), contentType: 'application/json' });
  });
}
