import { createHash } from 'node:crypto';
import type { Buffer } from 'node:buffer';
import process from 'node:process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { mapLayouts } from '../../src/world/maps/index';
import type { EnvironmentId } from '../../src/contracts';
import { profiles } from '../../src/vehicle/profiles';
import type { Shot } from './fixtures/phase-8';
import { openCapture } from './capture-page';

// Environment candidate review: run through
// `npm run assets:review -- --environment <id> --candidate <root> --out <dir>`, which sets these.
const environment = process.env.PARK_CORE_REVIEW_ENVIRONMENT;
const candidate = process.env.PARK_CORE_REVIEW_CANDIDATE;
const outputRoot = process.env.PARK_CORE_REVIEW_OUTPUT;
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const escape = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const vehicles = ['sedan', 'cuv'] as const;
const shots: Shot[] = ['overview', 'environment', 'overhead', 'props', 'chase', 'driver',
  'driver-left', 'driver-right', 'mirror-rear'];
/** Ambient time (s, triggers forced at 0) at which each map's free-drive actors are on screen. */
const actorsAtS: Record<string, number> = { garage: 276, roadside: 211.5, alley: 72, 'two-way': 52, park: 72, carpark: 32 };
/**
 * When the pictures are taken, where the measured moment does not suit them: the basement's cars queue
 * behind a learner who stands still, and their headlights wash the picture out. At 10 s none is within
 * 17 m of any review pose. In the park, the car is just coming in round the eastern bend at 16 s.
 */
const picturesAtS: Record<string, number> = { garage: 10, park: 16 };
/** Where the whole-map pictures are taken, if not at the start: the basement's backs onto a wall, which fills the mirror. */
const picturesPose: Record<string, string> = { garage: '&pose=lesson-area' };
/**
 * Times (s, ascending) of the most main-pass calls at a review pose, found by sweeping the actors
 * in a storm at night, when every car also has its headlights, wipers and raindrops. The chase
 * camera turns with the last of `looks`, so it looks back at the traffic behind. Sweep again
 * (`stepActors`) after changing the map's art, props or traffic.
 */
const busiestAtS: Record<string, Record<string, readonly number[]>> = {
  // Every moving car waits near the south aisle.
  garage: {
    'lesson-area': [276, 279, 284],
    'south-aisle': [276, 279, 284],
    'west-aisle': [276, 279, 284],
  },
  roadside: {
    spawn: [70.5, 77.5, 142],
    zebra: [125.5, 127, 138],
    'exit-corner': [20, 50.5, 136.5],
    'north-end': [34, 87, 150],
    'south-end': [35.5, 39.5, 66],
    'lesson-area': [72, 72.5, 225.5],
    'exit-street': [17.5, 146, 154],
    'back-street': [18, 53, 147.5],
    'return-street': [9, 52, 79.5],
  },
  // The car is on its way through while two walkers are out.
  alley: {
    'lane-a': [73, 74, 133],
    'gateway-in': [12, 73, 75],
    'yard-west': [15, 75, 76],
    'cross-lane': [15, 64, 74],
    bay: [20, 73, 74],
    'dead-end': [69, 73, 74],
    'lane-c': [21, 23, 90],
    'gateway-out': [25, 28, 88],
    'lane-c-back': [28, 89, 150],
    'lane-a-back': [70, 73, 74],
  },
  // The car heading -X goes by, or waits behind the learner, while up to three walkers are out.
  'two-way': {
    'west-shops': [61, 62, 92],
    'mid-block': [22, 89, 90],
    'parked-row': [44, 50, 124],
    'school-gate': [22, 24, 142],
    zebra: [44, 50, 86],
    'bus-stop': [24, 54, 84],
    'east-end': [54, 84, 92],
    'east-back': [54, 94, 174],
    'row-back': [22, 61, 92],
    'west-end': [52, 99, 172],
    'school-yard': [64, 65, 124],
  },
  // The car goes by, or waits behind the learner, while up to three walkers are out.
  park: {
    'west-lane': [62, 65, 162],
    'lay-by-north': [44, 58, 158],
    footpath: [79, 129, 179],
    'east-end': [71, 121, 171],
    'east-lane': [56, 106, 156],
    'lay-by-south': [61, 111, 161],
    'west-end': [45, 48, 145],
    pond: [37, 87, 137],
    pavilion: [79, 129, 179],
    banyan: [60, 62, 160],
    temple: [42, 92, 142],
    'hedge-gap': [41, 91, 141],
  },
  // Both cars and all three walkers are out; the parked cars of every deck count too.
  carpark: {
    start: [22, 26, 28],
    l0: [22, 26, 28],
    'ramp-1': [22, 26, 28],
    l1: [22, 26, 28],
    'ramp-2': [22, 26, 28],
    l2: [22, 26, 28],
    'ramp-down-2': [22, 26, 28],
    'ramp-down-1': [22, 26, 28],
    'way-in': [22, 26, 28],
    'way-out': [22, 26, 28],
  },
};
/** Captures at each of the map's `reviewPoses` (floors of a car park, places along a street). */
const poseShots: Shot[] = ['chase', 'driver', 'overhead-inset'];
// Widest driver looks (positive yaw = left) at the default seat: the main pass is gated there too.
const looks = [{ yawRad: 1.92, pitchRad: 0 }, { yawRad: -1.92, pitchRad: 0 }, { yawRad: -2.8, pitchRad: -0.09 }];

test.skip(!environment || !candidate || !outputRoot,
  'Runs only through npm run assets:review -- --environment <id> --candidate <root> --out <dir>');

test(`${environment} environment candidate review @assets`, async ({ page, browser }) => {
  test.setTimeout(240000);
  await page.setViewportSize({ width: 1280, height: 720 });
  const id = environment!;
  const output = join(resolve(outputRoot!), id);
  mkdirSync(output, { recursive: true });
  const bytes = readFileSync(join(resolve(candidate!), 'public', 'assets', 'environments', `${id}.glb`));
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  let served = 0;
  await page.route(`**/assets/environments/${id}.glb`, async (route) => {
    served++;
    await route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: bytes });
  });
  const reviewPoses = mapLayouts[id as EnvironmentId]?.reviewPoses ?? [];
  const measuredAt = actorsAtS[id] ?? 0, picturesAt = picturesAtS[id] ?? measuredAt;
  const openAt = (vehicle: string, atS: number, pose = '', beforeRetry = () => {}) =>
    openCapture(page, `/tests/browser/fixtures/phase-8.html?vehicle=${vehicle}&environment=${id}` +
      `&time=daytime&actorsAtS=${atS}${pose}`, { beforeRetry });
  const drawCalls: Record<string, { frames: number[]; looks: number[]; chase: number; maxMain: number;
    poses: Record<string, { frames: number[]; chase: number; maxMain: number }>;
    busiest: Record<string, { atS: number; looks: number[]; chase: number }[]>;
    actorsVisible: number | null; renderer: string | null }> = {};
  const captures: { vehicle: string; pose?: string; shot: string; file: string; sha256: string }[] = [];
  for (const vehicle of vehicles) {
    served = 0;
    expect(await openAt(vehicle, picturesAt, picturesPose[id] ?? '', () => { served = 0; })).toBe('ready');
    expect(served, 'candidate environment bytes served once').toBe(1);
    for (const shot of shots) {
      await page.evaluate((value) => window.phase8Capture.setShot(value), shot);
      const file = `${vehicle}-${shot}.png`;
      const screenshot = await page.screenshot({ path: join(output, file) });
      captures.push({ vehicle, shot, file, sha256: hash(screenshot) });
    }
    if (measuredAt !== picturesAt) expect(await openAt(vehicle, measuredAt)).toBe('ready');
    const report = await page.evaluate(() => window.phase8Capture.report());
    expect(report.actorsVisible, `${vehicle} ambient actors on screen`).toBeGreaterThanOrEqual(1);
    const frames = report.frames.map((frame) => frame.find((pass) => pass.name === 'main')!.calls);
    const lookCalls: number[] = [];
    for (const look of looks) {
      const { main } = await page.evaluate((pose) => window.phase8Capture.setDriverPose(pose),
        { foreAftM: 0, heightM: 0, ...look });
      lookCalls.push(main.calls);
    }
    const chase = (await page.evaluate(() => window.phase8Capture.measureMain('chase'))).calls;
    for (const calls of [...frames, ...lookCalls, chase]) {
      expect(calls, `${vehicle} sandbox main-pass calls`).toBeGreaterThan(0);
      expect(calls, `${vehicle} sandbox main-pass calls`).toBeLessThanOrEqual(100);
    }
    const poses: Record<string, { frames: number[]; chase: number; maxMain: number }> = {};
    for (const pose of reviewPoses) {
      // The car settles at the pose (parking brake, P) on its floor or mid-ramp.
      expect(await openAt(vehicle, picturesAt, `&pose=${pose.id}`)).toBe('ready');
      for (const shot of poseShots) {
        await page.evaluate((value) => window.phase8Capture.setShot(value), shot);
        const file = `${vehicle}-${pose.id}-${shot}.png`;
        const screenshot = await page.screenshot({ path: join(output, file) });
        captures.push({ vehicle, pose: pose.id, shot, file, sha256: hash(screenshot) });
      }
      if (measuredAt !== picturesAt) expect(await openAt(vehicle, measuredAt, `&pose=${pose.id}`)).toBe('ready');
      const at = await page.evaluate(() => window.phase8Capture.report());
      expect(at.positionM[0], `${vehicle} ${pose.id} x`).toBeCloseTo(pose.x, 3);
      expect(at.positionM[2], `${vehicle} ${pose.id} z`).toBeCloseTo(pose.z, 3);
      expect(Math.abs(at.positionM[1] - profiles[vehicle].centerOfMassHeightM - pose.y),
        `${vehicle} ${pose.id} on its floor`).toBeLessThan(0.05);
      const poseFrames = at.frames.map((frame) => frame.find((pass) => pass.name === 'main')!.calls);
      const poseChase = (await page.evaluate(() => window.phase8Capture.measureMain('chase'))).calls;
      for (const calls of [...poseFrames, poseChase]) {
        expect(calls, `${vehicle} ${pose.id} main-pass calls`).toBeGreaterThan(0);
        expect(calls, `${vehicle} ${pose.id} main-pass calls`).toBeLessThanOrEqual(100);
      }
      poses[pose.id] = { frames: poseFrames, chase: poseChase, maxMain: Math.max(...poseFrames, poseChase) };
    }
    const busiest: Record<string, { atS: number; looks: number[]; chase: number }[]> = {};
    for (const [poseId, times] of Object.entries(busiestAtS[id] ?? {})) {
      expect(await openCapture(page, `/tests/browser/fixtures/phase-8.html?vehicle=${vehicle}&environment=${id}` +
        `&time=night&rain=storm&actorsAtS=0&pose=${poseId}`)).toBe('ready');
      await page.evaluate(() => window.phase8Capture.stepRain(1.5, true));
      busiest[poseId] = [];
      for (const atS of times) {
        const measured = await page.evaluate(([toS, views]) => {
          window.phase8Capture.stepActors(toS);
          return {
            looks: views.map((look) =>
              window.phase8Capture.setDriverPose({ foreAftM: 0, heightM: 0, ...look }).main.calls),
            chase: window.phase8Capture.measureMain('chase').calls,
          };
        }, [atS, [{ yawRad: 0, pitchRad: 0 }, ...looks]] as const);
        for (const calls of [...measured.looks, measured.chase]) {
          expect(calls, `${vehicle} ${poseId} main-pass calls at ${atS} s`).toBeGreaterThan(0);
          expect(calls, `${vehicle} ${poseId} main-pass calls at ${atS} s`).toBeLessThanOrEqual(100);
        }
        busiest[poseId].push({ atS, ...measured });
      }
    }
    const maxMain = Math.max(...frames, ...lookCalls, chase, ...Object.values(poses).map((p) => p.maxMain),
      ...Object.values(busiest).flat().flatMap((at) => [...at.looks, at.chase]));
    drawCalls[vehicle] = { frames, looks: lookCalls, chase, maxMain, poses, busiest, actorsVisible: report.actorsVisible,
      renderer: report.renderer };
  }
  expect(errors).toEqual([]);
  const metrics = { environment: id, sha256: hash(bytes), bytes: bytes.length, visualApproval: 'pending',
    browser: browser.version(), actorsAtS: measuredAt, picturesAtS: picturesAt, drawCalls, captures };
  writeFileSync(join(output, 'metrics.json'), JSON.stringify(metrics, null, 2) + '\n');
  writeFileSync(join(output, 'review.html'), `<!doctype html><meta charset="utf-8">
<title>${id} environment review</title>
<style>body{font:16px sans-serif;background:#19161d;color:#eee;margin:24px}section{display:flex;gap:12px}figure{width:49%;margin:0}img{width:100%}pre{white-space:pre-wrap}h2{color:#c698d9}a{color:#c698d9}</style>
<p><a href="../index.html">All maps</a></p>
<h1>${id}: candidate environment</h1>
<p>GLB sha256 <code>${metrics.sha256}</code>, ${bytes.length} bytes. Actual runtime renders at 1280x720 with the
map's props and its free-drive ambient actors stepped to ${metrics.picturesAtS} s, measured at ${metrics.actorsAtS} s. Sandbox main-pass draw calls (worst
driver or chase view${reviewPoses.length ? ', every review pose included' : ''}${busiestAtS[id] ? ', also at its busiest moments in a storm at night' : ''}): sedan ${drawCalls.sedan!.maxMain}, CUV ${drawCalls.cuv!.maxMain} (gate 100). Developer visual approval pending.</p>
${shots.map((shot) => `<h2>${shot}</h2><section>${vehicles.map((vehicle) =>
    `<figure><figcaption>${vehicle}</figcaption><img src="${vehicle}-${shot}.png" alt="${vehicle} ${shot}"></figure>`).join('')}</section>`).join('')}
${reviewPoses.length ? `<h2>Captures at the review poses</h2><p>The car settled (P, parking brake) at each review
pose; overhead-inset is the in-game overhead inset at full size.</p>` : ''}
${reviewPoses.map((pose) => poseShots.map((shot) => `<h2>${pose.id}: ${shot}</h2><section>${vehicles.map((vehicle) =>
    `<figure><figcaption>${vehicle}</figcaption><img src="${vehicle}-${pose.id}-${shot}.png" alt="${vehicle} ${pose.id} ${shot}"></figure>`).join('')}</section>`).join('')).join('')}
<pre>${escape(JSON.stringify(metrics, null, 2))}</pre>`);
});
