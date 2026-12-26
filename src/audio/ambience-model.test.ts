import { describe, expect, it } from 'vitest';
import type { EnvironmentId } from '../contracts';
import {
  ambienceLevels, barkCount, indoorScale, nextGapS, oneShotPlan, shelterScale,
  type AmbienceFrame, type AmbienceLevels, type OneShotPlan,
} from './ambience-model';
import { SHELTER_GATE_SCALE, SHELTER_OUTDOOR_SCALE } from './mix';
import { CARPARK_FLOORS_Y } from '../world/maps/carpark';
import { isCovered, nearOutside } from '../world/weather/covered';
import { TIMES_OF_DAY, WEATHERS, type TimeOfDay, type Weather } from '../world/weather/conditions';

const levelsOut = (): AmbienceLevels => ({
  rain: 9, wind: 9, air: 9, market: 9, room: 9, traffic: 9, fans: 9, cicadas: 9, crickets: 9,
  leaves: 9,
});
const planOut = (): OneShotPlan => ({
  thunder: [1, 1], thunderLevel: 9, rooster: [1, 1], birds: [1, 1], barks: [1, 1],
  horns: [1, 1], motorbikes: [1, 1], vendor: [1, 1],
  echoBikes: [1, 1], squeaks: [1, 1], doors: [1, 1], chimes: [1, 1], drips: [1, 1],
  kitchens: [1, 1], televisions: [1, 1], schoolBells: [1, 1], children: [1, 1], frogs: [1, 1],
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

  it('adds nothing to the basement and the car park where the frame does not say how near the street is', () => {
    for (const env of ['garage', 'carpark'] as const) {
      for (const w of WEATHERS) for (const t of TIMES_OF_DAY) {
        const l = levels(frame(env, w, t));
        expect(l.traffic).toBe(0);
        expect(l.market).toBe(0);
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

  it('adds nothing to the outdoor maps, and nothing anywhere without nearOutside', () => {
    for (const env of ['park', 'alley', 'carpark', 'two-way', 'roadside', 'garage'] as const) {
      for (const w of WEATHERS) for (const t of TIMES_OF_DAY) for (const c of [false, true]) {
        const f = frame(env, w, t, c);
        expect(levels(f).fans).toBe(0);
        expect(plan(f)).toMatchObject(NO_BASEMENT_SHOTS);
        if (env === 'garage' || env === 'carpark') continue;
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

describe('car park ambience', () => {
  const inCarpark = (nearOutside: number, weather: Weather = 'clear', timeOfDay: TimeOfDay = 'noon',
    covered = true): AmbienceFrame => ({ ...frame('carpark', weather, timeOfDay, covered), nearOutside });
  const DAY_GAPS = { echoBikes: [20, 50], squeaks: [30, 80], doors: [25, 70], chimes: [40, 90] };
  const NIGHT_GAPS = { echoBikes: [60, 120], squeaks: [120, 240], doors: [90, 180], chimes: [120, 240] };

  it.each([
    { timeOfDay: 'daybreak', traffic: 0.7, gaps: DAY_GAPS },
    { timeOfDay: 'daytime', traffic: 1, gaps: DAY_GAPS },
    { timeOfDay: 'noon', traffic: 1, gaps: DAY_GAPS },
    { timeOfDay: 'afternoon', traffic: 1, gaps: DAY_GAPS },
    { timeOfDay: 'sunset', traffic: 0.7, gaps: DAY_GAPS },
    { timeOfDay: 'night', traffic: 0.35, gaps: NIGHT_GAPS },
  ] as const)('at $timeOfDay, in any weather, deep inside, near an edge and on the roof', ({ timeOfDay, traffic, gaps }) => {
    for (const w of WEATHERS) {
      for (const [near, covered, shelter, indoor] of [
        [0, true, 0.1, 1], [0.5, true, 0.35, 0.65], [1, true, 0.6, 0.3], [1, false, 1, 0.3],
      ] as const) {
        const f = inCarpark(near, w, timeOfDay, covered);
        expect(levels(f).traffic).toBeCloseTo(0.8 * traffic * shelter, 9);
        expect(indoorScale(f)).toBeCloseTo(indoor, 9);
        expect(levels(f)).toMatchObject({ fans: 0, market: 0, cicadas: 0, crickets: 0, leaves: 0 });
        expect(plan(f)).toMatchObject({
          ...gaps, drips: null, horns: null, motorbikes: null, vendor: null, birds: null, barks: null,
        });
      }
    }
  });

  it('hears the street louder all the way from the middle of L0 to the edge, and loudest on the roof', () => {
    const trafficAt = (x: number, y: number, z: number) => levels({
      ...inCarpark(nearOutside('carpark', [x, y, z])), covered: isCovered('carpark', [x, y, z]),
    }).traffic;
    const [ground, , roof] = CARPARK_FLOORS_Y;
    let last = trafficAt(0, ground, 0);
    expect(last).toBeCloseTo(0.8 * SHELTER_OUTDOOR_SCALE, 9);
    for (let x = 0.25; x <= 17.75; x += 0.25) {
      const next = trafficAt(x, ground, 0);
      if (x > 9.75) expect(next, `x = ${x}`).toBeGreaterThan(last);
      else expect(next, `x = ${x}`).toBe(last);
      last = next;
    }
    expect(last).toBeCloseTo(0.8 * SHELTER_GATE_SCALE, 9);
    expect(trafficAt(0, roof, 0)).toBeCloseTo(0.8, 9);
  });
});

describe('outdoor map ambience', () => {
  type Gap = readonly [number, number] | null;
  interface Row {
    env: 'alley' | 'two-way' | 'park';
    time: TimeOfDay;
    /** In dry weather, before the weather rules below. */
    traffic: number; cicadas: number; crickets: number; frogs: Gap;
    motorbikes: Gap; horns: Gap; vendor: Gap;
    kitchens: Gap; televisions: Gap; schoolBells: Gap; children: Gap;
  }
  const quiet = {
    cicadas: 0, crickets: 0, frogs: null, motorbikes: null, horns: null, vendor: null,
    kitchens: null, televisions: null, schoolBells: null, children: null,
  };
  const alley = (time: TimeOfDay, traffic: number, televisions: Gap): Row => ({
    ...quiet, env: 'alley', time, traffic: 0.3 * traffic, motorbikes: [40, 90], vendor: [60, 140],
    kitchens: [25, 70], televisions,
  });
  const twoWay = (time: TimeOfDay, traffic: number): Row => ({
    ...quiet, env: 'two-way', time, traffic: 0.8 * traffic, motorbikes: [12, 35], horns: [25, 70],
    vendor: [45, 110],
  });
  const school = (time: TimeOfDay): Row =>
    ({ ...twoWay(time, 1), schoolBells: [120, 240], children: [20, 60] });
  const park = (time: TimeOfDay, traffic: number, cicadas = 0): Row =>
    ({ ...quiet, env: 'park', time, traffic: 0.2 * traffic, cicadas });

  const ROWS: Row[] = [
    alley('daybreak', 0.7, [40, 100]),
    alley('daytime', 1, [40, 100]),
    alley('noon', 1, [40, 100]),
    alley('afternoon', 1, [40, 100]),
    alley('sunset', 0.7, [20, 60]),
    {
      ...alley('night', 0.35, [20, 60]), crickets: 0.6, motorbikes: [90, 180], vendor: null,
      kitchens: null,
    },
    twoWay('daybreak', 0.7),
    school('daytime'),
    school('noon'),
    school('afternoon'),
    twoWay('sunset', 0.7),
    { ...twoWay('night', 0.35), motorbikes: [40, 90], horns: [90, 180], vendor: null },
    park('daybreak', 0.7),
    park('daytime', 1),
    park('noon', 1, 1),
    park('afternoon', 1, 1),
    park('sunset', 0.7),
    { ...park('night', 0.35), crickets: 1, frogs: [6, 20] },
  ];

  it.each(ROWS)('$env at $time', (row) => {
    for (const w of WEATHERS) {
      const wet = w === 'light-rain' || w === 'heavy-rain' || w === 'storm';
      const storm = w === 'storm';
      const l = levels(frame(row.env, w, row.time));
      expect(l.traffic).toBeCloseTo(row.traffic, 9);
      expect(l.cicadas).toBe(wet ? 0 : row.cicadas);
      expect(l.crickets).toBe(storm ? 0 : row.crickets);
      expect(l.leaves).toBeCloseTo(row.env === 'park' ? Math.min(1, 2 * l.wind) : 0, 9);
      const covered = levels(frame(row.env, w, row.time, true));
      for (const kind of ['traffic', 'cicadas', 'crickets'] as const) {
        expect(covered[kind]).toBeCloseTo(l[kind] * SHELTER_OUTDOOR_SCALE, 9);
      }

      const p = plan(frame(row.env, w, row.time));
      // The two-way street's motorbikes thin out in a downpour, as the one-way street's do.
      const downpour = w === 'heavy-rain' || storm;
      expect(p.motorbikes).toEqual(row.env === 'two-way' && downpour ? [40, 90] : row.motorbikes);
      expect(p.horns).toEqual(row.horns);
      expect(p.vendor).toEqual(wet ? null : row.vendor);
      expect(p.kitchens).toEqual(row.kitchens);
      expect(p.televisions).toEqual(row.televisions);
      expect(p.schoolBells).toEqual(row.schoolBells);
      expect(p.children).toEqual(wet ? null : row.children);
      const rainFrogs = row.env === 'park' && (w === 'light-rain' || w === 'heavy-rain');
      expect(p.frogs).toEqual(storm ? null : rainFrogs ? [6, 20] : row.frogs);
    }
  });

  it('rustles the leaves at twice the wind, and no more than full', () => {
    expect(levels(frame('park', 'clear')).leaves).toBeCloseTo(0.2, 9);
    expect(levels(frame('park', 'storm')).leaves).toBe(1);
  });

  it('adds none of the new sounds to the one-way street, the basement or the car park', () => {
    for (const env of ['roadside', 'garage', 'carpark'] as const) {
      for (const w of WEATHERS) for (const t of TIMES_OF_DAY) for (const c of [false, true]) {
        for (const near of [undefined, 0.5]) {
          const f = { ...frame(env, w, t, c), nearOutside: near };
          expect(levels(f)).toMatchObject({ cicadas: 0, crickets: 0, leaves: 0 });
          expect(plan(f)).toMatchObject({
            kitchens: null, televisions: null, schoolBells: null, children: null, frogs: null,
          });
        }
      }
    }
    expect(levels(frame('carpark', 'clear', 'noon')).traffic).toBe(0);
    expect(levels(frame('roadside', 'clear', 'noon')).traffic).toBe(1);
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
      expect(levels(f)).toEqual({
        rain: 0, wind: 0, air: 0, market: 0, room: 0, traffic: 0, fans: 0, cicadas: 0, crickets: 0,
        leaves: 0,
      });
      const p = plan(f);
      expect(p).toMatchObject({
        thunder: null, rooster: null, birds: null, barks: null,
        horns: null, motorbikes: null, vendor: null,
        echoBikes: null, squeaks: null, doors: null, chimes: null, drips: null,
        kitchens: null, televisions: null, schoolBells: null, children: null, frogs: null,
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
