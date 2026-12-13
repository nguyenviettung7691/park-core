#!/usr/bin/env node
// Turns a Playwright JSON report into a short "slowest browser tests" markdown table for the
// GitHub job summary, so slow specs show up without extra tooling (#65).
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Slowest tests first; a test's seconds are the sum of all its results (retries included). */
export function slowestTests(report, limit = 10) {
  const rows = [];
  const walk = (suite, file) => {
    for (const child of suite.suites ?? []) walk(child, child.file ?? file);
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        const ms = (test.results ?? []).reduce((sum, result) => sum + (result.duration ?? 0), 0);
        rows.push({ title: spec.title, file: spec.file ?? file, seconds: ms / 1000 });
      }
    }
  };
  walk({ suites: report.suites ?? [] }, undefined);
  return rows.sort((a, b) => b.seconds - a.seconds).slice(0, limit);
}

export function summaryMarkdown(report, limit = 10) {
  const stats = report.stats ?? {};
  const total = (stats.expected ?? 0) + (stats.unexpected ?? 0) + (stats.skipped ?? 0) + (stats.flaky ?? 0);
  // Escape backslashes and pipes in one pass, so a title can never break out of its table cell.
  const cell = (text) => String(text).replace(/[\\|]/g, (char) => `\\${char}`);
  return [
    '### Slowest browser tests',
    '',
    '| s | spec | test |',
    '|---:|---|---|',
    ...slowestTests(report, limit).map((row) =>
      `| ${row.seconds.toFixed(1)} | ${cell(row.file)} | ${cell(row.title)} |`),
    '',
    `Total: ${total} tests, ${Math.round((stats.duration ?? 0) / 1000)} s wall`,
    '',
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = process.argv[2];
  if (!path || !existsSync(path)) {
    console.log('No browser report found.');
  } else {
    console.log(summaryMarkdown(JSON.parse(readFileSync(path, 'utf8'))));
  }
}
