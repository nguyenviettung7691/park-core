import { describe, expect, it } from 'vitest';
import { MAP_LAMPS_DEFAULT, buildGlb } from '../../tools/generate-assets.mjs';
import { palette } from '../../tools/asset-designs/palette.mjs';
import { DARK_GLASS } from '../render/lamp-switch.ts';
import { SWITCHES } from './lamps.ts';
import { builtGlb, expectSameBytes, meshPositions, readGlbBytes, triangleCount } from './generate-assets-test-utils.mjs';

/** The lamps of each map by kind, counted on the maps, and the mesh of all that shines there. */
const MAPS = {
  roadside: { shining: 'LampsAndShopsLit', kinds: { street: 15 } },
  'two-way': { shining: 'LampsAndShopsLit', kinds: { stall: 7, street: 5, wall: 2 } },
  alley: { shining: 'LampsAndShopsLit', kinds: { street: 3, wall: 5 } },
  park: { shining: 'LampsLit', kinds: { globe: 8, stall: 1 } },
  carpark: { shining: 'SignsLit', kinds: { roof: 6, tube: 58 } },
  garage: { shining: 'CeilingLampsLit', kinds: { tube: 54 } },
};
const listOf = (json) => json.nodes.find(({ name }) => name === 'Lamps')?.extras;
const attribute = (json, name, id) =>
  json.accessors[json.meshes[json.nodes.find((node) => node.name === name).mesh].primitives[0].attributes[id]];

describe.each(Object.entries(MAPS))('the lamps in the model of the map %s (issue #200)', (id, { shining, kinds }) => {
  const bytes = builtGlb(id), json = readGlbBytes(bytes), list = listOf(json);

  it('are all listed, each at something that shines, and point a whole metre along the ground', () => {
    const count = {};
    for (const { kind } of list.lamps) count[kind] = (count[kind] ?? 0) + 1;
    expect(count).toEqual(kinds);
    // The car park's tubes over the lesson are a mesh of their own.
    const shines = [shining, ...id === 'carpark' ? ['FreeDriveArt'] : []].map((name) => meshPositions(json, bytes, name));
    for (const { kind, at, dir, only } of list.lamps) {
      const nearest = Math.min(...shines[only === 'free-drive' ? 1 : 0].map((point) => Math.hypot(...point.map((v, axis) => v - at[axis]))));
      expect(nearest, `${kind} at ${at}`).toBeLessThan(0.7);
      expect(Math.hypot(...dir)).toBeCloseTo(1, 9);
    }
  });

  it('go on and off on a map with a sky, apart from what is under a roof', () => {
    if (id === 'garage') {
      expect(list.shines).toBeUndefined();
      return;
    }
    expect(list.shining).toBe(shining);
    expect(list.shines).toHaveLength(SWITCHES.length);
    expect(list.shines.reduce((sum, count) => sum + count, 0)).toBe(attribute(json, shining, 'POSITION').count);
    const [always, lamps, , windows] = list.shines;
    expect(always > 0).toBe(id === 'carpark');
    expect(lamps).toBeGreaterThan(0);
    // The last corners are the windows with a lamp behind them, and those alone.
    const color = attribute(json, shining, 'COLOR_0');
    const start = 20 + bytes.readUInt32LE(12) + 8 + json.bufferViews[color.bufferView].byteOffset;
    // In the shade of its side of the house.
    const warm = Array.from({ length: color.count }, (_, i) => {
      const shades = palette.windowWarm.map((value, axis) => bytes.readFloatLE(start + (i * 3 + axis) * 4) / value);
      return Math.max(...shades) - Math.min(...shades) < 1e-5;
    });
    expect(warm.slice(color.count - windows).every(Boolean)).toBe(true);
    // Under the car park's roof, the ticket windows stay lit.
    expect(warm.slice(always, color.count - windows).some(Boolean)).toBe(false);
  });

  it('are the default, and leave the shapes as they were', () => {
    expect(MAP_LAMPS_DEFAULT).toBe(true);
    const plain = readGlbBytes(buildGlb(id, { mapLamps: false }));
    expect(listOf(plain)).toBeUndefined();
    expect(plain.nodes.map(({ name }) => name)).toEqual(json.nodes.map(({ name }) => name).filter((name) => name !== 'Lamps'));
    expect(triangleCount(plain)).toBe(triangleCount(json));
  });
});

it('names the glass without a lamp behind it as the models colour it', () => {
  palette.glass.forEach((value, axis) => expect(palette.windowWarm[axis] * DARK_GLASS[axis]).toBeCloseTo(value, 9));
});

it('gives the cars no list of lamps', () => {
  expectSameBytes(buildGlb('sedan', { mapLamps: false }), builtGlb('sedan'));
});
