import { createHash } from 'node:crypto';
import process from 'node:process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { scenarios } from '../../src/lessons/scenarios';
import { MAX_DROPS } from '../../src/render/windshield-drops';
import type { Shot } from './fixtures/phase-8';
import { openCapture } from './capture-page';

// Rain on the cars and their wipers (issue #118). `npm run assets:review -- --vehicle <id>` sets the
// PARK_CORE_REVIEW_* variables; without them the public models are reviewed.
const requested = process.env.PARK_CORE_REVIEW_VEHICLE;
const candidate = process.env.PARK_CORE_REVIEW_CANDIDATE;
const ids = ['sedan', 'cuv'] as const;
const vehicles = requested ? [requested] : ids;

const roadsideShots: Shot[] = ['driver', 'driver-left', 'driver-right', 'chase', 'front', 'rear',
  'mirror-rear', 'mirror-left', 'mirror-right'];
const looks = [{ yawRad: 0, pitchRad: 0 }, { yawRad: 1.92, pitchRad: 0 }, { yawRad: -1.92, pitchRad: 0 },
  { yawRad: -2.8, pitchRad: -0.09 }];
/** Free-drive maps with the most cars, each at its busiest moment for draw calls. */
const callScenes = [
  { name: 'carpark', query: 'environment=carpark&actorsAtS=26', limit: 100 },
  { name: 'two-way', query: 'environment=two-way&actorsAtS=84', limit: 100 },
] as const;

/** The candidate's model when it has one (NPC cars may be the other model), else the public one. */
function modelBytes(id: string) {
  const path = (root: string) => join(root, 'public', 'assets', 'vehicles', `${id}.glb`);
  const wanted = candidate ? path(resolve(candidate)) : null;
  return readFileSync(wanted && existsSync(wanted) ? wanted : path(process.cwd()));
}

for (const vehicle of vehicles) {
  test(`${vehicle} rain and wiper review @assets`, async ({ page }, info) => {
    test.setTimeout(240000);
    await page.setViewportSize({ width: 1280, height: 720 });
    const output = process.env.PARK_CORE_REVIEW_OUTPUT
      ? join(resolve(process.env.PARK_CORE_REVIEW_OUTPUT), `${vehicle}-rain`) : info.outputPath('rain');
    mkdirSync(output, { recursive: true });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    for (const id of ids) {
      await page.route(`**/assets/vehicles/${id}.glb`, (route) =>
        route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: modelBytes(id) }));
    }
    const hasArms = modelBytes(vehicle).includes('WiperArmLeft');
    const open = async (query: string) => {
      expect(await openCapture(page,
        `/tests/browser/fixtures/phase-8.html?vehicle=${vehicle}&rain=storm&${query}`)).toBe('ready');
    };
    const stepRain = (seconds: number, wipers: boolean) => page.evaluate(
      ([s, on]) => window.phase8Capture.stepRain(s, on), [seconds, wipers] as const);
    const files: string[] = [];
    const capture = async (shot: Shot, prefix = '') => {
      await page.evaluate((value) => window.phase8Capture.setShot(value), shot);
      const file = `${prefix}${shot}.png`;
      await page.screenshot({ path: join(output, file) });
      files.push(file);
    };

    await open('environment=roadside');
    const full = await stepRain(12.5, false);
    expect(full.windshieldDrops).toBe(MAX_DROPS);
    expect(full.bodyBeads).toBeGreaterThan(0);
    for (const shot of roadsideShots) await capture(shot);
    const sweeping = await stepRain(0.3, true);
    for (const shot of ['driver', 'front'] as const) await capture(shot, 'sweeping-');
    const wiped = await stepRain(0.7, true);
    await capture('driver', 'wiped-');
    expect(wiped.windshieldDrops).toBeLessThan(MAX_DROPS * 0.5);
    expect(wiped.bodyBeads).toBe(full.bodyBeads);
    if (hasArms) expect(sweeping.armRad).toBeGreaterThan(0.5);
    else expect(sweeping.armRad).toBeNull();

    const calls: Record<string, { limit: number; main: number[] }> = {};
    const measure = async (name: string, limit: number) => {
      // Measured now, not from the page-load report: the learner's car has no drops yet at load.
      const main: number[] = [];
      for (const look of looks) {
        main.push((await page.evaluate((pose) => window.phase8Capture.setDriverPose(pose),
          { foreAftM: 0, heightM: 0, ...look })).main.calls);
      }
      main.push((await page.evaluate(() => window.phase8Capture.measureMain('chase'))).calls);
      calls[name] = { limit, main };
    };
    for (const { name, query, limit } of callScenes) {
      await open(query);
      await stepRain(1, true);
      await measure(name, limit);
      if (name === 'two-way') for (const shot of ['parked-closeup', 'npc-closeup'] as const) await capture(shot);
    }
    for (const stage of [4, 8, 9] as const) {
      const { environmentId, actors } = scenarios[stage];
      const at = Math.max(0, ...actors.map((entry) => entry.delayS)) + 1;
      await open(`environment=${environmentId}&stage=${stage}&actorsAtS=${at}`);
      await stepRain(1, true);
      await measure(`lesson ${stage}`, 140);
    }
    const evidence = { vehicle, visualApproval: 'pending', hasArms,
      sha256: createHash('sha256').update(modelBytes(vehicle)).digest('hex'), full, sweeping, wiped, calls };
    writeFileSync(join(output, 'rain.json'), JSON.stringify(evidence, null, 2) + '\n');
    writeFileSync(join(output, 'review.html'), `<!doctype html><meta charset="utf-8">
<title>${vehicle} rain review</title><style>body{font:16px sans-serif;background:#19161d;color:#eee;margin:24px}</style>
<h1>${vehicle}: rain and wipers in a storm (High)</h1><p>Developer visual approval pending.</p>
${files.map((file) => `<h2>${file}</h2><img width="960" src="${file}" alt="${file}">`).join('\n')}
<pre>${JSON.stringify(evidence, null, 2)}</pre>`);
    await info.attach('rain-review', { path: join(output, 'rain.json'), contentType: 'application/json' });
    // Checked last, so a failed gate still leaves every number on disk.
    for (const [name, { limit, main }] of Object.entries(calls)) {
      expect(Math.max(...main), `${name} main-pass calls ${main.join(', ')}`).toBeLessThanOrEqual(limit);
    }
    expect(errors).toEqual([]);
  });
}
