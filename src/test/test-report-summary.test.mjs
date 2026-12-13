import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { slowestTests, summaryMarkdown } from '../../tools/test-report-summary.mjs';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));

/** A Playwright JSON report with `count` tests spread over nested suites; test i takes i seconds. */
function report(count) {
  const spec = (i) => ({
    title: `test ${i}`, file: `spec-${i % 3}.spec.ts`,
    tests: [{ results: [{ duration: i * 1000 }] }],
  });
  const specs = Array.from({ length: count }, (_, i) => spec(i + 1));
  return {
    stats: { duration: 61_500, expected: count, unexpected: 0, skipped: 0, flaky: 0 },
    suites: [
      { title: 'a.spec.ts', file: 'a.spec.ts', specs: specs.slice(0, 4), suites: [] },
      { title: 'b.spec.ts', file: 'b.spec.ts', specs: [], suites: [
        { title: 'nested', file: 'b.spec.ts', specs: specs.slice(4), suites: [] },
      ] },
    ],
  };
}

describe('test report summary', () => {
  it('slowestTests orders by duration and caps at limit', () => {
    const rows = slowestTests(report(12));
    expect(rows).toHaveLength(10);
    expect(rows[0]).toEqual({ title: 'test 12', file: 'spec-0.spec.ts', seconds: 12 });
    expect(rows.map((row) => row.seconds)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
  });

  it('slowestTests sums retries of one test', () => {
    const r = report(1);
    r.suites[0].specs[0].tests[0].results.push({ duration: 2000 });
    expect(slowestTests(r)[0].seconds).toBe(3);
  });

  it('summaryMarkdown has a header and one row per test', () => {
    const text = summaryMarkdown(report(3));
    expect(text).toContain('### Slowest browser tests');
    expect(text).toContain('| s | spec | test |');
    expect(text.match(/^\| \d+\.\d \|/gm)).toHaveLength(3);
    expect(text).toContain('Total: 3 tests, 62 s wall');
  });

  it('summaryMarkdown escapes backslashes and pipes in cells', () => {
    const r = report(1);
    r.suites[0].specs[0].title = String.raw`a | b \| c`;
    expect(summaryMarkdown(r)).toContain(String.raw`| a \| b \\\| c |`);
  });

  it('CLI tolerates a missing report', () => {
    const result = spawnSync(process.execPath,
      [join(root, 'tools/test-report-summary.mjs'), join(root, 'does-not-exist.json')], { encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('No browser report found.');
  });
});
