import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUDGET_S, budgetReport } from '../../tools/unit-time-budget.mjs';
import config from '../../vite.config.ts';

const files = [
  { file: 'src/a.test.ts', seconds: 3 }, { file: 'src/slow.test.ts', seconds: 41.2 }, { file: 'src/b.test.mjs', seconds: 9 },
].map((row) => ({ ...row, project: 'unit' }));
const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

describe('unit test time budget', () => {
  it('says nothing is over up to the budget, and is over past it', () => {
    expect(budgetReport({ seconds: BUDGET_S, files }).over).toBe(false);
    expect(budgetReport({ seconds: BUDGET_S + 1, files }).over).toBe(true);
  });

  it('names the slowest files first', () => {
    const { warning, table } = budgetReport({ seconds: 130, files }, 2);
    expect(warning).toContain('130 s of a budget of 120 s');
    expect(warning).toContain('Slowest: src/slow.test.ts 41 s, src/b.test.mjs 9 s.');
    expect(table).toContain('| 41.2 | src/slow.test.ts |\n| 9.0 | src/b.test.mjs |\n\nTotal: 3 files');
    expect(table).not.toContain('src/a.test.ts');
  });

  it('has no budget for a run of the sweeps with every case, or an empty one', () => {
    const sweep = { file: 'src/x.sweep.test.ts', project: 'nightly', seconds: 1 };
    expect(budgetReport({ seconds: 999, files: [...files, sweep] })).toBeNull();
    expect(budgetReport({ seconds: 999, files: [] })).toBeNull();
  });
});

describe('the split between npm test and the nightly run', () => {
  const { scripts } = JSON.parse(read('package.json'));

  it('runs every test file in npm test, and every sweep again with all its cases in the nightly run', () => {
    expect(scripts.test).toBe('vitest run --project unit');
    expect(scripts['test:nightly']).toBe('vitest run --project nightly');
    expect(config.test.projects.map(({ test }) => test)).toEqual([
      { name: 'unit', include: ['src/**/*.test.{ts,mjs}'], provide: { everyCase: false } },
      { name: 'nightly', include: ['src/**/*.sweep.test.ts'], provide: { everyCase: true } },
    ]);
  });

  it('has the cases left to the nightly run only in sweep files, or that run would miss them', () => {
    const root = fileURLToPath(new URL('../..', import.meta.url));
    const users = globSync('src/**/*.{ts,mjs}', { cwd: root }).map((file) => file.replaceAll('\\', '/'))
      .filter((file) => /from '[./]+sweep-test-utils'/.test(read(file)));
    expect(users.length).toBeGreaterThan(0);
    expect(users.filter((file) => !file.endsWith('.sweep.test.ts'))).toEqual([]);
  });

  it('runs both sets in one job of the full tests, which a release waits for', () => {
    const job = read('.github/workflows/full-tests.yml').split(/^ {2}(?=[\w-]+:$)/m).find((text) => text.startsWith('unit-full:'));
    expect(job).toContain('run: npm run test:nightly\n');
    expect(job).toContain('run: npm test\n');
    expect(job).not.toContain('continue-on-error');
  });
});
