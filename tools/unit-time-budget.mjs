// A Vitest reporter: warns when the unit tests of a pull request take longer than their budget, and names
// the slowest files (#146). It warns and never fails: the same tests take twice as long on a slow CI
// runner as on a fast one, so a limit that catches a slow suite would also stop pull requests by chance.
import { appendFileSync } from 'node:fs';

export const BUDGET_S = 120;
/** The Vitest project that runs the sweeps with every case (vite.config.ts). */
const NIGHTLY = 'nightly';

/**
 * @param {{ seconds: number, files: { file: string, project: string, seconds: number }[] }} run
 * @returns {{ over: boolean, warning: string, table: string } | null} Null when the run has no budget: it runs
 *   sweeps with every case, or it is empty.
 */
export function budgetReport({ seconds, files }, limit = 10) {
  if (files.length === 0 || files.some(({ project }) => project === NIGHTLY)) return null;
  const slowest = files.toSorted((a, b) => b.seconds - a.seconds).slice(0, limit);
  const took = `${Math.round(seconds)} s of a budget of ${BUDGET_S} s`;
  return {
    over: seconds > BUDGET_S,
    warning: `The unit tests took ${took}. Make the slowest files cheaper, or leave more cases of `
      + `a sweep to the nightly run (docs/development.md). Slowest: ${slowest.slice(0, 5)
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
        file: module.relativeModuleId, project: module.project.name, seconds: module.diagnostic().duration / 1000,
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
