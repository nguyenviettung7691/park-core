import { expect, test } from '@playwright/test';
import { scenarios } from '../../src/lessons/scenarios';
import { STAGE_IDS } from '../../src/lessons/stage-ids';
import { vi } from '../../src/messages';
import { choose, closeSettings, enterLessonMenu, openSettings } from '../ui-journey';
import type {} from './fixtures/phase-8';
import { openCapture } from './capture-page';

test.use({ viewport: { width: 1280, height: 720 } });

for (const vehicle of ['sedan', 'cuv']) {
  for (const environment of ['garage', 'roadside', 'alley', 'two-way', 'park', 'carpark']) {
    test(`${vehicle}-${environment} original assets render within per-pass budgets`, async ({ page }, info) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      expect(await openCapture(page, `/tests/browser/fixtures/phase-8.html?vehicle=${vehicle}&environment=${environment}`)).toBe('ready');
      const report = await page.evaluate(() => window.phase8Capture.report());
      for (const frame of report.frames) {
        expect(frame.find((pass) => pass.name === 'main')!.calls).toBeLessThanOrEqual(100);
        expect(frame.find((pass) => pass.name === 'main')!.calls).toBeGreaterThan(0);
      }
      expect(report.frames[0].filter((pass) => pass.name.startsWith('mirror'))).toHaveLength(3);
      expect(report.frames[1].filter((pass) => pass.name.startsWith('mirror'))).toHaveLength(0);
      expect(report.frames[2].filter((pass) => pass.name.startsWith('mirror'))).toHaveLength(3);
      if (environment === 'garage') {
        expect(report.passes.find((pass) => pass.name === 'main')!.ceilingVisible).toBe(true);
        expect(report.passes.find((pass) => pass.name === 'overhead')!.ceilingVisible).toBe(false);
      }
      await info.attach('asset-report', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
      for (const shot of ['front', 'rear', 'driver', 'overhead', 'environment', 'props'] as const) {
        await page.evaluate((value) => window.phase8Capture.setShot(value), shot);
        await page.screenshot({ path: info.outputPath(`${vehicle}-${environment}-${shot}.png`) });
      }
      expect(errors).toEqual([]);
    });
  }
}

for (const stage of STAGE_IDS) {
  test(`stage ${stage} parked cars align with the rendered lesson`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const environment = scenarios[stage].environmentId;
    expect(await openCapture(page, `/tests/browser/fixtures/phase-8.html?vehicle=cuv&environment=${environment}&stage=${stage}`)).toBe('ready');
    const report = await page.evaluate(() => window.phase8Capture.report());
    // The fixture reports one entry per scenario obstacle it renders; map props are not counted.
    const stops = scenarios[stage].obstacles.filter(({ kind }) => kind === 'wheel-stop').length;
    expect(report.parkedTriangles).toHaveLength(scenarios[stage].obstacles.length - stops);
    for (const count of report.parkedTriangles) expect(count).toBeLessThanOrEqual(4000);
    expect(report.wheelStopTriangles).toHaveLength(stops);
    for (const count of report.wheelStopTriangles) expect(count).toBeGreaterThan(0);
    for (const frame of report.frames) {
      expect(frame.find((pass) => pass.name === 'main')!.calls).toBeLessThanOrEqual(140);
    }
    await info.attach('lesson-asset-report', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
    await page.evaluate(() => window.phase8Capture.setShot('environment'));
    await page.screenshot({ path: info.outputPath(`stage-${stage}-parked-cars.png`) });
    expect(errors).toEqual([]);
  });
}

for (const stage of [1, 2, 6] as const) {
  for (const vehicle of ['sedan', 'cuv']) {
    test(`stage ${stage} ${vehicle} rests its tyres against the garage wheel stop`, async ({ page }, info) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      expect(await openCapture(page, `/tests/browser/fixtures/phase-8.html?vehicle=${vehicle}&environment=garage&stage=${stage}&pose=stop-touch`)).toBe('ready');
      const report = await page.evaluate(() => window.phase8Capture.report());
      const leading = stage === 1 ? report.wheelEdges.slice(0, 2) : report.wheelEdges.slice(2);
      const stopId = scenarios[stage].obstacles.find(({ kind }) => kind === 'wheel-stop')!.id;
      expect(leading).toEqual([`${stopId}:touching`, `${stopId}:touching`]);
      for (const frame of report.frames) {
        expect(frame.find((pass) => pass.name === 'main')!.calls).toBeLessThanOrEqual(140);
      }
      // Review captures for the garage wheel stops, written to the test's output folder.
      for (const shot of ['chase', 'overhead', 'driver-neutral', 'stop-closeup'] as const) {
        await page.evaluate((value) => window.phase8Capture.setShot(value), shot);
        await page.screenshot({ path: info.outputPath(`stage-${stage}-${vehicle}-${shot}.png`) });
      }
      expect(errors).toEqual([]);
    });
  }
}

for (const vehicle of ['sedan', 'cuv']) {
  test(`${vehicle} side-touches the 0.11 m roadside curb with its right tyres`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    expect(await openCapture(page, `/tests/browser/fixtures/phase-8.html?vehicle=${vehicle}&environment=roadside&pose=curb-touch`)).toBe('ready');
    const report = await page.evaluate(() => window.phase8Capture.report());
    expect([report.wheelEdges[1], report.wheelEdges[3]])
      .toEqual(['roadside-curb-right:touching', 'roadside-curb-right:touching']);
    expect([report.wheelEdges[0], report.wheelEdges[2]]).toEqual(['-:none', '-:none']);
    // Review captures for the roadside curb, written to the test's output folder.
    for (const shot of ['chase', 'driver-neutral', 'driver-right', 'curb-closeup'] as const) {
      await page.evaluate((value) => window.phase8Capture.setShot(value), shot);
      await page.screenshot({ path: info.outputPath(`roadside-curb-${vehicle}-${shot}.png`) });
    }
    expect(errors).toEqual([]);
  });
}

const mirrorShot = { left: 'mirror-left', right: 'mirror-right', rear: 'mirror-rear' } as const;

for (const stage of STAGE_IDS) {
  test(`stage ${stage} scripted actors render within the lesson budget at the check moment`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const scenario = scenarios[stage];
    // Triggers forced at 0: the check moment + 1 s is the latest entry's delay + 1 s.
    const actorsAtS = Math.max(...scenario.actors.map((entry) => entry.delayS)) + 1;
    expect(await openCapture(page, `/tests/browser/fixtures/phase-8.html?vehicle=cuv&environment=${scenario.environmentId}` +
      `&stage=${stage}&actorsAtS=${actorsAtS}`)).toBe('ready');
    const report = await page.evaluate(() => window.phase8Capture.report());
    expect(report.actorsVisible).toBeGreaterThanOrEqual(1);
    expect(report.actorsVisible).toBeLessThanOrEqual(2);
    expect(report.actorsMaxVisible).toBeLessThanOrEqual(2);
    for (const frame of report.frames) {
      expect(frame.find((pass) => pass.name === 'main')!.calls).toBeLessThanOrEqual(140);
    }
    await info.attach('lesson-actors-report', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
    // The overhead shows every actor, including ones still outside the mirror frusta.
    const shots = ['driver-neutral', ...new Set(scenario.actors.map((entry) => mirrorShot[entry.side])),
      'overhead'] as const;
    for (const shot of shots) {
      await page.evaluate((value) => window.phase8Capture.setShot(value), shot);
      await info.attach(`stage-${stage}-actors-${shot}.png`, { body: await page.screenshot(), contentType: 'image/png' });
    }
    expect(errors).toEqual([]);
  });
}

// Busiest ambient moments: five actors (two cars, three walkers) on the one-way street at 32 s,
// five in the basement at 162 s (its cars wait there: the learner stands in the south aisle), four on
// the two-way street at 52 s, four in the park at 72 s (a car and three walkers), three in the alley at 70 s
// and five in the car park at 32 s (two cars, and a walker on each deck).
for (const [environment, actorsAtS, busiest, pose = ''] of [['garage', 162, 5, '&pose=south-aisle'], ['roadside', 32, 5],
  ['alley', 70, 3], ['two-way', 52, 4], ['park', 72, 4], ['carpark', 32, 5]] as const) {
  test(`${environment} ambient actors stay within the sandbox budget`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    expect(await openCapture(page, `/tests/browser/fixtures/phase-8.html?vehicle=cuv&environment=${environment}&actorsAtS=${actorsAtS}${pose}`)).toBe('ready');
    const report = await page.evaluate(() => window.phase8Capture.report());
    expect(report.actorsVisible).toBe(busiest);
    expect(report.actorsMaxVisible).toBeLessThanOrEqual(
      environment === 'roadside' || environment === 'garage' || environment === 'carpark' ? 5 : environment === 'two-way' || environment === 'park' ? 4 : 3);
    for (const frame of report.frames) {
      expect(frame.find((pass) => pass.name === 'main')!.calls).toBeLessThanOrEqual(100);
    }
    await info.attach('ambient-actors-report', { body: JSON.stringify(report, null, 2), contentType: 'application/json' });
    for (const shot of ['driver-neutral', 'environment'] as const) {
      await page.evaluate((value) => window.phase8Capture.setShot(value), shot);
      await info.attach(`${environment}-ambient-${shot}.png`, { body: await page.screenshot(), contentType: 'image/png' });
    }
    expect(errors).toEqual([]);
  });
}

// The most main-pass calls found in free drive on the maps with traffic, with the chase camera.
// The street: the learner stopped across both lanes at its north end, night storm, traffic queued
// behind (five actors from 86 to 94 s) and the camera turned back at it. The lit learner lamps make it
// 96 calls and a picked mirror 97. The basement by day, as rain never falls there: 79 calls at the
// start, 93 in the south aisle and 88 on the top lane with the cars held up, and 92 when the learner
// drives up across the south aisle as they come through. The alley in a night storm: 73 calls in the
// cross lane as the car and two walkers come up behind. The two-way street and the park: 84 calls each,
// from the west end down the whole road with five actors out. The car park: 97 calls on L1
// and 98 on the roof, both looking south-west; 82 at the start, by day, with the camera turned to the north-east.
const busiestPlaces = [
  { environment: 'roadside', pose: 'north-end', conditions: '&time=night&rain=storm', atS: 88, yawRad: -2.8, actors: 5 },
  { environment: 'garage', pose: 'spawn', conditions: '&time=daytime', atS: 160, yawRad: 0, actors: 4 },
  { environment: 'garage', pose: 'south-aisle', conditions: '&time=daytime', atS: 161, yawRad: -1.92, actors: 5 },
  { environment: 'garage', pose: 'top-lane', conditions: '&time=daytime', atS: 161, yawRad: -1.92, actors: 4 },
  { environment: 'garage', pose: 'aisle-queue', conditions: '&time=daytime', atS: 281, yawRad: 0, actors: 5 },
  { environment: 'alley', pose: 'cross-lane-peak', conditions: '&time=night&rain=storm', atS: 74, yawRad: 0, actors: 3 },
  { environment: 'two-way', pose: 'west-peak', conditions: '&time=night&rain=storm', atS: 52, yawRad: 0, actors: 5 },
  { environment: 'park', pose: 'west-peak', conditions: '&time=night&rain=storm', atS: 60, yawRad: 0, actors: 5 },
  { environment: 'carpark', pose: 'start', conditions: '&time=daytime', atS: 28, yawRad: Math.PI / 4, actors: 5 },
  { environment: 'carpark', pose: 'l1-peak', conditions: '&time=night&rain=storm', atS: 24, yawRad: 0, actors: 5 },
  { environment: 'carpark', pose: 'roof-peak', conditions: '&time=night&rain=storm', atS: 24, yawRad: 0, actors: 5 },
] as const;
for (const { environment, pose, conditions, atS, yawRad, actors } of busiestPlaces) for (const vehicle of ['sedan', 'cuv']) {
  test(`${vehicle} with every lamp lit before the traffic at the ${environment} ${pose} stays within the sandbox budget`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    expect(await openCapture(page, `/tests/browser/fixtures/phase-8.html?vehicle=${vehicle}&environment=${environment}` +
      `${conditions}&actorsAtS=${atS}&pose=${pose}`)).toBe('ready');
    const { nodes, plain, lit } = await page.evaluate(({ rain, yawRad }) => {
      const capture = window.phase8Capture;
      if (rain) capture.stepRain(1.5, true);
      capture.setDriverPose({ foreAftM: 0, heightM: 0, yawRad, pitchRad: yawRad === -2.8 ? -0.09 : 0 });
      const plain = capture.measureMain('chase').calls;
      capture.setCluster('all-lit');
      const lit = capture.measureMain('chase').calls;
      return { nodes: capture.litNodes(), plain, lit };
    }, { rain: conditions.includes('rain='), yawRad });
    await info.attach('main-pass-calls', { body: JSON.stringify({ plain, lit }), contentType: 'application/json' });
    await page.screenshot({ path: info.outputPath(`${vehicle}-${pose}-all-lit.png`) });
    expect((await page.evaluate(() => window.phase8Capture.report())).actorsVisible).toBe(actors);
    expect(nodes).toEqual(['BrakeLampsLit', 'GearLampR', 'HazardLamp', 'HeadlightLamp', 'IndicatorLeftLamp',
      'IndicatorRightLamp', 'ParkingBrakeLamp', 'RearLampsLit', 'ReverseLampsLit', 'SeatbeltLamp', 'TurnSignalLeftLit',
      'TurnSignalRightLit', 'WiperLamp', 'mirror-highlight']);
    expect(lit, 'the lit lamps are drawn').toBeGreaterThan(plain);
    expect(lit).toBeLessThanOrEqual(100);
    expect(errors).toEqual([]);
  });
}

test('captures the real updated menu and chase view', async ({ page }, info) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/');
  await enterLessonMenu(page);
  await page.screenshot({ path: info.outputPath('app-menu.png') });
  await choose(page, 'vehicle', 'cuv');
  await openSettings(page, 'view');
  await page.locator('#camera-mode').selectOption('chase');
  await page.locator('#overhead-view').check();
  await closeSettings(page);
  await page.locator('#start-stage').click();
  await page.getByRole('button', { name: vi.startDriving, exact: true }).click();
  await expect(page.locator('#simulation')).toBeVisible();
  await page.evaluate(() => new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await page.screenshot({ path: info.outputPath('app-driving.png') });
});
