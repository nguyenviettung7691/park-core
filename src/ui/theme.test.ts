import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const theme = () => read('src/ui/theme.css');
/** The parts of src/style.css. */
const styles = readdirSync(resolve(root, 'src/ui/styles')).map((name) => `src/ui/styles/${name}`);

it('declares the violet accent scale', () => {
  const css = theme().toLowerCase();
  expect(css).toContain('--accent-600: #8b5cf6');
  expect(css).toContain('--accent-500: #a855f7');
});

it('re-points legacy tokens so untouched screens follow the new palette', () => {
  const css = theme();
  expect(css).toContain('--color-accent: var(--accent-600)');
  expect(css).toContain('--color-bg: var(--obsidian-950)');
  expect(css).toContain('--color-panel: var(--obsidian-800)');
  expect(css.toLowerCase()).toContain('--color-sensor-green: #66cc88');
});

it('self-hosts every declared font', () => {
  const css = theme();
  const urls = [...css.matchAll(/url\((['"]?)(\/fonts\/[^)'"]+\.woff2)\1\)/g)].map((match) => match[2]!);
  expect(css.match(/@font-face/g)).toHaveLength(18);
  expect(urls).toHaveLength(18);
  for (const url of urls) expect(existsSync(resolve(root, 'public', `.${url}`)), url).toBe(true);
});

it('requests nothing remote', () => {
  for (const path of ['src/ui/theme.css', 'src/style.css', ...styles, 'index.html']) {
    const text = read(path);
    expect(text, path).not.toMatch(/fonts\.googleapis|fonts\.gstatic|cdn\.|@import\s+url\(\s*['"]?http/);
  }
});

it('turns motion off for reduced-motion users', () => {
  const block = theme().split('@media (prefers-reduced-motion: reduce)')[1] ?? '';
  expect(block).toContain('animation: none');
  expect(block).toContain('transition: none');
});

it('logo is the violet P emblem', () => {
  const svg = read('public/park-core-mark.svg');
  expect(svg).toContain('viewBox="0 0 64 64"');
  expect(svg).toMatch(/#8b5cf6|#a855f7/i);
  expect(svg).not.toMatch(/#9b59b6/i);
  expect(svg).not.toContain('<text');
  expect(svg).not.toMatch(/href=["']https?:/);
});

it('leaves no legacy amethyst colour literals in UI styles or illustrations', () => {
  const legacy = /#9b59b6|#d5b1e3|#50345b|#38243f|#211d25|155 89 182|#75408c|#86499f/i;
  for (const path of [...styles, 'src/ui/lesson-illustrations.ts', 'src/ui/controller-illustrations.ts']) {
    expect(read(path), path).not.toMatch(legacy);
  }
});

it('takes every part of the styles into the app once', () => {
  const taken = [...read('src/style.css').matchAll(/^@import '\.\/(.+)';\r?$/gm)].map((match) => `src/${match[1]}`);
  expect(taken.length).toBeGreaterThan(0);
  expect([...taken].sort()).toEqual([...styles].sort());
});
