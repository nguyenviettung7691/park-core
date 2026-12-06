// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');

describe('benchmark stylesheets', () => {
  it('benchmark CSS uses theme tokens only', () => {
    const css = read('style.css');
    expect(css).not.toMatch(/:root|^\s*(html|body|\*)[\s,{]/m);
    expect(css).not.toMatch(/--color-[\w-]+\s*:/);
    expect(css).toContain('var(--danger)');
  });

  it('standalone page loads the theme first', () => {
    const main = read('main.ts');
    const theme = main.indexOf("'../ui/theme.css'");
    const style = main.indexOf("'./style.css'");
    const base = main.indexOf("'./page-base.css'");
    expect(theme).toBeGreaterThanOrEqual(0);
    expect(theme).toBeLessThan(style);
    expect(style).toBeLessThan(base);
  });

  it('page base keeps hidden elements hidden', () => {
    expect(read('page-base.css')).toMatch(/\[hidden\]\s*\{[^}]*display:\s*none/);
  });
});
