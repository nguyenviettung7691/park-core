import { describe, expect, it } from 'vitest';
import { buildGlb } from '../../tools/generate-assets.mjs';
import { environmentDimensions } from './environments.ts';
import { alleyDoors, alleyLayout } from './maps/alley.ts';
import { scenarios } from '../lessons/scenarios.ts';
import { twoWayDoors, twoWayKerbs, twoWayLayout } from './maps/twoWay.ts';
import { parkBend, parkFootpath, parkRoad, parkThicketPath } from './maps/park.ts';
import { toBoxLocal } from './oriented-box.ts';
import { alleyArt } from '../../tools/asset-designs/alley.mjs';
import { twoWayArt } from '../../tools/asset-designs/twoWay.mjs';
import {
  readGlbBytes, CANOPY_BASE_M, meshPositions, meshTriangles, drawnMeshes, lowestOver,
} from './generate-assets-test-utils.mjs';

describe('layout maps (issues #52, #117) and the carpark (issue #53)', () => {
  // The outdoor maps drawn in detail: `art` is what the design says it drew, from the same data.
  describe.each([
    ['alley', alleyLayout, alleyArt, ['LaneSurface', 'SpotLines'], 7],
    ['two-way', twoWayLayout, twoWayArt, ['StreetSurface', 'RoadMarkings'], 7],
  ])('the detail of the %s (issue #117)', (id, layout, artOf, PAINT, MOST_MESHES) => {
    const bytes = buildGlb(id);
    const json = readGlbBytes(bytes);
    const drawn = drawnMeshes(json);
    const upright = drawn.filter((name) => name !== 'Ground' && !PAINT.includes(name))
      .flatMap((name) => meshTriangles(json, bytes, name).map((points) => ({ name, points })));
    const { words, openings, hung } = artOf(layout);
    const { solids } = layout;
    const inBox = (solid, point, slack) => toBoxLocal(solid, point)
      .every((value, axis) => Math.abs(value) <= solid.halfExtentsM[axis] + slack);
    const overPlan = (solid, x, z, slack) => inBox(solid, [x, solid.centerM[1], z], slack);
    const buildings = solids.filter(({ art }) => art === 'building');
    /** A point of a wall as its viewer sees it: `s` to the right of (x, z), `out` towards the viewer. */
    const onWall = ({ at: [x, , z], axis, sign }, s, y, out) =>
      (axis === 0 ? [x + sign * out, y, z - sign * s] : [x + sign * s, y, z + sign * out]);

    it('draws few meshes, so that the scene fits the draw calls from anywhere', () => {
      expect(drawn.length).toBeLessThanOrEqual(MOST_MESHES);
    });

    it('keeps everything on the map, and in a solid, over head height or flat on the ground', () => {
      const [halfX, topY, halfZ] = environmentDimensions[id].map((size, axis) => (axis === 1 ? size : size / 2));
      const stray = [];
      for (const name of drawn.filter((item) => item !== 'Ground')) {
        for (const point of meshPositions(json, bytes, name)) {
          const [x, y, z] = point;
          const onMap = Math.abs(x) <= halfX + 1e-4 && Math.abs(z) <= halfZ + 1e-4 && y <= topY + 1e-4;
          const inPlace = PAINT.includes(name) ? y >= 0 && y <= 0.03
            : y >= CANOPY_BASE_M - 1e-4 || solids.some((solid) => inBox(solid, point, 0.0451));
          if (!onMap || !inPlace) stray.push(`${name} ${point.map((value) => value.toFixed(3))}`);
        }
      }
      expect(stray.slice(0, 10)).toEqual([]);
    });

    it('leaves 2.2 m under everything drawn, wherever there is no solid', () => {
      const low = lowestOver(upright, () => 0).filter(({ x, z, over }) => over < CANOPY_BASE_M - 1e-4
        && !solids.some((solid) => overPlan(solid, x, z, 0.0451)));
      expect(low).toEqual([]);
    });

    it('writes each sign on a wall, readable from open ground in front of it', () => {
      expect(words.length).toBeGreaterThan(8);
      for (const word of words) {
        const { text, at: [, y], widthM, capM, board } = word;
        for (const s of [-widthM / 2, 0, widthM / 2]) {
          for (const up of [0, capM]) {
            const inWall = (out) => solids.some((solid) => inBox(solid, onWall(word, s, y + up, out), 0));
            // A board of its own needs no wall behind it.
            if (!board) expect(inWall(-0.06), `behind ${text}`).toBe(true);
            expect(inWall(0.06), `before ${text}`).toBe(false);
          }
        }
        // Someone can stand 1 m in front of its middle, or look over what is low there.
        const [x, , z] = onWall(word, 0, 0, 1);
        expect(solids.some((solid) => !['stall', 'cart', 'cafe'].includes(solid.art) && overPlan(solid, x, z, 0)), `reading ${text}`).toBe(false);
        // Only made-up numbers: no telephone number starts 000.
        for (const digits of text.match(/[\d ]{7,}/g) ?? []) expect(digits.trim(), text).toMatch(/^000/);
      }
    });

    it('hangs no cable, washing or bunting across a window or a sign', () => {
      expect(openings.length).toBeGreaterThan(20);
      expect(hung.length).toBeGreaterThan(100);
      const samples = hung.flatMap(({ points }) => points.flatMap((from, i) => {
        const to = points[(i + 1) % points.length];
        const steps = Math.max(1, Math.ceil(Math.hypot(...to.map((value, axis) => value - from[axis])) / 0.05));
        return Array.from({ length: steps }, (_, k) => from.map((value, axis) => value + (to[axis] - value) * k / steps));
      }));
      const crossed = [];
      for (const face of [...openings, ...words.map((word) => ({ ...word, heightM: word.capM, name: word.text }))]) {
        const { at: [cx, cy, cz], axis, sign, widthM, heightM, name } = face;
        for (const [x, y, z] of samples) {
          const out = sign * (axis === 0 ? x - cx : z - cz), across = axis === 0 ? z - cz : x - cx;
          if (out > 0.03 && out < 0.8 && Math.abs(across) < widthM / 2 && y > cy && y < cy + heightM) {
            crossed.push(`${name} at ${cx}, ${cy}, ${cz}`);
            break;
          }
        }
      }
      expect(crossed).toEqual([]);
    });

    it('leaves nothing floating: whatever is drawn is joined on to a wall, a solid or the ground', () => {
      // An air conditioner hangs 4 cm off its wall, on brackets too small to draw.
      const JOIN_M = 0.045, CELL_M = 0.5;
      const boxes = upright.map(({ points }) => [0, 1, 2].map((axis) =>
        [Math.min(...points.map((point) => point[axis])), Math.max(...points.map((point) => point[axis]))]));
      const parent = boxes.map((_, i) => i);
      const root = (i) => {
        while (parent[i] !== i) i = parent[i] = parent[parent[i]];
        return i;
      };
      const cells = new Map();
      const solidBoxes = solids.map(({ centerM, halfExtentsM }) => centerM.map((middle, axis) =>
        [middle - halfExtentsM[axis], middle + halfExtentsM[axis]]));
      const touch = (a, b) => a.every(([low, high], axis) => low <= b[axis][1] + JOIN_M && high >= b[axis][0] - JOIN_M);
      const held = new Set();
      // What is on a building is held by it, and holds nothing: neighbours must not hold each other up in the air.
      boxes.forEach((box, i) => {
        if (box[1][0] < JOIN_M || solidBoxes.some((solid) => touch(box, solid))) held.add(i);
        const [[i0, i1], [j0, j1], [k0, k1]] = box.map(([low, high]) =>
          [Math.floor((low - JOIN_M) / CELL_M), Math.floor((high + JOIN_M) / CELL_M)]);
        for (let a = i0; a <= i1; a++) for (let b = j0; b <= j1; b++) for (let c = k0; c <= k1; c++) {
          const key = `${a},${b},${c}`;
          const cell = cells.get(key) ?? cells.set(key, []).get(key);
          for (const other of cell) {
            if (root(other) !== root(i) && touch(boxes[other], box)) parent[root(other)] = root(i);
          }
          cell.push(i);
        }
      });
      const heldRoots = new Set([...held].map(root));
      const floating = boxes.filter((_, i) => !heldRoots.has(root(i)))
        .map((box) => box.map(([low, high]) => ((low + high) / 2).toFixed(2)).join(', '));
      expect([...new Set(floating)].slice(0, 10)).toEqual([]);
    });
  });

  it.each([['alley', alleyLayout, 5], ['two-way', twoWayLayout, 8]])(
    'draws nothing new to drive into on the ground of the %s that its lesson uses', (id, { solids }, stage) => {
      const bytes = buildGlb(id);
      const json = readGlbBytes(bytes);
      const { centerM: [x, , z], halfWidthM, halfLengthM } = scenarios[stage].drivingBounds;
      for (const name of drawnMeshes(json).filter((item) => item !== 'Ground')) {
        const low = meshPositions(json, bytes, name).filter(([px, py, pz]) => py > 0.03 && py < CANOPY_BASE_M
          && Math.abs(px - x) < halfLengthM - 0.05 && Math.abs(pz - z) < halfWidthM - 0.05
          && !solids.some((solid) => Math.abs(px - solid.centerM[0]) <= solid.halfExtentsM[0] + 0.0451
            && Math.abs(pz - solid.centerM[2]) <= solid.halfExtentsM[2] + 0.0451));
        expect(low, name).toEqual([]);
      }
    });

  it('hangs nothing over the parking spots of lesson 5, which the learner watches from above', () => {
    const { buildings, furniture, lit } = alleyArt(alleyLayout);
    const faces = [...buildings, ...furniture, ...lit];
    for (const { centerM: [x, , z], halfWidthM, halfLengthM } of alleyLayout.parkingSpots) {
      // Both lie along the cross lane. Cables on the walls may run along their very edge.
      const EDGE_M = 0.2;
      const covering = faces.filter(({ points }) => {
        const [xs, zs] = [0, 2].map((axis) => points.map((point) => point[axis]));
        return Math.max(...points.map(([, y]) => y)) > 0.05 && Math.min(...xs) < x + halfLengthM - EDGE_M && Math.max(...xs) > x - halfLengthM + EDGE_M
          && Math.min(...zs) < z + halfWidthM - EDGE_M && Math.max(...zs) > z - halfWidthM + EDGE_M;
      });
      expect(covering.map(({ points }) => points[0].map((value) => value.toFixed(2)).join())).toEqual([]);
    }
  });

  it('draws a door at every alley door, with nothing in front of it', () => {
    const bytes = buildGlb('alley');
    const json = readGlbBytes(bytes);
    const points = json.nodes.filter(({ mesh }) => mesh !== undefined)
      .flatMap(({ name }) => meshPositions(json, bytes, name));
    for (const [id, { at, facing: [dx, dz] }] of Object.entries(alleyDoors)) {
      const near = points.map(([x, y, z]) => ({ y, outM: (x - at[0]) * dx + (z - at[1]) * dz,
        aside: (x - at[0]) * dz - (z - at[1]) * dx }));
      for (const side of [-1, 1]) {
        expect(near.some(({ y, outM, aside }) => Math.abs(y - 2.2) < 1e-3 && Math.abs(outM - 0.03) < 1e-3
          && Math.abs(aside - side * 0.475) < 1e-3), `${id}, corner ${side}`).toBe(true);
      }
      expect(near.filter(({ y, outM, aside }) => y > 0.2 && y < 2.1 && outM > 0.04 && outM < 0.8
        && Math.abs(aside) < 0.4), `in front of ${id}`).toEqual([]);
    }
  });

  it('hangs nothing over the ground of lesson 8, which the learner watches from above', () => {
    const { buildings, furniture, leaves, lit } = twoWayArt(twoWayLayout);
    // Leaves are ready-made geometry: each point counts as a face of its own.
    const points = leaves.flatMap(({ positions }) => Array.from({ length: positions.length / 3 }, (_, i) =>
      ({ points: [positions.slice(3 * i, 3 * i + 3)] })));
    const { centerM: [x, , z], halfWidthM, halfLengthM } = scenarios[8].drivingBounds;
    const covering = [...buildings, ...furniture, ...lit, ...points].filter((face) => {
      const [xs, zs] = [0, 2].map((axis) => face.points.map((point) => point[axis]));
      return Math.max(...face.points.map(([, y]) => y)) > 0.12 && Math.min(...xs) < x + halfLengthM
        && Math.max(...xs) > x - halfLengthM && Math.min(...zs) < z + halfWidthM && Math.max(...zs) > z - halfWidthM;
    });
    expect(covering.map((face) => face.points[0].map((value) => value.toFixed(2)).join())).toEqual([]);
  });

  it('opens every two-way shop that walkers use, or draws its door, with nothing in front', () => {
    const { openings } = twoWayArt(twoWayLayout);
    const bytes = buildGlb('two-way');
    const json = readGlbBytes(bytes);
    const points = json.nodes.filter(({ mesh }) => mesh !== undefined)
      .flatMap(({ name }) => meshPositions(json, bytes, name));
    for (const [id, { at, facing: [, dz] }] of Object.entries(twoWayDoors)) {
      if (id === 'school') continue;
      const near = points.map(([x, y, z]) => ({ y, outM: (z - at[1]) * dz, aside: x - at[0] }));
      const shop = openings.some(({ name, at: [x, , z], widthM }) => name === 'shop' && Math.abs(z - at[1]) < 0.01
        && Math.abs(x - at[0]) <= widthM / 2 - 0.4);
      const door = [-1, 1].every((side) => near.some(({ y, outM, aside }) => Math.abs(y - 2.2) < 1e-3
        && Math.abs(outM - 0.03) < 1e-3 && Math.abs(aside - side * 0.475) < 1e-3));
      expect(shop || door, id).toBe(true);
      expect(near.filter(({ y, outM, aside }) => y > 0.2 && y < 2.1 && outM > 0.04 && outM < 0.8
        && Math.abs(aside) < 0.4), `in front of ${id}`).toEqual([]);
    }
  });

  it("draws the two-way street's school door, and keeps its sidewalks off the cross streets", () => {
    const bytes = buildGlb('two-way');
    const json = readGlbBytes(bytes);
    const [x, z] = twoWayDoors.school.at;
    const walls = meshPositions(json, bytes, 'BuildingSolids');
    for (const side of [-1, 1]) {
      expect(walls.some((point) => Math.hypot(point[0] - x - side * 0.8, point[1] - 2.3, point[2] - z - 0.045) < 1e-3),
        `corner ${side}`).toBe(true);
    }
    // Rounded off at the corners, the paving ends at the kerbs: 3.7 m about (30, 7) in each quarter.
    expect(twoWayKerbs).toMatchObject({ straightX: 30, cornerM: 4, kerbZ: 3, widthM: 0.3 });
    const paving = meshPositions(json, bytes, 'StreetSurface');
    expect(paving.some(([px]) => Math.abs(px) > 33)).toBe(true);
    for (const [px, , pz] of paving) {
      const [outX, outZ] = [Math.abs(px) - 30, 7 - Math.abs(pz)];
      if (outX > 1e-6) expect(Math.hypot(outX, outZ), `${px}, ${pz}`).toBeLessThan(3.75);
    }
  });

  it("draws the park's road on round both bends, and its footpath to the nooks behind the hedges", () => {
    const bytes = buildGlb('park');
    const ground = meshPositions(readGlbBytes(bytes), bytes, 'ParkSurface');
    const { x: bendX, z: bendZ, radiusM, endZ } = parkBend;
    const beyond = ground.filter(([x]) => Math.abs(x) > 30 + 1e-6);
    for (const side of [-1, 1]) {
      const end = beyond.filter(([x]) => Math.sign(x) === side);
      // Both edges of the road, half its width off its middle: before the bend, round it, and after it.
      for (const [x, , z] of end) {
        const outX = Math.abs(x) - bendX;
        const offM = z >= bendZ ? outX - radiusM : outX <= 0 ? -z : Math.hypot(outX, bendZ - z) - radiusM;
        expect(Math.abs(offM), `${x}, ${z}`).toBeCloseTo(parkRoad.halfWidthM, 4);
      }
      expect(Math.max(...end.map(([, , z]) => z)), `end ${side}`).toBeCloseTo(endZ, 4);
      for (const nook of [-1, 1]) {
        expect(ground.some(([x, , z]) => Math.abs(x - parkFootpath.x - nook * parkThicketPath.nookX) < 0.6
          && z * side > 19.5 && z * side < parkThicketPath.nookZ), `nook ${nook}, side ${side}`).toBe(true);
      }
    }
  });
});
