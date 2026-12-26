// A Vitest reporter: warns when the unit tests of a pull request take longer than their budget, and names
// the slowest files (#146). It warns and never fails: the same tests take twice as long on a slow CI
// runner as on a fast one, so a limit that catches a slow suite would also stop pull requests by chance.
import { appendFileSync } from 'node:fs';

export const BUDGET_S = 120;
/** Ends the name of the test files that `npm test` leaves to the nightly run. */
export const NIGHTLY_SUFFIX = /\.nightly\.test\.(?:ts|mjs)$/;

/**
 * @param {{ seconds: number, files: { file: string, seconds: number }[] }} run
 * @returns {{ over: boolean, warning: string, table: string } | null} Null when the run has no budget: it has
 *   nightly files, or it is empty.
 */
export function budgetReport({ seconds, files }, limit = 10) {
  if (files.length === 0 || files.some(({ file }) => NIGHTLY_SUFFIX.test(file))) return null;
  const slowest = files.toSorted((a, b) => b.seconds - a.seconds).slice(0, limit);
  const took = `${Math.round(seconds)} s of a budget of ${BUDGET_S} s`;
  return {
    over: seconds > BUDGET_S,
    warning: `The unit tests took ${took}. Make the slowest files cheaper, or move wide sweeps to a `
      + `.nightly.test file (docs/development.md). Slowest: ${slowest.slice(0, 5)
        .map((row) => `${row.file} ${row.seconds.toFixed(0)} s`).join(', ')}.`,
    table: ['### Slowest unit test files', '', '| s | file |', '|---:|---|',
      ...slowest.map((row) => `| ${row.seconds.toFixed(1)} | ${row.file} |`), '',
      `Total: ${files.length} files, ${took}`, ''].join('\n'),
  };
}

export default class UnitTimeBudget {
  onTestRunEnd(testModules) {
    const report = budgetReport({
      seconds: process.uptime(),
      files: testModules.map((module) => ({
        file: module.relativeModuleId, seconds: module.diagnostic().duration / 1000,
      })),
    });
    if (report === null) return;
    const { GITHUB_ACTIONS, GITHUB_STEP_SUMMARY } = process.env;
    if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${report.table}\n`);
    if (!report.over) return;
    console.log(GITHUB_ACTIONS === 'true' ? `::warning title=Unit tests over their time budget::${report.warning}`
      : `\n${report.warning}`);
  }
}
