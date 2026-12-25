/* What the user guide says by hand, compared with the app (#3). */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadAppFacts } from '../../tools/guide/app-facts.mjs';
import { findTokens } from '../../tools/guide/tokens.mjs';
import { scenarios } from '../lessons/scenarios';
import { STRICTNESS } from '../lessons/strictness';

const LANGS = ['vi', 'en'];
const chapter = (lang, name) => readFileSync(`docs/guide/${lang}/${name}.md`, 'utf8').replaceAll('\r\n', '\n');
/** The cells of each table row, without the row of dashes. */
const rows = (text) => text.split('\n').filter((line) => line.startsWith('|') && !line.startsWith('|--'))
  .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));

describe('the control card', () => {
  let facts;
  beforeAll(async () => { facts = await loadAppFacts(process.cwd()); });

  it.each(LANGS)('types a key in the wheel column only for what a wheel cannot do (%s)', (lang) => {
    const wheel = rows(chapter(lang, 'control-card')).map((cells) => findTokens(cells[4]));
    const typed = wheel.flat().filter(({ kind }) => kind === 'key').map(({ id }) => id);
    expect(typed).toContain('lookBack');
    expect(typed.filter((id) => !facts.keyboardOnly.wheel[id])).toEqual([]);
    // Two keys in one cell share the word "(keyboard)" that the {wheel:} token prints.
    const shared = wheel.filter((cell) => cell.some(({ kind }) => kind === 'key')).flat()
      .filter(({ kind }) => kind === 'wheel').map(({ id }) => id);
    expect(shared.filter((id) => !facts.keyboardOnly.wheel[id])).toEqual([]);
  });
});

describe('chapter 8', () => {
  const NO_LIMIT = { vi: 'Không giới hạn thời gian', en: 'No time limit' };
  const MISSED = {
    vi: { true: 'Lượt lái kết thúc', false: 'Bài vẫn tiếp tục' },
    en: { true: 'The attempt ends', false: 'The lesson goes on' },
  };
  const number = (text) => Number(/\d+/.exec(text)?.[0]);

  it.each(LANGS)('gives every lesson the strictness the app has (%s)', (lang) => {
    const table = rows(chapter(lang, '08-lessons')).slice(1).flatMap(([lessons, look, missed, degrees]) => {
      const [first, last] = lessons.match(/\d/g).map(Number);
      return Array.from({ length: last - first + 1 }, (_, index) =>
        [first + index, look === NO_LIMIT[lang] ? null : number(look), missed, number(degrees)]);
    });
    expect(table).toEqual(Object.values(scenarios).map(({ stageId, strictness }) => {
      const { lookWindowS, failOnMissedReverse, headingToleranceRad } = STRICTNESS[strictness];
      return [stageId, lookWindowS, MISSED[lang][failOnMissedReverse], Math.round(headingToleranceRad * 180 / Math.PI)];
    }));
  });

  it.each(LANGS)('gives every lesson its own time of day and weather (%s)', (lang) => {
    const lessons = chapter(lang, '08-lessons').split(/^## (?=(?:Bài|Lesson) \d)/m).slice(1);
    const said = lessons.map((lesson) => [number(lesson), ...findTokens(lesson)
      .filter(({ kind }) => kind === 'time' || kind === 'weather').map(({ id }) => id)]);
    expect(said).toEqual(Object.values(scenarios).map(({ stageId, conditions }) =>
      [stageId, conditions.timeOfDay, conditions.weather]));
  });
});
