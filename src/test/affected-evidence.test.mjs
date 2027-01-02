// The proof that a change starts the browser tests that would see it (#225): whatever a spec opens or looks for, its
// file in tests/browser/affected-map.json names that spec. A new spec or a new name in one makes this test fail until
// the map has it.
import { posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readMap, selectTests } from '../../tools/affected-tests.mjs';
import { appSources, browserSpecs, makersOf, whatSpecsOpen } from './browser-evidence.mjs';

const map = readMap(resolve(fileURLToPath(new URL('../..', import.meta.url))));
const opened = whatSpecsOpen();
const matches = (path, globs) => globs.some((glob) => posix.matchesGlob(path, glob));
const known = new Map();
const chosenFor = (path) => {
  if (!known.has(path)) known.set(path, selectTests({ changed: [path], existing: () => true, map }).browser);
  return known.get(path);
};
/** Whether a change to a file starts a spec. */
const starts = (path, spec) => {
  const { mode, specs } = chosenFor(path);
  return mode === 'full' || Boolean(specs?.includes(spec));
};
const missing = (filesOf) => [...opened].flatMap(([spec, found]) =>
  filesOf(found, spec).filter((path) => !starts(path, spec)).map((path) => `${path} does not start ${spec}`));

/** Any page with styles loads all of them: the names that a spec looks for say which it needs. */
const styles = ['src/style.css', 'src/ui/theme.css', 'src/ui/styles/**'];
/**
 * What a fixture page loads only as part of a whole drive, and its specs never look at: they compare pictures, places
 * and draw calls.
 */
const onlyDriven = [
  'src/audio/**', 'src/contact-stop.ts', 'src/haptics/**', 'src/input/**', 'src/lessons/**', 'src/sensors/**',
  'src/world/put-back.ts', 'src/world/weather/hints.ts',
];
/** What the page of a whole drive always loads, but shows only for the specs that ask it to. */
const onlyShown = [
  // The other specs do not practise.
  { files: ['src/bay-practice.ts', 'src/render/practice-target.ts', 'src/world/practice-bays.ts'],
    to: ['bay-practice.spec.ts', 'first-draws.spec.ts'] },
  // The other specs leave the traffic out, so that nothing but what they check changes between two pictures.
  { files: ['src/render/{actors-scene,npc-car,part-instances}.ts', 'src/world/{actors,npc-speed,pedestrian-gap,route-curve}.ts'],
    to: ['environment-review.spec.ts', 'first-draws.spec.ts', 'maps.spec.ts', 'phase-8-assets.spec.ts', 'rain-review.spec.ts'] },
  // The other specs have dry weather, or no weather at all.
  { files: ['src/render/{bead-layout,bead-mesh,car-rain,rain-scene,weather-scene,windshield-drops}.ts'],
    to: ['bay-practice.spec.ts', 'car-shadows.spec.ts', 'environment-review.spec.ts', 'first-draws.spec.ts', 'lamp-light.spec.ts',
      'phase-8-assets.spec.ts', 'rain-review.spec.ts', 'reversing-camera.spec.ts', 'surround-camera.spec.ts'] },
];
const isShown = (spec, path) => onlyShown.every(({ files, to }) => to.includes(spec) || !matches(path, files));

/** Names that say where a test is, not what it checks: a drive is on, a lesson is chosen and started. */
const whereabouts = /^(hud|vi\.startStage|data-stage-id=\d)$/;

/**
 * Specs that go through a screen without being the ones that check it.
 * lesson-completion.spec.ts drives all nine lessons in each car, 20 minutes on GitHub: for a change to a screen,
 * phase-6 (results, history), phase-7 (setting up a wheel) and lesson-pad (a whole lesson) do it in three.
 * capture-page.spec.ts tests a helper of the tests, on whichever page.
 */
const goesThrough = {
  'lesson-completion.spec.ts': ['src/ui/**'],
  'capture-page.spec.ts': ['src/**'],
};
const looksAt = (spec, path) => !matches(path, goesThrough[spec] ?? []);

describe('the map of the affected browser tests', () => {
  it('starts each spec for the modules on its fixture pages', () => {
    expect(missing(({ loads, withDrive }, spec) => [...loads].filter((path) => looksAt(spec, path) && isShown(spec, path)
      && !matches(path, styles) && !(withDrive.has(path) && matches(path, onlyDriven))))).toEqual([]);
  });

  it('starts each spec that opens the app for what every screen and every drive goes through', () => {
    const shared = map.entries.filter(({ everyScreen }) => everyScreen).flatMap(({ paths }) => paths);
    expect(shared).toEqual(expect.arrayContaining(['src/main.ts', 'src/app.ts', 'src/render/preview.ts']));
    const files = appSources.filter((path) => matches(path, shared));
    expect(missing(({ opensApp }) => (opensApp ? files : []))).toEqual([]);
  });

  it('starts each spec for the modules it uses itself', () => {
    expect(missing(({ uses }) => [...uses])).toEqual([]);
  });

  it('starts each spec for the files that make what it looks for on the screen', () => {
    expect([...opened].flatMap(([spec, { looksFor }]) => [...looksFor].filter((name) => !whereabouts.test(name))
      .flatMap((name) => makersOf(name).filter((path) => looksAt(spec, path) && !starts(path, spec))
        .map((path) => `${path} does not start ${spec}, which looks for ${name}`)))).toEqual([]);
  });

  it('starts each spec for its helpers and fixture pages', () => {
    expect(missing(({ helpers }) => [...helpers])).toEqual([]);
  });

  it('knows every file of the app, or its changes would start every browser test', () => {
    // These three are used everywhere. affected-tests.mjs looks at what changed in them.
    expect(appSources.filter((path) => chosenFor(path).mode === 'full'))
      .toEqual(['src/contracts.ts', 'src/messages.ts', 'src/runtime-types.ts']);
  });

  it('starts at most a third of the specs for a menu panel, the driving panels or the settings', () => {
    const files = [
      'main-menu.ts', 'lesson-path.ts', 'vehicle-panel.ts', 'free-drive-panel.ts', 'session-prepare.ts', 'history-popup.ts', 'help-popup.ts',
      'info-popup.ts', 'calibration.ts', 'hud.ts', 'quick-settings.ts', 'settings-popup.ts', 'view-settings.ts',
      'styles/main-menu.css', 'styles/menu-panels.css', 'styles/menu-info.css', 'styles/briefing.css', 'styles/history.css',
      'styles/calibration.css', 'styles/hud.css', 'styles/sensors.css', 'styles/quick-settings.css', 'styles/settings.css',
    ].map((name) => `src/ui/${name}`);
    expect(files.filter((path) => !appSources.includes(path))).toEqual([]);
    expect(files.map((path) => [path, chosenFor(path).specs?.length ?? Infinity])
      .filter(([, specs]) => specs > browserSpecs.length / 3)).toEqual([]);
  });

  it('finds what the specs open at all', () => {
    // Each kind of evidence once, so that a change to how the tests are written cannot empty the proof unseen.
    expect([...opened].filter(([, { opensApp }]) => opensApp).map(([spec]) => spec))
      .toEqual(expect.arrayContaining(['driver-view.spec.ts', 'lesson-completion.spec.ts', 'shell.spec.ts']));
    expect(opened.get('lamp-light.spec.ts').opensApp).toBe(false);
    expect([...opened.get('lamp-light.spec.ts').loads]).toContain('src/render/lamp-light.ts');
    expect([...opened.get('rain-review.spec.ts').uses]).toContain('src/render/windshield-drops.ts');
    expect([...opened.get('settings.spec.ts').helpers]).toContain('tests/browser/drive-keys.ts');
    expect([...opened.get('main-menu.spec.ts').looksFor]).toContain('update-progress');
    expect(makersOf('update-progress')).toEqual(['src/ui/offline-status.ts', 'src/ui/styles/main-menu.css']);
    expect(makersOf('vi.historyEmpty')).toEqual(['src/ui/history-popup.ts']);
    expect(makersOf('data-lamp=wipers')).toEqual(expect.arrayContaining(['src/ui/hud.ts', 'src/ui/styles/hud.css']));
  });
});
