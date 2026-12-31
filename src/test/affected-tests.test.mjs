import { spawnSync } from 'node:child_process';
import { globSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  changedFiles, chosenJobs, commands, narrowChanges, normalizePaths, readMap, resolveBase, selectTests, specsForTexts,
} from '../../tools/affected-tests.mjs';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const map = readMap(root);
const exists = () => true;
const select = (changed, existing = exists, narrowed = undefined) => selectTests({ changed, existing, map, narrowed });
const browserSpecs = readdirSync(join(root, 'tests/browser')).filter((name) => name.endsWith('.spec.ts'));

describe('affected test selection', () => {
  it('docs-only change selects smoke and no unit tests', () => {
    expect(select(['docs/x.md', 'README.md', '.github/workflows/pages.yml', 'LICENSE']))
      .toEqual({ unit: 'none', browser: { mode: 'smoke' } });
  });

  it('src/world change selects mapped specs and changed units', () => {
    const selection = select(['src/world/actors.ts']);
    expect(selection.unit).toBe('changed');
    expect(selection.browser.mode).toBe('selected');
    expect(selection.browser.specs).toEqual(expect.arrayContaining(['maps.spec.ts', 'npc-headlights.spec.ts', 'steering-cues.spec.ts']));
    expect(selection.browser.reasons['maps.spec.ts']).toContain('src/world/actors.ts');
  });

  it('an unknown src file selects full, whatever else changed', () => {
    const selection = select(['src/world/actors.ts', 'src/a-new-module.ts']);
    expect(selection.browser).toEqual({ mode: 'full', reasons: ['src/a-new-module.ts'] });
    expect(selection.unit).toBe('changed');
  });

  it('a file that every screen goes through selects every spec that opens the app (#225)', () => {
    const { specs } = select(['src/app.ts']).browser;
    expect(specs).toEqual([...map.groups.app].sort());
    expect(specs).not.toContain('car-shadows.spec.ts');
  });

  it('a unit test selects no browser spec (#225)', () => {
    expect(select(['src/app.test.ts', 'src/world/actors.sweep.test.ts', 'src/world/sweep-test-utils.ts']))
      .toEqual({ unit: 'changed', browser: { mode: 'smoke' } });
  });

  it('takes the narrowed choice instead of the one of the map (#225)', () => {
    const narrowed = new Map([
      ['src/runtime-types.ts', { specs: [], note: 'only types or comments' }],
      ['src/messages.ts', { specs: ['main-menu.spec.ts'], note: '1 text' }],
    ]);
    expect(select(['src/runtime-types.ts'], exists, narrowed).browser).toEqual({ mode: 'smoke' });
    expect(select(['src/runtime-types.ts', 'src/messages.ts'], exists, narrowed).browser).toEqual({
      mode: 'selected', specs: ['main-menu.spec.ts'], reasons: { 'main-menu.spec.ts': ['src/messages.ts: 1 text'] },
    });
    expect(select(['src/runtime-types.ts']).browser.mode).toBe('full');
  });

  it('root html and configs select full', () => {
    for (const path of ['index.html', 'vite.config.ts', 'playwright.config.ts', 'package.json']) {
      const selection = select([path]);
      expect(selection.browser.mode, path).toBe('full');
      expect(selection.unit, path).toBe('full');
    }
  });

  it('test helper selects full', () => {
    expect(select(['tests/ui-journey.ts']).browser.mode).toBe('full');
    expect(select(['tests/browser/lesson-driver.ts']).browser.mode).toBe('full');
    expect(select(['tests/browser/fixtures/free-drive-loop.ts']).browser.mode).toBe('full');
  });

  it('a fixture page selects the specs that open it (#225)', () => {
    expect(select(['tests/browser/fixtures/first-draws.html']).browser.specs).toEqual(['first-draws.spec.ts']);
  });

  it('changed spec selects itself', () => {
    const selection = select(['tests/browser/weather.spec.ts']);
    expect(selection.browser).toEqual({
      mode: 'selected', specs: ['weather.spec.ts'], reasons: { 'weather.spec.ts': ['tests/browser/weather.spec.ts'] },
    });
    expect(selection.unit).toBe('full');
  });

  it('deleted spec is not selected', () => {
    expect(select(['tests/browser/weather.spec.ts'], () => false).browser).toEqual({ mode: 'smoke' });
  });

  it('deleted unmapped src file selects full', () => {
    expect(select(['src/old-module.ts'], () => false).browser.mode).toBe('full');
  });

  it('public/assets change runs full unit tests and the asset specs', () => {
    const selection = select(['public/assets/vehicles/sedan.glb']);
    expect(selection.unit).toBe('full');
    expect(selection.browser.specs).toEqual(expect.arrayContaining(['asset-review.spec.ts', 'phase-8-assets.spec.ts']));
  });

  it('editing the selector itself selects no browser specs', () => {
    expect(select(['tools/affected-tests.mjs', 'tests/browser/affected-map.json', 'src/test/affected-tests.test.mjs']))
      .toEqual({ unit: 'full', browser: { mode: 'smoke' } });
  });

  it('normalizes CRLF and backslashes', () => {
    expect(normalizePaths(['src\\world\\a.ts\r', '', '  ', 'src/world/a.ts'])).toEqual(['src/world/a.ts']);
  });
});

describe('affected map guard', () => {
  const mapped = new Set(map.entries.flatMap((entry) => entry.specs));

  it('every browser spec is reachable from the map', () => {
    expect(browserSpecs.filter((spec) => !mapped.has(spec))).toEqual([]);
  });

  it('every mapped spec file exists', () => {
    expect([...mapped].filter((spec) => !browserSpecs.includes(spec))).toEqual([]);
  });

  it('src/test helpers that browser tests import never select only smoke', () => {
    const sources = globSync('tests/**/*.ts', { cwd: root }).map((file) => readFileSync(join(root, file), 'utf8'));
    const helpers = new Set(sources.flatMap((text) =>
      [...text.matchAll(/from '(?:\.\.\/)+src\/test\/([\w-]+)'/g)].map((match) => `src/test/${match[1]}.ts`)));
    expect(helpers.size).toBeGreaterThan(0);
    for (const helper of helpers) expect(select([helper]).browser.mode, helper).not.toBe('smoke');
  });

  it('every map glob matches an existing file', () => {
    const globs = [...map.ignore, ...map.noSpecs, ...map.entries.flatMap((entry) => entry.paths)]
      // Each name of a {list, of, names} on its own, or a deleted file would stay in the map unseen.
      .flatMap((glob) => {
        const [, before, names, after] = /^(.*)\{(.*)\}(.*)$/.exec(glob) ?? [];
        return names ? names.split(',').map((name) => before + name + after) : [glob];
      });
    expect(globs.filter((glob) => globSync(glob, { cwd: root }).length === 0)).toEqual([]);
  });

  it('no spec name ends another, as Playwright would run both', () => {
    expect(browserSpecs.filter((spec) => browserSpecs.some((other) => other !== spec && other.endsWith(spec)))).toEqual([]);
  });
});

describe('changed texts (#225)', () => {
  const sources = new Map([
    ['src/ui/history-popup.ts', 'vi.historyEmpty; vi.shared'],
    ['src/ui/session-popups.ts', 'vi.shared'],
    ['src/ui/screens.ts', 'vi.everywhere'],
  ]);
  const specs = new Map([
    ['a.spec.ts', `getByRole('button', { name: 'Tiếp tục lái' })`],
    ['b.spec.ts', 'getByText(vi.historyEmpty)'],
    ['c.spec.ts', `getByRole('heading', { name: /chưa đạt/i })`],
  ]);
  const choose = (key, ...wordings) => specsForTexts({ texts: [{ key, wordings }], map, sources, specs });
  const specsOf = (path) => select([path]).browser.specs;

  it('start the specs that check whether texts fit, and those of the screens with the text', () => {
    expect(choose('shared', 'xyz')).toEqual([...new Set([
      ...map.groups.texts, ...specsOf('src/ui/history-popup.ts'), ...specsOf('src/ui/session-popups.ts')])].sort());
  });

  it('start the specs that look for the text by its key, its old words or its new ones', () => {
    expect(choose('historyEmpty', 'xyz')).toContain('b.spec.ts');
    expect(choose('shared', "'Tiếp tục lái'", "'Lái tiếp'")).toContain('a.spec.ts');
    expect(choose('shared', "'Lượt lái'", "'Lượt lái chưa đạt'")).toContain('c.spec.ts');
    expect(choose('shared', "'lái'")).not.toContain('a.spec.ts');
    expect(choose('shared', 'xyz')).not.toContain('a.spec.ts');
  });

  it('of a file that every screen goes through do not start every screen', () => {
    expect(choose('everywhere', 'xyz')).toEqual([...map.groups.texts].sort());
  });

  it('that no source file names start everything', () => {
    expect(choose('built', 'xyz')).toBeNull();
  });
});

/** A fake git: `responses` maps the joined args to { status, stdout }; anything else fails. */
function fakeGit(responses) {
  const calls = [];
  const git = (args) => {
    calls.push(args.join(' '));
    return responses[args.join(' ')] ?? { status: 1, stdout: '' };
  };
  return { git, calls };
}
const ok = (stdout = '') => ({ status: 0, stdout });
const VITEST = 'node_modules/vitest/vitest.mjs';
const PLAYWRIGHT = 'node_modules/@playwright/test/cli.js';

describe('narrowed changes (#225)', () => {
  const now = (path) => readFileSync(join(root, path), 'utf8');
  /** The narrowed choice for a file that was as `before` makes it. */
  const narrow = async (path, before) => {
    const { git } = fakeGit({ 'merge-base BASE HEAD': ok('abc\n'), [`show abc:${path}`]: before === null ? undefined : ok(before(now(path))) });
    return (await narrowChanges({ git, root, base: 'BASE', changed: [path], map })).get(path);
  };

  it('of types and comments start nothing', async () => {
    expect(await narrow('src/runtime-types.ts', (text) => `${text}\n/** Old. */\nexport interface Gone { a: string }\n`))
      .toEqual({ specs: [], note: 'only types or comments' });
    expect(await narrow('src/runtime-types.ts', (text) => `${text}\nexport const gone = 1;\n`)).toBeUndefined();
  });

  it('of one text start the specs of its screen', async () => {
    const changed = await narrow('src/messages.ts', (text) => text.replace(/ {2}historyEmpty: .*/, "  historyEmpty: 'Trống',"));
    expect(changed.note).toBe('1 text');
    expect(changed.specs).toEqual(expect.arrayContaining(['main-menu.spec.ts', 'phase-6.spec.ts']));
    expect(changed.specs.length).toBeLessThan(browserSpecs.length / 3);
  });

  it('leave the choice to the map for new files and for other changes to the texts', async () => {
    expect(await narrow('src/messages.ts', null)).toBeUndefined();
    expect(await narrow('src/messages.ts', (text) => `${text}\nexport const gone = 1;\n`)).toBeUndefined();
  });
});

describe('the jobs on GitHub for the chosen browser tests (#225)', () => {
  const jobs = [
    { name: 'maps', flag: '--grep', pattern: 'maps.spec' }, { name: 'other', flag: '--grep-invert', pattern: 'maps.spec' }];
  const list = (args) => Promise.resolve(new Map(args.includes('--grep=maps.spec') ? [['id', {}]] : []));

  it('are those of the full tests that have some, without the smoke tests', async () => {
    expect(await chosenJobs({ browser: { mode: 'selected', specs: ['maps.spec.ts'] } }, jobs, list))
      .toEqual([{ name: 'maps', args: ['--grep=maps.spec', '--grep-invert=@smoke', 'maps.spec.ts'] }]);
    expect(await chosenJobs({ browser: { mode: 'full', reasons: ['x'] } }, jobs, () => Promise.resolve(new Map([['id', {}]]))))
      .toEqual([
        { name: 'maps', args: ['--grep=maps.spec', '--grep-invert=@smoke'] },
        { name: 'other', args: ['--grep-invert=maps.spec|@smoke'] },
      ]);
  });

  it('are none when the smoke tests are enough', async () => {
    expect(await chosenJobs({ browser: { mode: 'smoke' } }, jobs, list)).toEqual([]);
  });
});

describe('affected test commands', () => {
  it('builds two playwright calls without duplicate smoke', () => {
    const list = commands({ unit: 'none', browser: { mode: 'selected', specs: ['maps.spec.ts'], reasons: {} } }, 'BASE');
    const playwright = list.filter((command) => command.args[0] === PLAYWRIGHT);
    expect(list).toHaveLength(2);
    expect(playwright.map((command) => command.args)).toEqual([
      [PLAYWRIGHT, 'test', '--grep', '@smoke'],
      [PLAYWRIGHT, 'test', 'maps.spec.ts', '--grep-invert', '@smoke', '--pass-with-no-tests'],
    ]);
  });

  it('changed units run vitest --changed against the same base', () => {
    const [unit] = commands({ unit: 'changed', browser: { mode: 'smoke' } }, 'refs/remotes/origin/main');
    expect(unit.args).toEqual([VITEST, 'run', '--changed', 'refs/remotes/origin/main', '--passWithNoTests']);
  });

  it('full selection runs one unfiltered playwright call and full vitest', () => {
    const list = commands({ unit: 'full', browser: { mode: 'full', reasons: ['src/app.ts'] } }, 'BASE');
    expect(list.map((command) => command.args)).toEqual([[VITEST, 'run'], [PLAYWRIGHT, 'test']]);
  });

  it('never picks a Vitest project, so the sweeps run with every case too (#146)', () => {
    for (const unit of ['changed', 'full']) {
      const [{ args }] = commands({ unit, browser: { mode: 'smoke' } }, 'BASE');
      expect(args.join(' ')).not.toContain('--project');
    }
  });

  it('fetches, then prefers the remote-tracking main', () => {
    const { git, calls } = fakeGit({
      'fetch --no-tags --quiet origin main': ok(),
      'rev-parse --verify --quiet refs/remotes/origin/main': ok('abc\n'),
    });
    expect(resolveBase(git)).toBe('refs/remotes/origin/main');
    expect(calls[0]).toBe('fetch --no-tags --quiet origin main');
  });

  it('fetch failure falls back to local main', () => {
    const { git } = fakeGit({ 'rev-parse --verify --quiet refs/heads/main': ok('abc\n') });
    expect(resolveBase(git)).toBe('refs/heads/main');
  });

  it('a requested base wins when it resolves', () => {
    const { git } = fakeGit({
      'rev-parse --verify --quiet v1': ok('abc\n'),
      'rev-parse --verify --quiet refs/remotes/origin/main': ok('def\n'),
    });
    expect(resolveBase(git, 'v1')).toBe('v1');
  });

  it('--no-fetch skips the fetch', () => {
    const { git, calls } = fakeGit({ 'rev-parse --verify --quiet refs/heads/main': ok('abc\n') });
    expect(resolveBase(git, undefined, { fetch: false })).toBe('refs/heads/main');
    expect(calls.some((call) => call.startsWith('fetch'))).toBe(false);
  });

  it('unresolvable base selects full', () => {
    expect(resolveBase(fakeGit({}).git)).toBeNull();
  });

  it('changedFiles merges committed, staged and untracked', () => {
    const { git } = fakeGit({
      'diff --name-only BASE...HEAD': ok('src/a.ts\r\nsrc/b.ts\r\n'),
      'diff --name-only HEAD': ok('src/b.ts\nsrc/c.ts\n'),
      'ls-files --others --exclude-standard': ok('tests/browser/new.spec.ts\n'),
    });
    expect(changedFiles(git, 'BASE')).toEqual(['src/a.ts', 'src/b.ts', 'src/c.ts', 'tests/browser/new.spec.ts']);
  });

  it('changedFiles returns null when any git call fails', () => {
    const { git } = fakeGit({
      'diff --name-only HEAD': ok('src/c.ts\n'),
      'ls-files --others --exclude-standard': ok(''),
    });
    expect(changedFiles(git, 'BASE')).toBeNull();
  });

  it('--dry-run prints the selection and runs nothing', () => {
    const result = spawnSync(process.execPath, [join(root, 'tools/affected-tests.mjs'), '--dry-run', '--no-fetch'],
      { cwd: root, encoding: 'utf8' });
    expect(result.status).toBe(0);
    // CI checkouts may have no main ref at all; then the selection is the full suite.
    expect(result.stdout).toMatch(/browser: (@smoke tests|full suite)/);
    expect(result.stdout).toContain('dry run, nothing executed');
  });
});
