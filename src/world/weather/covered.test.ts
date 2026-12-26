import { describe, expect, it } from 'vitest';
import type { Vec3Data } from '../../contracts';
import { profiles } from '../../vehicle/profiles';
import {
  CARPARK_FLOORS_Y, carparkDownRamps, carparkLayout, carparkRamps, carparkStreet,
} from '../maps/carpark';
import { floorAt, l1Car, tour } from '../maps/carpark-traffic-test-utils';
import { reachablePlaces } from '../maps/sight-lines';
import { environmentDimensions } from '../environments';
import { basement, basementFloor } from '../maps/basement';
import { floorHeightAt } from '../floor-profile';
import { coversWholeMap, isCovered, nearOutside } from './covered';

describe('isCovered', () => {
  it('covers the whole garage and nothing outside its bounds', () => {
    expect(isCovered('garage', [0, 1.2, 0])).toBe(true);
    const [w, , d] = environmentDimensions.garage;
    expect(isCovered('garage', [w / 2 + 1, 1.2, 0])).toBe(false);
    expect(isCovered('garage', [0, 1.2, d / 2 + 1])).toBe(false);
  });

  it('leaves open maps uncovered', () => {
    expect(isCovered('roadside', [0, 1.2, 0])).toBe(false);
    expect(isCovered('park', [0, 1.2, 0])).toBe(false);
  });

  it('covers car park L0 and L1 inside the deck footprint but not the open roof', () => {
    expect(isCovered('carpark', [0, CARPARK_FLOORS_Y[0] + 1.2, 0])).toBe(true);
    expect(isCovered('carpark', [0, CARPARK_FLOORS_Y[1] + 1.2, 0])).toBe(true);
    expect(isCovered('carpark', [0, CARPARK_FLOORS_Y[2] + 1.2, 0])).toBe(false);
  });

  it('treats car park points outside the deck footprint as outdoor', () => {
    const [w, , d] = environmentDimensions.carpark;
    expect(isCovered('carpark', [w / 2 + 1, 1.2, 0])).toBe(false);
    expect(isCovered('carpark', [0, 1.2, d / 2 + 1])).toBe(false);
  });

  it('leaves the street outside the car park in the rain, but for the passage and the gateways', () => {
    const { tunnelX, roadZ, frontZ } = carparkStreet;
    const roadM = (roadZ[0] + roadZ[1]) / 2, frontM = (frontZ[0] + frontZ[1]) / 2;
    expect(isCovered('carpark', [tunnelX - 1, 1.2, roadM])).toBe(true);
    expect(isCovered('carpark', [tunnelX + 1, 1.2, roadM])).toBe(false);
    for (const x of [9.7, 20.3]) expect(isCovered('carpark', [x, 1.2, frontM])).toBe(true);
    // North and west of the building there is only ground.
    expect(isCovered('carpark', [0, 1.2, -23])).toBe(false);
    expect(isCovered('carpark', [-19, 1.2, 0])).toBe(false);
  });

  it('covers the landings over the east strip only where a deck lies above', () => {
    const x = 20.3;
    expect(isCovered('carpark', [x, CARPARK_FLOORS_Y[1], -16])).toBe(true);
    expect(isCovered('carpark', [x, CARPARK_FLOORS_Y[2], -16])).toBe(false);
    expect(isCovered('carpark', [x, CARPARK_FLOORS_Y[0], 16])).toBe(true);
    expect(isCovered('carpark', [x, CARPARK_FLOORS_Y[1], 16])).toBe(false);
  });

  it.each([['west', carparkRamps], ['east', carparkDownRamps]] as const)(
    'keeps rain off the lower %s ramp and not off the upper one, at a path\'s exact heights too',
    (_side, { footZ, headZ, laneX, grade }) => {
      const x = (laneX[0] + laneX[1]) / 2;
      for (let step = 1; step < 400; step += 1) {
        const z = headZ + (footZ - headZ) * step / 400;
        // As a path works it out, from the head down, which rounds otherwise than from the foot up.
        const rise = 2.8 - (z - headZ) * grade;
        // To 0.1 m under: a stiff car's middle sinks into the ramp's top edge.
        for (const h of [-0.1, -1e-9, 0, 1e-9, 0.5, 1.2]) {
          expect(isCovered('carpark', [x, rise + h, z]), `lower, z = ${z}, ${h} m up`).toBe(true);
          expect(isCovered('carpark', [x, 2.8 + rise + h, z]), `upper, z = ${z}, ${h} m up`).toBe(false);
        }
      }
    });

  describe('car park ramp strip (no L2 slab over it)', () => {
    const { footZ, headZ, laneX, grade } = carparkRamps;
    const x = (laneX[0] + laneX[1]) / 2;
    /** A point `h` above the ramp whose foot is on deck `baseY`, a fraction `t` of the way up. */
    const onRamp = (baseY: number, t: number, h: number): [number, number, number] => {
      const z = footZ + (headZ - footZ) * t;
      return [x, baseY + (footZ - z) * grade + h, z];
    };

    it('keeps a car on the lower ramp (L0 to L1) covered by the upper ramp above it', () => {
      for (const t of [0.05, 0.5, 0.95]) {
        expect(isCovered('carpark', onRamp(CARPARK_FLOORS_Y[0], t, 0.5))).toBe(true);
        expect(isCovered('carpark', onRamp(CARPARK_FLOORS_Y[0], t, 1.2))).toBe(true);
      }
    });

    it('leaves a car on the upper ramp (L1 to L2) outdoors', () => {
      for (const t of [0.05, 0.5, 0.95]) {
        expect(isCovered('carpark', onRamp(CARPARK_FLOORS_Y[1], t, 0.5))).toBe(false);
        expect(isCovered('carpark', onRamp(CARPARK_FLOORS_Y[1], t, 1.2))).toBe(false);
      }
    });

    it('still covers L1 just off the strip beside the upper ramp', () => {
      expect(isCovered('carpark', [laneX[1] + 1, CARPARK_FLOORS_Y[1] + 1.2, 0])).toBe(true);
    });
  });
});

describe('nearOutside', () => {
  const { upLineX, downLineX, topLineZ, southLineZ, rampZ: [headZ, footZ], topY } = basement;
  const onFloor = (x: number, z: number) =>
    nearOutside('garage', [x, floorHeightAt(basementFloor, x, z), z]);

  it('is 0 on the parking floor, half way up each ramp 0.5, and 1 on the top lane', () => {
    expect(nearOutside('garage', [0, 0, 0])).toBe(0);
    for (const x of [upLineX, downLineX]) {
      expect(onFloor(x, southLineZ)).toBe(0);
      expect(onFloor(x, (headZ + footZ) / 2)).toBeCloseTo(0.5, 9);
      expect(onFloor(x, topLineZ)).toBe(1);
    }
    expect(onFloor(0, topLineZ)).toBe(1);
  });

  it('never flickers with the few millimetres a car moves on its springs', () => {
    for (const bobM of [-0.03, -0.006, 0.006, 0.03]) {
      expect(nearOutside('garage', [0, bobM, 0])).toBe(0);
      expect(nearOutside('garage', [0, topY + bobM, topLineZ])).toBe(1);
    }
  });

  it.each([['up', upLineX], ['down', downLineX]] as const)(
    'rises evenly along the %s ramp, by less than 0.05 a metre', (_name, x) => {
      const stepM = 0.25;
      let last = onFloor(x, southLineZ);
      for (let z = southLineZ - stepM; z >= topLineZ; z -= stepM) {
        const next = onFloor(x, z);
        expect(next).toBeGreaterThanOrEqual(last);
        expect(next - last).toBeLessThan(0.05 * stepM);
        last = next;
      }
      expect(last).toBe(1);
    });

  it('is 0 on every other map, at any height, and for a height that is not a number', () => {
    for (const id of ['roadside', 'alley', 'two-way', 'park'] as const) {
      for (const y of [0, 1.5, 3, 6]) expect(nearOutside(id, [0, y, 0])).toBe(0);
    }
    expect(nearOutside('garage', [0, NaN, 0])).toBe(0);
    expect(nearOutside('carpark', [0, NaN, 0])).toBe(0);
  });
});

describe('nearOutside in the car park', () => {
  const near = (x: number, y: number, z: number) => nearOutside('carpark', [x, y, z]);
  const [L0, L1, L2] = CARPARK_FLOORS_Y;
  const EDGE_X = 17.75, EDGE_Z = 21.75;
  const { footZ, headZ, laneX: [laneOut, laneIn] } = carparkRamps;
  const upX = -15.45, downX = 20.15;

  it('falls evenly from 1 at the nearest open edge to 0 at 8 m inside, on both covered decks', () => {
    for (const y of [L0, L1]) for (const inM of [0, 1, 2, 4, 6, 8]) {
      const value = 1 - inM / 8;
      const at = `${inM} m in, ${y} m up`;
      expect(near(EDGE_X - inM, y, 0), `east, ${at}`).toBeCloseTo(value, 9);
      expect(near(0, y, EDGE_Z - inM), `south, ${at}`).toBeCloseTo(value, 9);
      expect(near(0, y, inM - EDGE_Z), `north, ${at}`).toBeCloseTo(value, 9);
      // The nearer of two edges counts.
      expect(near(EDGE_X - inM, y, EDGE_Z - 7), `corner, ${at}`).toBeCloseTo(Math.max(value, 1 / 8), 9);
    }
    for (const inM of [0, 1, 2, 4, 6, 8]) expect(near(inM - EDGE_X, L0, 0)).toBeCloseTo(1 - inM / 8, 9);
    for (const y of [L0, L1]) expect(near(0, y, 0)).toBe(0);
  });

  it('is 1 on the roof, on the upper ramps and on the open street', () => {
    for (const [x, z] of [[0, 0], [-5.9, 8], [9.7, -19]] as const) expect(near(x, L2, z)).toBe(1);
    for (const x of [upX, downX]) expect(near(x, (L1 + L2) / 2, 0)).toBe(1);
    expect(near(12, L0, 27)).toBe(1);
    expect(near(downX, L1, 16)).toBe(1);
  });

  it('is 1 under cover beyond the edges: the east strip, the gateways and the passage', () => {
    const places: Vec3Data[] = [
      [downX, L1 / 2, 0], [downX, L0, 16], [downX, L1, -16],
      [9.7, L0, 23], [20.3, L0, 23], [0, L0, 25.5], [-10, L0, 28.5],
    ];
    for (const place of places) {
      expect(isCovered('carpark', place), `${place}`).toBe(true);
      expect(nearOutside('carpark', place), `${place}`).toBe(1);
    }
  });

  it('opens up on L1 towards the foot of the upper west ramp, where the cover ends', () => {
    for (const x of [laneOut, upX, laneIn]) {
      expect(near(x, L1, footZ), `x = ${x}`).toBeCloseTo(1, 9);
    }
    for (const x of [laneOut, upX, laneIn - 0.01]) expect(near(x, L1, footZ - 0.01), `x = ${x}`).toBe(1);
    expect(near(laneIn, L1, footZ + 2)).toBeCloseTo(0.75, 9);
    expect(near(laneIn + 4, L1, footZ)).toBeCloseTo(0.5, 9);
    // The deck closes it over L0, and the lower ramp keeps its distance from the west edge.
    expect(near(laneIn, L0, footZ + 2)).toBeCloseTo(1 - (EDGE_X + laneIn) / 8, 9);
    for (const z of [footZ, 0, headZ]) {
      expect(near(upX, (footZ - z) / 8, z)).toBeCloseTo(1 - (EDGE_X + upX) / 8, 9);
    }
  });

  /** The largest change allowed, per metre driven. */
  const MOST_PER_M = 0.2;
  const expectSmooth = (label: string, from: Vec3Data, to: Vec3Data) => {
    const stepM = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    const change = Math.abs(nearOutside('carpark', to) - nearOutside('carpark', from));
    if (change > MOST_PER_M * stepM + 1e-9) expect.fail(`${label}: ${change} from (${from}) to (${to})`);
  };
  /** Walks straight from point to point in steps of 0.05 m or less, and returns every place passed. */
  const drive = (label: string, points: readonly Vec3Data[]): Vec3Data[] => {
    const places: Vec3Data[] = [points[0]!];
    for (const [i, to] of points.slice(1).entries()) {
      const from = points[i]!;
      const steps = Math.ceil(Math.hypot(to[0] - from[0], to[2] - from[2]) / 0.05);
      for (let k = 1; k <= steps; k += 1) {
        const place = from.map((v, axis) => v + (to[axis]! - v) * k / steps) as unknown as Vec3Data;
        expectSmooth(label, places.at(-1)!, place);
        places.push(place);
      }
    }
    return places;
  };

  it.each([tour, l1Car])('never jumps along the route of $id', (car) => {
    const places = drive(car.id, car.path.map(([x, z], i) => [x, car.pathY![i]!, z]));
    const covered = places.map((place) => isCovered('carpark', place));
    expect(places.length).toBeGreaterThan(1500);
    // The tour goes in and out of cover: at the street, on the ramps and round the roof.
    expect(covered.includes(false)).toBe(car === tour);
    expect(covered.includes(true)).toBe(true);
    const values = places.map((place) => nearOutside('carpark', place));
    expect(Math.min(...values)).toBeLessThan(0.05);
  });

  it('never jumps on a line to an edge, up or down a ramp at any side of its lane, or out to the street', () => {
    for (const y of [L0, L1, L2]) {
      for (let a = -13; a <= 17; a += 1) {
        drive(`north to south at x = ${a}`, [[a, y, -EDGE_Z], [a, y, EDGE_Z]]);
      }
      for (let a = -21; a <= 21; a += 1) {
        drive(`inner wall to the east at z = ${a}`, [[-13, y, a], [EDGE_X, y, a]]);
      }
    }
    for (const y of [L0, L1]) for (let x = -17.5; x <= -14; x += 0.5) {
      const line: Vec3Data[] = [[x, y, EDGE_Z], [x, y, footZ], [x, y + L1, headZ], [x, y + L1, -EDGE_Z]];
      drive(`west ramp from ${y} at x = ${x}`, line);
      expect(line.map((place) => isCovered('carpark', place)).includes(false)).toBe(y === L1);
    }
    for (const y of [L0, L1]) for (let x = 18.5; x <= 22; x += 0.5) {
      drive(`east ramp to ${y} at x = ${x}`, [
        [0, y + L1, -19.5], [x, y + L1, -19.5], [x, y + L1, headZ], [x, y, footZ], [x, y, 19.5], [0, y, 19.5],
      ]);
    }
    for (const x of [8, 9.7, 11.5, 18.6, downX, 22]) {
      drive(`gateway at x = ${x}`, [[x, L0, 14], [x, L0, 25.5], [-22, L0, 25.5], [-22, L0, 28.5], [22, L0, 28.5]]);
    }
  });

  it('never jumps between neighbouring places anywhere a car can get to', () => {
    const gridM = 0.25;
    const byPlan = new Map<string, Vec3Data[]>();
    const key = (x: number, z: number) => `${Math.round(x / gridM)},${Math.round(z / gridM)}`;
    const places = reachablePlaces(carparkLayout, gridM).map(({ x, y, z }): Vec3Data => [x, y, z]);
    for (const place of places) {
      const at = key(place[0], place[2]);
      byPlan.set(at, [...byPlan.get(at) ?? [], place]);
    }
    let pairs = 0;
    for (const place of places) {
      const [x, y, z] = place;
      for (const [dx, dz] of [[gridM, 0], [0, gridM]] as const) {
        const next = byPlan.get(key(x + dx, z + dz))?.find(([, nextY]) => Math.abs(nextY - y) < 0.2);
        if (next === undefined) continue;
        expectSmooth('neighbours', place, next);
        pairs += 1;
      }
      // In the open by the car's middle, as the rain takes it, is in the open for the street too.
      for (const { centerOfMassHeightM } of Object.values(profiles)) {
        if (!isCovered('carpark', [x, y + centerOfMassHeightM, z]) && nearOutside('carpark', place) !== 1) {
          expect.fail(`(${place}) is in the open, at ${nearOutside('carpark', place)}`);
        }
      }
    }
    expect(pairs).toBeGreaterThan(40_000);
  });

  it('does not change with the few centimetres a car moves on its springs', () => {
    for (const [x, nearY, z] of [[-5.9, L0, 15], [upX, L1, footZ + 0.5], [upX, L1, footZ - 0.5], [upX, L1, headZ + 1],
      [downX, L1, headZ + 1], [downX, L1, 16], [9.7, L2, 0], [0, L1, 14]] as const) {
      const y = floorAt(x, z, nearY);
      for (const bobM of [-0.09, -0.03, 0.03, 0.09]) expect(near(x, y + bobM, z), `(${x}, ${y}, ${z})`).toBe(near(x, y, z));
    }
  });
});

describe('coversWholeMap', () => {
  it('is true only for the garage, which is covered at every corner', () => {
    expect(coversWholeMap('garage')).toBe(true);
    const [w, h, d] = environmentDimensions.garage;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      expect(isCovered('garage', [sx * (w / 2 - 0.1), h - 0.1, sz * (d / 2 - 0.1)])).toBe(true);
    }
    for (const id of ['roadside', 'alley', 'two-way', 'park', 'carpark'] as const) {
      expect(coversWholeMap(id)).toBe(false);
    }
  });
});
