/* What the guide depends on, what git says about it, and how the commands are started (#3). */
import { execFileSync, spawnSync } from 'node:child_process';
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { run } from '../../tools/guide/check.mjs';
import { isMain } from '../../tools/guide/is-main.mjs';
import { affectsGuide, prMode, untrackedInputs } from '../../tools/guide/scope.mjs';

const folders = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function temporary() {
  const folder = mkdtempSync(join(tmpdir(), 'guide-scope-'));
  folders.push(folder);
  return folder;
}

function put(root, path, content) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

/** A repository with one commit of these files, and the means to add to it. */
function repository(files) {
  const root = temporary();
  const git = (...args) => execFileSync('git', [
    '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false',
    '-c', 'core.autocrlf=false', ...args,
  ], { cwd: root, encoding: 'utf8' }).trim();
  const commit = (changes) => {
    for (const [path, content] of Object.entries(changes)) {
      if (content === null) rmSync(join(root, path));
      else put(root, path, content);
    }
    git('add', '-A');
    git('commit', '-q', '-m', 'change');
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q');
  return { root, git, commit, base: commit(files) };
}

describe('affectsGuide', () => {
  it.each([
    'src/messages.ts', 'src/ui/main-menu.ts', 'src/input/bindings.ts', 'src/render/scene.ts', 'src/guide-files.ts',
    'public/assets/a.glb', 'public/fonts/a.woff2', 'tests/guide/states.ts', 'tests/ui-journey.ts',
    'tests/browser/fixtures/a.ts', 'playwright.guide.config.ts', 'tools/guide/render.mjs',
    'docs/guide/vi/01-welcome.md', 'docs/guide/images/menu.jpg', 'docs/guide/guide.lock.json',
    'docs/guide/park-core-user-guide-en.pdf',
  ])('counts %s', (path) => expect(affectsGuide(path)).toBe(true));

  it.each([
    'docs/tech-design.md', 'README.md', 'package-lock.json', 'src/ui/main-menu.test.ts', 'src/test/guide-scope.test.mjs',
    '.github/workflows/pages.yml', 'tests/browser/phase-7.spec.ts',
  ])('does not count %s', (path) => expect(affectsGuide(path)).toBe(false));

  /** Every project module that `path` loads, however far down. */
  const follow = (path, seen) => {
    if (seen.has(path)) return seen;
    seen.add(path);
    const imports = readFileSync(path, 'utf8')
      .matchAll(/^(?:import (?!type )(?:[^;]*? from )?|export (?:\*|\{[^}]*\}) from )'(\.[^']+)';/gm);
    for (const [, from] of imports) {
      const source = join(dirname(path), from).replaceAll('\\', '/');
      follow(/\.\w+$/.test(source) ? source : `${source}.ts`, seen);
    }
    return seen;
  };

  it('counts every module the app facts are read from', () => {
    const loaded = [...readFileSync('tools/guide/app-facts.mjs', 'utf8').matchAll(/load\('\/([^']+)'\)/g)]
      .map(([, path]) => path);
    expect(loaded).toContain('src/messages.ts');
    const seen = loaded.reduce((all, path) => follow(path, all), new Set());
    expect([...seen].filter((path) => !affectsGuide(path))).toEqual([]);
  });

  it('counts every tool of the guide', () => {
    expect(globSync('tools/guide/*').map((path) => path.replaceAll('\\', '/')).filter((path) => !affectsGuide(path)))
      .toEqual([]);
  });
});

describe('prMode', () => {
  const files = { 'src/messages.ts': 'a', 'docs/other.md': 'a', 'README.md': 'a\n', 'package.json': '{}\n' };

  it('only warns when the pull request changes nothing the guide depends on', () => {
    const { root, commit, base } = repository(files);
    commit({ 'docs/other.md': 'b', 'README.md': 'another line\n' });
    expect(prMode(root, base)).toEqual({
      warn: true, why: 'warnings only, because this pull request changes nothing the guide depends on',
    });
  });

  it('is strict when it changes a source, and names it', () => {
    const { root, commit, base } = repository(files);
    commit({ 'src/messages.ts': 'b', 'docs/other.md': 'b' });
    expect(prMode(root, base)).toEqual({
      warn: false, why: 'strict, because this pull request changes src/messages.ts',
    });
  });

  it('counts a deleted source and one that was moved away', () => {
    const { root, commit, base } = repository({ ...files, 'src/ui/a.ts': 'the same content\n' });
    commit({ 'src/ui/a.ts': null, 'elsewhere/a.ts': 'the same content\n' });
    expect(prMode(root, base).why).toContain('src/ui/a.ts');
  });

  it.each([
    ['README.md', 'a\n![](docs/guide/images/menu.jpg)\n'],
    ['package.json', '{ "marked": "19.0.0" }\n'],
  ])('is strict when %s changes a line the guide reads', (path, content) => {
    const { root, commit, base } = repository(files);
    commit({ [path]: content });
    expect(prMode(root, base)).toEqual({ warn: false, why: `strict, because this pull request changes ${path}` });
  });

  it.each(['', '0123456789012345678901234567890123456789', '--output=x'])('is strict when git cannot list the changes (%j)', (base) => {
    const { root } = repository(files);
    expect(prMode(root, base)).toEqual({ warn: false, why: 'strict, because git cannot list the changes' });
  });
});

describe('untrackedInputs', () => {
  it('names the sources git does not track, ignored ones too', () => {
    const { root, git } = repository({ 'src/ui/a.ts': 'a', '.gitignore': '*.log\n' });
    expect(untrackedInputs(root)).toEqual([]);
    put(root, 'src/ui/new.ts', 'new');
    put(root, 'src/ui/stray.log', 'log');
    put(root, 'docs/guide/vi/notes.md', 'notes');
    put(root, 'elsewhere.txt', 'not a source');
    expect(untrackedInputs(root)).toEqual(['docs/guide/vi/notes.md', 'src/ui/new.ts', 'src/ui/stray.log']);
    git('add', 'src/ui/new.ts');
    expect(untrackedInputs(root)).not.toContain('src/ui/new.ts');
  });

  it('names nothing where git cannot say', () => {
    const root = temporary();
    put(root, 'src/ui/a.ts', 'a');
    expect(untrackedInputs(root)).toEqual([]);
  });
});

describe('run with a base commit', () => {
  const loadFacts = async () => { throw new Error('no app here'); };

  it('says which mode it chose, and fails or warns by it', async () => {
    const { root, commit, base } = repository({ 'docs/other.md': 'a', 'src/messages.ts': 'a' });
    const other = commit({ 'docs/other.md': 'b' });
    const warned = await run(root, { base, loadFacts });
    expect(warned.code).toBe(0);
    expect(warned.lines).toEqual([
      'guide:check: warnings only, because this pull request changes nothing the guide depends on',
      expect.stringMatching(/^::warning::guide:check could not finish/),
    ]);
    commit({ 'src/messages.ts': 'b' });
    const failed = await run(root, { base: other, loadFacts });
    expect(failed.code).toBe(1);
    expect(failed.lines[0]).toBe('guide:check: strict, because this pull request changes src/messages.ts');
  });
});

describe('isMain', () => {
  it('knows its own script through a linked folder', () => {
    const folder = temporary();
    put(folder, 'real/script.mjs', '');
    symlinkSync(join(folder, 'real'), join(folder, 'link'), 'junction');
    const url = pathToFileURL(join(folder, 'real/script.mjs')).href;
    expect(isMain(url, join(folder, 'real/script.mjs'))).toBe(true);
    expect(isMain(url, join(folder, 'link/script.mjs'))).toBe(true);
    expect(isMain(url, join(folder, 'real/other.mjs'))).toBe(false);
    expect(isMain(url, undefined)).toBe(false);
  });

  it('runs guide:check when it is started through a linked folder', { timeout: 60_000 }, () => {
    const link = join(temporary(), 'guide');
    symlinkSync(join(process.cwd(), 'tools/guide'), link, 'junction');
    const { stdout } = spawnSync(process.execPath, [join(link, 'check.mjs'), '--warn'], { encoding: 'utf8' });
    expect(stdout).toMatch(/guide:check|::warning::/);
  });
});
