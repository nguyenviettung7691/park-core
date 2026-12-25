import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { buildWiki } from '../../tools/wiki-pages.mjs';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const WIKI = 'https://github.com/o/r/wiki';
const RAW = 'https://raw.githubusercontent.com/wiki/o/r';
const MAIN = 'https://github.com/o/r/blob/main';

/** Builds the wiki of a small repository given as path → text. */
function wiki(texts) {
  return buildWiki({ files: Object.keys(texts), read: (path) => texts[path], repo: 'o/r' });
}

/** The text of docs/a.md in the wiki, without the note at its end. */
function converted(text, others = {}) {
  const { pages, problems } = wiki({ 'README.md': '# Home\n', 'docs/a.md': text, ...others });
  expect(problems).toEqual([]);
  return pages.get('docs/a.md').split('\n\n---\n')[0];
}

describe('wiki pages', () => {
  it('mirrors the README as Home and docs in the same folders, and leaves out AI instructions', () => {
    const { pages, copies, problems } = wiki({
      'README.md': '# R\n', 'AGENTS.md': '# A\n', 'CLAUDE.md': '# C\n', '.github/copilot-instructions.md': '# I\n',
      'docs/a.md': '# A\n', 'docs/plans/2026-01-02-b.md': '# B\n',
      'docs/images/app/x.png': '', 'docs/images/LICENSE': 'text', 'src/main.ts': '',
    });
    expect(problems).toEqual([]);
    expect([...pages.keys()].sort()).toEqual(['Home.md', '_Sidebar.md', 'docs/a.md', 'docs/plans/2026-01-02-b.md']);
    expect(copies.sort()).toEqual(['docs/images/LICENSE', 'docs/images/app/x.png']);
  });

  it('points links at wiki pages, the wiki copy of pictures, and files on main', () => {
    const others = {
      'docs/sub/b.md': '# B\n\n## Two words\n', 'docs/images/x.png': '', 'docs/images/LICENSE': '',
      'src/main.ts': '', 'AGENTS.md': '# A\n\n## Tests\n',
    };
    expect(converted('# A\n[b](sub/b.md) [two](sub/b.md#two-words) [home](../README.md) [here](#a)', others))
      .toBe(`# A\n[b](${WIKI}/b) [two](${WIKI}/b#two-words) [home](${WIKI}/Home) [here](#a)`);
    expect(converted('![x](images/x.png)', others)).toBe(`![x](${RAW}/docs/images/x.png)`);
    expect(converted('[l](images/LICENSE) [m](../src/main.ts#L3) [t](../AGENTS.md#tests)', others))
      .toBe(`[l](${MAIN}/docs/images/LICENSE) [m](${MAIN}/src/main.ts#L3) [t](${MAIN}/AGENTS.md#tests)`);
    expect(converted('[s](../src/)', others)).toBe('[s](https://github.com/o/r/tree/main/src)');
  });

  it('converts both addresses of a picture inside a link, and leaves web links alone', () => {
    expect(converted('[![x](images/x.png)](b.md) [w](https://example.com/b.md) [m](mailto:a@example.com)',
      { 'docs/b.md': '# B\n', 'docs/images/x.png': '' }))
      .toBe(`[![x](${RAW}/docs/images/x.png)](${WIKI}/b) [w](https://example.com/b.md) [m](mailto:a@example.com)`);
  });

  it('copies code exactly', () => {
    const code = [
      '`[a](gone.md)` and ``[b](gone.md) ` ``',
      '```md\n[c](gone.md)\n```',
      '- item\n  ~~~~\n  [d](gone.md)\n  ~~~\n  [e](gone.md)\n  ~~~~',
    ].join('\n\n');
    expect(converted(code)).toBe(code);
  });

  it('is not confused by a lone backtick in an earlier paragraph', () => {
    expect(converted('one ` tick\n\n[b](b.md) and ` another', { 'docs/b.md': '# B\n' }))
      .toBe(`one \` tick\n\n[b](${WIKI}/b) and \` another`);
  });

  it('ends each page with a note that links to the original', () => {
    const { pages } = wiki({ 'README.md': '# R\n', 'docs/a.md': '# A\r\ntext\r\n' });
    expect(pages.get('docs/a.md')).toBe('# A\ntext\n\n---\n\n' +
      `*This page is a copy of [docs/a.md](${MAIN}/docs/a.md). Edits made in the wiki are overwritten; ` +
      'change the original instead.*\n');
    expect(pages.get('Home.md')).toContain(`[README.md](${MAIN}/README.md)`);
  });

  it('shows the folders in the sidebar, with the dated records folded away', () => {
    const { pages } = wiki({
      'README.md': '# R\n', 'docs/b.md': '# B\n', 'docs/a.md': '# A\n', 'docs/superpowers/plans/2026-01-02-p.md': '# P\n',
    });
    expect(pages.get('_Sidebar.md')).toBe([
      `**[Home](${WIKI}/Home)**`,
      `**docs**\n\n- [a](${WIKI}/a)\n- [b](${WIKI}/b)`,
      '<details>\n<summary><b>docs/superpowers/plans</b></summary>\n\n' +
        `- [2026-01-02-p](${WIKI}/2026-01-02-p)\n\n</details>`,
    ].join('\n\n') + '\n');
  });

  it.each([
    ['a missing file', { 'docs/a.md': '[x](gone.md)' }, 'docs/a.md: no such file: gone.md'],
    ['a path outside the repository', { 'docs/a.md': '[x](../../x.md)' }, 'docs/a.md: no such file: ../../x.md'],
    ['a missing heading', { 'docs/a.md': '[x](b.md#no)', 'docs/b.md': '# B\n' }, 'docs/a.md: no such heading: b.md#no'],
    ['a heading that only exists in code', { 'docs/a.md': '[x](#no)\n\n```\n# No\n```' }, 'docs/a.md: no such heading: #no'],
    ['two pages with one name', { 'docs/x/a.md': '# 1\n', 'docs/y/A.md': '# 2\n' },
      'docs/y/A.md: the wiki would show it at the same address as docs/x/a.md'],
    ['a page that hides Home', { 'docs/home.md': '# 1\n' },
      'docs/home.md: the wiki would show it at the same address as README.md'],
    ['a name wikis reserve', { 'docs/_Sidebar.md': '# 1\n' }, 'docs/_Sidebar.md: a wiki page cannot have this name'],
    ['a name wikis forbid', { 'docs/a:b.md': '# 1\n' }, 'docs/a:b.md: a wiki page cannot have this name'],
    ['a link with a title', { 'docs/a.md': '[x](b.md "B")', 'docs/b.md': '# B\n' },
      'docs/a.md: write this link as [text](path): ](b.md "B")'],
    ['a reference link', { 'docs/a.md': '[x][b]\n\n[b]: b.md', 'docs/b.md': '# B\n' },
      'docs/a.md: write this link as [text](path): [b]: b.md'],
    ['an HTML picture', { 'docs/a.md': '<img src="images/x.png">', 'docs/images/x.png': '' },
      'docs/a.md: write this link as [text](path): <img src="images/x.png"'],
  ])('reports %s', (_, texts, problem) => {
    expect(wiki({ 'README.md': '# R\n', ...texts }).problems).toEqual([problem]);
  });

  it('has no problems with this repository\'s documents', () => {
    const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0')
      .filter((path) => path && existsSync(join(root, path)));
    const { pages, problems } = buildWiki({ files, read: (path) => readFileSync(join(root, path), 'utf8'), repo: 'o/r' });
    expect(problems).toEqual([]);
    expect(pages.size).toBeGreaterThan(5);
  });
});

describe('wiki pages command', () => {
  const folders = [];
  const folder = () => { const path = mkdtempSync(join(tmpdir(), 'wiki-pages-')); folders.push(path); return path; };
  const run = (...args) => spawnSync(process.execPath, [join(root, 'tools/wiki-pages.mjs'), ...args],
    { cwd: root, encoding: 'utf8', env: { ...process.env, GITHUB_REPOSITORY: 'o/r' } });
  afterEach(() => { for (const path of folders.splice(0)) rmSync(path, { recursive: true, force: true }); });

  it('writes the pages and pictures beside a .git folder', () => {
    const out = folder();
    mkdirSync(join(out, '.git'));
    const result = run(out);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(readdirSync(out).sort()).toEqual(['.git', 'Home.md', '_Sidebar.md', 'docs']);
    expect(readFileSync(join(out, 'docs/images/app/menu.png')).equals(readFileSync(join(root, 'docs/images/app/menu.png')))).toBe(true);
  });

  it('refuses a folder that holds anything else, and a missing argument', () => {
    const out = folder();
    writeFileSync(join(out, 'keep.txt'), 'mine');
    expect(run(out).status).toBe(1);
    expect(readdirSync(out)).toEqual(['keep.txt']);
    expect(run().status).toBe(1);
  });
});
