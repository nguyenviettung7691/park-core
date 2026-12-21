import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

// Offline use (#4) depends on the generated service worker saving every built file, and on
// stable-named files (GLBs, fonts, HTML) carrying a content fingerprint so a changed file
// is downloaded again even though its name did not change.
const DIST = 'dist';
const NOT_SAVED = /^(CNAME|sw\.js|workbox-[^/]+\.js|assets\/LICENSE|fonts\/OFL-[^/]+\.txt)$/;
const HASHED = /^assets\/[^/]+-[\w-]{8}\.(js|css)$/;

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(path) : [relative(DIST, path).split(sep).join('/')];
  });
}

function precacheEntries(): Map<string, string | null> {
  const worker = readFileSync(join(DIST, 'sw.js'), 'utf8');
  const entries = new Map<string, string | null>();
  for (const [, url, revision] of worker.matchAll(/\{url:"([^"]+)",revision:(null|"[0-9a-f]{32}")\}/g)) {
    entries.set(url, revision === 'null' ? null : revision.slice(1, -1));
  }
  return entries;
}

const md5 = (bytes: Buffer) => createHash('md5').update(bytes).digest('hex');

test('every built file is saved for offline use or listed as excluded', () => {
  const entries = precacheEntries();
  const distFiles = listFiles(DIST);
  expect([...entries.keys()].sort()).toEqual(distFiles.filter((file) => !NOT_SAVED.test(file)).sort());
  expect([...entries.keys()].filter((file) => file.endsWith('.glb'))).toHaveLength(8);
});

test('files with stable names are fingerprinted by content', () => {
  for (const [file, revision] of precacheEntries()) {
    expect(revision, file).toBe(HASHED.test(file) ? null : md5(readFileSync(join(DIST, file))));
  }
});
