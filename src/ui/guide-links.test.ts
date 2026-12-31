// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GUIDE_FILES, guideUrl } from '../guide-files';
import { vi } from '../messages';
import { guideLink } from './guide-links';

describe('guideLink', () => {
  it('names the two PDFs and their addresses', () => {
    expect(GUIDE_FILES).toEqual({ vi: 'park-core-huong-dan-su-dung.pdf', en: 'park-core-user-guide-en.pdf' });
    expect(guideUrl('vi')).toBe('/guide/park-core-huong-dan-su-dung.pdf');
    expect(guideUrl('en')).toBe('/guide/park-core-user-guide-en.pdf');
  });

  it('opens the Vietnamese guide in a new tab', () => {
    const link = guideLink('some-class');
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe(guideUrl('vi'));
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener');
    expect([...link.classList]).toEqual(['guide-link', 'some-class']);
    expect(link.querySelector('.guide-link-label')?.textContent).toBe(vi.guideVi);
    // Screen readers hear where it opens; sighted people see the arrow instead.
    expect(link.querySelector('.sr-only')!.textContent).toBe(`, ${vi.guideNewTab}`);
    expect(link.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('gets the border of the buttons beside it in Help when pointed at', () => {
    const read = (name: string) => readFileSync(`src/ui/styles/${name}.css`, 'utf8');
    const border = (css: string, selector: RegExp) =>
      new RegExp(`${selector.source}[^{}]*\\{\\s*border-color: ([^;]+);`).exec(css)?.[1];
    expect(border(read('screen-layer'), /\bbutton:hover,/)).toBe('var(--color-accent)');
    expect(border(read('device-setup'), /\.popup-actions a\.guide-link:hover/)).toBe('var(--color-accent)');
  });

  it('uses the agreed texts', () => {
    expect([vi.guideVi, vi.guideNewTab]).toEqual(['Hướng dẫn sử dụng (PDF)', 'mở trong thẻ mới']);
  });
});
