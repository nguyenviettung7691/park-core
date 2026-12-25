import { describe, expect, it } from 'vitest';
import type { EnvironmentId } from '../contracts';
import {
  ambienceLevels, barkCount, indoorScale, nextGapS, oneShotPlan, shelterScale,
  type AmbienceFrame, type AmbienceLevels, type OneShotPlan,
} from './ambience-model';
import { SHELTER_GATE_SCALE, SHELTER_OUTDOOR_SCALE } from './mix';
import { TIMES_OF_DAY, WEATHERS, type TimeOfDay, type Weather } from '../world/weather/conditions';

const levelsOut = (): AmbienceLevels => ({
  rain: 9, wind: 9, air: 9, market: 9, room: 9, traffic: 9, fans: 9,
});
const planOut = (): OneShotPlan => ({
  thunder: [1, 1], thunderLevel: 9, rooster: [1, 1], birds: [1, 1], barks: [1, 1],
  horns: [1, 1], motorbikes: [1, 1], vendor: [1, 1],
  echoBikes: [1, 1], squeaks: [1, 1], doors: [1, 1], chimes: [1, 1], drips: [1, 1],
});
const frame = (
  environmentId: EnvironmentId, weather: Weather = 'clear', timeOfDay: TimeOfDay = 'noon',
  covered = false,
): AmbienceFrame => ({ environmentId, conditions: { timeOfDay, weather }, covered });
const levels = (f: AmbienceFrame) => ambienceLevels(f, levelsOut());
const plan = (f: AmbienceFrame) => oneShotPlan(f, planOut());

describe('ambience levels', () => {
  it('maps weather to rain strength', () => {
    expect(levels(frame('park', 'light-rain')).rain).toBe(0.35);
    expect(levels(frame('park', 'heavy-rain')).rain).toBe(0.7);
    expect(levels(frame('park', 'storm')).rain).toBe(1);
    expect(levels(frame('park', 'clear')).rain).toBe(0);
  });

  it('scales wind by weather and map openness', () => {
    expect(levels(frame('park', 'clear')).wind).toBeCloseTo(0.1);
    expect(levels(frame('park', 'storm')).wind).toBe(1);
    expect(levels(frame('alley', 'storm')).wind).toBeCloseTo(0.5);
    expect(levels(frame('garage', 'storm')).wind).toBeCloseTo(0.3);
    expect(levels(frame('carpark', 'fog')).wind).toBeCloseTo(0.015);
  });

  it('shelters outdoor levels; the room tone is full under cover and 0.3 in the open', () => {
    const open = levels(frame('garage', 'storm'));
    const open2 = { ...open };
    const covered = levels(frame('garage', 'storm', 'noon', true));
    expect(covered.rain).toBeCloseTo(open2.rain * SHELTER_OUTDOOR_SCALE);
    expect(covered.wind).toBeCloseTo(open2.wind * SHELTER_OUTDOOR_SCALE);
    expect(covered.air).toBeCloseTo(open2.air * SHELTER_OUTDOOR_SCALE);
    expect(covered.room).toBe(1);
    expect(open2.room).toBeCloseTo(0.3);
    expect(levels(frame('carpark', 'clear', 'noon', true)).room).toBe(1);
    expect(levels(frame('carpark', 'clear', 'noon', false)).room).toBeCloseTo(0.3);
    const market = levels(frame('two-way', 'clear', 'noon'));
    const marketCovered = levels(frame('two-way', 'clear', 'noon', true));
    expect(marketCovered.market).toBeCloseTo(market.market * SHELTER_OUTDOOR_SCALE);
  });

  it('is loudest by day and quietest at night for the air bed', () => {
    const air = (t: TimeOfDay) => levels(frame('park', 'clear', t)).air;
    for (const t of ['daytime', 'noon', 'afternoon'] as const) {
      expect(air(t)).toBeGreaterThan(air('daybreak'));
    }
    expect(air('daybreak')).toBe(air('sunset'));
    expect(air('daybreak')).toBeGreaterThan(air('night'));
    expect(air('night')).toBeGreaterThan(0);
  });

  it('plays the market in two-way and on the roadside, not at night', () => {
    expect(levels(frame('two-way', 'clear', 'noon')).market).toBeGreaterThan(0);
    expect(levels(frame('two-way', 'clear', 'night')).market).toBe(0);
    for (const env of ['park', 'alley', 'garage', 'carpark'] as const) {
      expect(levels(frame(env)).market).toBe(0);
    }
  });

  it('plays room tone only in garage and carpark', () => {
    expect(levels(frame('garage')).room).toBeGreaterThan(0);
    expect(levels(frame('carpark')).room).toBeGreaterThan(0);
    for (const env of ['park', 'roadside', 'alley', 'two-way'] as const) {
      expect(levels(frame(env)).room).toBe(0);
    }
  });

  it('stays finite and within 0..1 for every combination', () => {
    for (const env of ['roadside', 'garage', 'alley', 'two-way', 'park', 'carpark'] as const) {
      for (const w of WEATHERS) for (const t of TIMES_OF_DAY) for (const c of [false, true]) {
        for (const v of Object.values(levels(frame(env, w, t, c)))) {
          expect(Number.isFinite(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});

describe('one-shot plan', () => {
  it('schedules thunder in storm and heavy rain only', () => {
    expect(plan(frame('park', 'storm')).thunder).toEqual([10, 30]);
    const heavy = plan(frame('park', 'heavy-rain'));
    expect(heavy.thunder).toEqual([45, 90]);
    expect(heavy.thunderLevel).toBeLessThan(plan(frame('park', 'storm')).thunderLevel);
    for (const w of ['clear', 'cloudy', 'fog', 'light-rain'] as const) {
      expect(plan(frame('park', w)).thunder).toBeNull();
    }
  });

  it('crows only at daybreak', () => {
    expect(plan(frame('park', 'clear', 'daybreak')).rooster).toEqual([40, 90]);
    for (const t of TIMES_OF_DAY.filter((x) => x !== 'daybreak')) {
      expect(plan(frame('park', 'clear', t)).rooster).toBeNull();
    }
  });

  it('plays birds only in the park and on the roadside from daybreak to sunset, not in a storm', () => {
    for (const t of ['daybreak', 'daytime', 'noon', 'afternoon', 'sunset'] as const) {
      expect(plan(frame('park', 'clear', t)).birds).not.toBeNull();
    }
    expect(plan(frame('park', 'clear', 'night')).birds).toBeNull();
    expect(plan(frame('park', 'storm', 'noon')).birds).toBeNull();
    expect(plan(frame('roadside', 'clear', 'noon')).birds).toEqual([6, 18]);
    expect(plan(frame('roadside', 'clear', 'night')).birds).toBeNull();
    expect(plan(frame('alley', 'clear', 'noon')).birds).toBeNull();
  });

  it('thins birds in rain: wider gaps in light and heavy rain', () => {
    for (const w of ['clear', 'cloudy', 'fog'] as const) {
      expect(plan(frame('park', w, 'noon')).birds).toEqual([6, 18]);
    }
    for (const w of ['light-rain', 'heavy-rain'] as const) {
      expect(plan(frame('park', w, 'noon')).birds).toEqual([15, 40]);
    }
  });

  it('barks only in the alley', () => {
    expect(plan(frame('alley', 'clear', 'noon')).barks).toEqual([20, 60]);
    expect(plan(frame('alley', 'clear', 'night')).barks).toEqual([12, 30]);
    expect(plan(frame('alley', 'storm', 'noon')).barks).toBeNull();
    expect(plan(frame('park', 'clear', 'noon')).barks).toBeNull();
  });
});

describe('street ambience', () => {
  const DUSK = ['daybreak', 'sunset'] as const;
  const DAY = ['daytime', 'noon', 'afternoon'] as const;
  const DRY = ['clear', 'cloudy', 'fog'] as const;
  const HEAVY = ['heavy-rain', 'storm'] as const;

  interface Row {
    times: readonly TimeOfDay[];
    weathers: readonly Weather[];
    traffic: number;
    market: number;
    horns: readonly [number, number];
    motorbikes: readonly [number, number];
    vendor: readonly [number, number] | null;
  }
  const byDay = (times: readonly TimeOfDay[], traffic: number): Row[] => [
    { times, weathers: DRY, traffic, market: 1, horns: [25, 70], motorbikes: [12, 35], vendor: [45, 110] },
    { times, weathers: ['light-rain'], traffic, market: 1, horns: [25, 70], motorbikes: [12, 35], vendor: null },
    { times, weathers: HEAVY, traffic, market: 0.3, horns: [25, 70], motorbikes: [40, 90], vendor: null },
  ];
  const ROWS: Row[] = [
    ...byDay(DUSK, 0.7),
    ...byDay(DAY, 1),
    {
      times: ['night'], weathers: WEATHERS, traffic: 0.35, market: 0,
      horns: [90, 180], motorbikes: [40, 90], vendor: null,
    },
  ];

  it.each(ROWS)('roadside at $times in $weathers', (row) => {
    for (const t of row.times) for (const w of row.weathers) {
      const l = levels(frame('roadside', w, t));
      expect(l.traffic).toBeCloseTo(row.traffic);
      expect(l.market).toBeCloseTo(row.market);
      const covered = levels(frame('roadside', w, t, true));
      expect(covered.traffic).toBeCloseTo(row.traffic * SHELTER_OUTDOOR_SCALE);
      expect(covered.market).toBeCloseTo(row.market * SHELTER_OUTDOOR_SCALE);
      const p = plan(frame('roadside', w, t));
      expect(p.horns).toEqual(row.horns);
      expect(p.motorbikes).toEqual(row.motorbikes);
      expect(p.vendor).toEqual(row.vendor);
    }
  });

  it('adds nothing to the other maps and leaves the two-way market as it was', () => {
    for (const env of ['park', 'alley', 'garage', 'carpark', 'two-way'] as const) {
      for (const w of WEATHERS) for (const t of TIMES_OF_DAY) {
        const l = levels(frame(env, w, t));
        expect(l.traffic).toBe(0);
        expect(l.market).toBe(env === 'two-way' && t !== 'night' ? 1 : 0);
        expect(plan(frame(env, w, t))).toMatchObject({ horns: null, motorbikes: null, vendor: null });
      }
    }
  });
});

describe('basement ambience', () => {
  const NO_BASEMENT_SHOTS = { echoBikes: null, squeaks: null, doors: null, chimes: null, drips: null };
  const inBasement = (nearOutside: number, weather: Weather = 'clear', timeOfDay: TimeOfDay = 'noon',
  ): AmbienceFrame => ({ ...frame('garage', weather, timeOfDay, true), nearOutside });

  const DAY_GAPS = { echoBikes: [20, 50], squeaks: [30, 80], doors: [25, 70], chimes: [40, 90], drips: [8, 25] };
  const NIGHT_GAPS = {
    echoBikes: [60, 120], squeaks: [120, 240], doors: [90, 180], chimes: [120, 240], drips: [8, 25],
  };

  it.each([
    { timeOfDay: 'daybreak', traffic: 0.7, gaps: DAY_GAPS },
    { timeOfDay: 'daytime', traffic: 1, gaps: DAY_GAPS },
    { timeOfDay: 'noon', traffic: 1, gaps: DAY_GAPS },
    { timeOfDay: 'afternoon', traffic: 1, gaps: DAY_GAPS },
    { timeOfDay: 'sunset', traffic: 0.7, gaps: DAY_GAPS },
    { timeOfDay: 'night', traffic: 0.35, gaps: NIGHT_GAPS },
  ] as const)('at $timeOfDay, in any weather and at any height', ({ timeOfDay, traffic, gaps }) => {
    for (const w of WEATHERS) {
      for (const [near, fans, shelter] of [[0, 1, 0.1], [0.5, 0.65, 0.35], [1, 0.3, 0.6]] as const) {
        const f = inBasement(near, w, timeOfDay);
        expect(levels(f).fans).toBeCloseTo(fans, 9);
        expect(levels(f).traffic).toBeCloseTo(traffic * shelter, 9);
        expect(levels(f).room).toBe(1);
        expect(plan(f)).toMatchObject(gaps);
      }
    }
  });

  it('lets rain, wind, air and traffic in steadily up the ramp as the fans fade', () => {
    let below = { ...levels(inBasement(0, 'storm')) };
    for (let i = 1; i <= 20; i += 1) {
      const above = { ...levels(inBasement(i / 20, 'storm')) };
      for (const kind of ['rain', 'wind', 'air', 'traffic'] as const) {
        expect(above[kind]).toBeGreaterThan(below[kind]);
      }
      expect(above.fans).toBeLessThan(below.fans);
      below = above;
    }
    expect(below.rain).toBeCloseTo(SHELTER_GATE_SCALE, 9);
  });

  it('opens the shelter with height only under cover, and keeps to 0..1', () => {
    expect(shelterScale(frame('carpark', 'storm', 'noon', true))).toBe(SHELTER_OUTDOOR_SCALE);
    expect(shelterScale(inBasement(0))).toBe(SHELTER_OUTDOOR_SCALE);
    expect(shelterScale(inBasement(1))).toBeCloseTo(SHELTER_GATE_SCALE, 9);
    expect(shelterScale({ ...inBasement(0.5), covered: false })).toBe(1);
    for (const [bad, as] of [[-3, 0], [7, 1], [NaN, 0]] as const) {
      expect(shelterScale(inBasement(bad))).toBe(shelterScale(inBasement(as)));
      expect(indoorScale(inBasement(bad))).toBe(indoorScale(inBasement(as)));
    }
  });

  it('adds nothing to the other maps, and nothing anywhere without nearOutside', () => {
    for (const env of ['park', 'alley', 'carpark', 'two-way', 'roadside', 'garage'] as const) {
      for (const w of WEATHERS) for (const t of TIMES_OF_DAY) for (const c of [false, true]) {
        const f = frame(env, w, t, c);
        expect(levels(f).fans).toBe(0);
        expect(plan(f)).toMatchObject(NO_BASEMENT_SHOTS);
        if (env === 'garage') continue;
        const withHeight = { ...f, nearOutside: 0 };
        expect(levels(withHeight)).toEqual(levels(f));
        expect(plan(withHeight)).toEqual(plan(f));
      }
    }
  });

  it('is silent for a height that is not a number', () => {
    const f = inBasement(NaN, 'storm');
    for (const level of Object.values(levels(f))) expect(level).toBe(0);
    expect(plan(f)).toMatchObject({ thunder: null, ...NO_BASEMENT_SHOTS });
  });
});

describe('gap and bark helpers', () => {
  it('maps random to the range ends and null to Infinity', () => {
    expect(nextGapS([10, 30], () => 0)).toBe(10);
    expect(nextGapS([10, 30], () => 1)).toBe(30);
    expect(nextGapS([10, 30], () => 0.5)).toBe(20);
    expect(nextGapS(null, () => 0.5)).toBe(Infinity);
  });

  it('keeps bark counts in 2..4', () => {
    for (const r of [0, 0.34, 0.5, 0.67, 0.999, 1]) {
      const n = barkCount(() => r);
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(4);
      expect(Number.isInteger(n)).toBe(true);
    }
  });
});

describe('bad input', () => {
  const bad: AmbienceFrame[] = [
    { environmentId: 'park', conditions: { timeOfDay: 'noon', weather: 'mist' as Weather }, covered: false },
    { environmentId: 'park', conditions: { timeOfDay: 'dusk' as TimeOfDay, weather: 'storm' }, covered: false },
    { environmentId: 'moon' as EnvironmentId, conditions: { timeOfDay: 'noon', weather: 'storm' }, covered: false },
    { environmentId: 'park', conditions: { timeOfDay: 'noon', weather: NaN as unknown as Weather }, covered: false },
    { environmentId: 'park', conditions: { timeOfDay: 'noon', weather: 'storm' }, covered: NaN as unknown as boolean },
  ];
  it('returns zero levels and a null plan', () => {
    for (const f of bad) {
      expect(levels(f)).toEqual({ rain: 0, wind: 0, air: 0, market: 0, room: 0, traffic: 0, fans: 0 });
      const p = plan(f);
      expect(p).toMatchObject({
        thunder: null, rooster: null, birds: null, barks: null,
        horns: null, motorbikes: null, vendor: null,
        echoBikes: null, squeaks: null, doors: null, chimes: null, drips: null,
      });
      expect(p.thunderLevel).toBe(0);
    }
  });

  it('does not allocate', () => {
    const l = levelsOut();
    const p = planOut();
    expect(ambienceLevels(frame('park', 'storm'), l)).toBe(l);
    expect(oneShotPlan(frame('park', 'storm'), p)).toBe(p);
    expect(ambienceLevels(bad[0]!, l)).toBe(l);
    expect(oneShotPlan(bad[0]!, p)).toBe(p);
  });
});
