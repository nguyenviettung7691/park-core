import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import pkg from '../../package.json';
import { vi as messages } from '../messages';
import { INFO_PAGES, INFO_TOPICS, REPO_URL, versionLine, versionSection, type InfoPage } from './info-content';

const links = (page: InfoPage) => page.sections.flatMap((section) =>
  [...(section.links ?? []), ...(section.items ?? []).flatMap((item) => (item.link ? [item.link] : []))]);

it('orders and titles the topics', () => {
  expect(INFO_TOPICS.map((topic) => INFO_PAGES[topic].title)).toEqual(
    ['Giấy phép', 'Miễn trừ trách nhiệm', 'Bảo mật', 'Quyền riêng tư', 'Về ứng dụng']);
});

it('puts the trial notice at the top of the disclaimer only', () => {
  expect(INFO_TOPICS.filter((topic) => INFO_PAGES[topic].notice === messages.menuNotice)).toEqual(['disclaimer']);
});

it('links only to known sites over https', () => {
  const hosts = new Set(['github.com', 'creativecommons.org', 'docs.github.com']);
  const all = INFO_TOPICS.flatMap((topic) => links(INFO_PAGES[topic]));
  expect(all.length).toBeGreaterThan(0);
  for (const { href } of all) {
    const url = new URL(href);
    expect(url.protocol, href).toBe('https:');
    expect(hosts.has(url.hostname), href).toBe(true);
  }
});

it('names every bundled font family and runtime library in the licences', () => {
  const css = readFileSync(resolve(import.meta.dirname, 'theme.css'), 'utf8');
  const families = new Set([...css.matchAll(/@font-face \{ font-family: '([^']+)'/g)].map((match) => match[1]!));
  expect(families.size).toBe(3);
  const text = JSON.stringify(INFO_PAGES.license);
  for (const name of [...families, ...Object.keys(pkg.dependencies)]) expect(text).toContain(name);
});

it('says that the way of the car is kept with an attempt (#205)', () => {
  expect(JSON.stringify(INFO_PAGES.privacy)).toContain('đường xe đã đi');
});

it('names the history buttons as the app does', () => {
  const text = JSON.stringify(INFO_PAGES.privacy);
  expect(text).toContain(messages.openHistory);
  expect(text).toContain(messages.historyReset);
});

it('says that the details of the computer are kept in this browser (#219)', () => {
  const kept = INFO_PAGES.privacy.sections.find(({ heading }) => heading.includes('trong trình duyệt này'));
  expect(JSON.stringify(kept)).toMatch(new RegExp(`Thông tin máy.*${messages.graphicsBenchmarkTitle}`));
});

it('links a published build to its commit', () => {
  const sha = '5712fa9'.padEnd(40, '0');
  const section = versionSection('0.2.0', sha);
  expect(section.paragraphs).toEqual(['Phiên bản 0.2.0, bản dựng 5712fa9']);
  expect(section.links?.[0]?.href).toBe(`${REPO_URL}/commit/${sha}`);
});

it('shows a local build without a link', () => {
  const section = versionSection('0.2.0', 'unavailable');
  expect(section.paragraphs).toEqual(['Phiên bản 0.2.0, bản dựng cục bộ']);
  expect(section.links).toBeUndefined();
});

it('names the build the same way in one short line (#198)', () => {
  expect(versionLine('0.5.0', '61fce57'.padEnd(40, '0'))).toBe('0.5.0 · 61fce57');
  expect(versionLine('0.5.0', 'unavailable')).toBe('0.5.0 · bản dựng cục bộ');
});

it('shows the version from package.json', () => {
  expect(INFO_PAGES.about.sections[0]?.paragraphs?.[0]).toContain(`Phiên bản ${pkg.version},`);
});
