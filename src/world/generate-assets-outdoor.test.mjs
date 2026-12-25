import { describe, expect, it } from 'vitest';
import { buildGlb } from '../../tools/generate-assets.mjs';
import { environmentDimensions } from './environments.ts';
import { alleyDoors, alleyLayout } from './maps/alley.ts';
import { scenarios } from '../lessons/scenarios.ts';
import { profiles } from '../vehicle/profiles.ts';
import { twoWayCrossings, twoWayDoors, twoWayKerbs, twoWayLayout } from './maps/twoWay.ts';
import { parkBend, parkFootpath, parkLayout, parkPond, parkRoad, parkTemplePath, parkThicketPath } from './maps/park.ts';
import { chaseEyes, reachablePlaces } from './maps/sight-lines.ts';
import { toBoxLocal } from './oriented-box.ts';
import { alleyArt } from '../../tools/asset-designs/alley.mjs';
import { parkArt } from '../../tools/asset-designs/park.mjs';
import { twoWayArt } from '../../tools/asset-designs/twoWay.mjs';
import { alleyFronts } from '../../tools/asset-designs/alley-fronts.mjs';
import { palette } from '../../tools/asset-designs/palette.mjs';
import { twoWayFronts } from '../../tools/asset-designs/twoWay-fronts.mjs';
import {
  readGlbBytes, CANOPY_BASE_M, meshPositions, meshTriangles, drawnMeshes, lowestOver,
} from './generate-assets-test-utils.mjs';

describe('layout maps (issues #52, #117) and the carpark (issue #53)', () => {
  // The outdoor maps drawn in detail: `art` is what the design says it drew, from the same data. `LEAST` is how
  // many signs, windows and hung things there are at least: the park has no house, and hangs only lanterns.
  describe.each([
    ['alley', alleyLayout, alleyArt, ['LaneSurface', 'SpotLines'], 7, { words: 9, openings: 21, hung: 101 }],
    ['two-way', twoWayLayout, twoWayArt, ['StreetSurface', 'RoadMarkings'], 7, { words: 9, openings: 21, hung: 101 }],
    ['park', parkLayout, parkArt, ['ParkSurface', 'LayBys'], 7, { words: 9, openings: 0, hung: 20 }],
  ])('the detail of the %s (issue #117)', (id, layout, artOf, PAINT, MOST_MESHES, LEAST) => {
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
      expect(words.length).toBeGreaterThanOrEqual(LEAST.words);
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
      expect(openings.length).toBeGreaterThanOrEqual(LEAST.openings);
      expect(hung.length).toBeGreaterThanOrEqual(LEAST.hung);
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

  it.each([['alley', alleyLayout, 5], ['two-way', twoWayLayout, 8], ['park', parkLayout, 3]])(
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

  it('hangs nothing over the ground of lesson 3, not even a branch', () => {
    const bytes = buildGlb('park');
    const json = readGlbBytes(bytes);
    const { centerM: [x, , z], halfWidthM, halfLengthM } = scenarios[3].drivingBounds;
    const covering = drawnMeshes(json).filter((name) => !['Ground', 'ParkSurface', 'LayBys'].includes(name))
      .flatMap((name) => meshTriangles(json, bytes, name)).filter((points) => {
        const [xs, zs] = [0, 2].map((axis) => points.map((point) => point[axis]));
        return Math.min(...xs) < x + halfLengthM && Math.max(...xs) > x - halfLengthM
          && Math.min(...zs) < z + halfWidthM && Math.max(...zs) > z - halfWidthM;
      });
    expect(covering.map((points) => points[0].map((value) => value.toFixed(2)).join())).toEqual([]);
  });

  it("draws the plan on the park's map board as the park lies, not mirrored, for who stands before it", () => {
    const { plan } = parkArt(parkLayout);
    const solidAt = (id) => {
      const { centerM: [x, , z] } = parkLayout.solids.find((solid) => solid.id === id);
      return [x, z];
    };
    const [north, south] = parkLayout.parkingSpots.map(({ centerM: [x, , z] }) => [x, z]);
    const real = { pond: [parkPond.x, parkPond.z], pavilion: solidAt('park-pavilion-floor'), banyan: solidAt('park-banyan'),
      exercise: solidAt('park-exercise-twister'), 'lay-by-north': north, 'lay-by-south': south, here: solidAt('park-sign-map') };
    expect(plan.map(({ name }) => name).sort()).toEqual(Object.keys(real).sort());
    // The board faces the footpath, -X: its reader looks along +X and has +Z on the right.
    const bytes = buildGlb('park');
    const drawn = meshPositions(readGlbBytes(bytes), bytes, 'FurnitureSolids');
    const read = Object.fromEntries(plan.map(({ name, points }) => {
      for (const point of points) {
        expect(drawn.some((other) => Math.hypot(...other.map((value, axis) => value - point[axis])) < 1e-4), name).toBe(true);
      }
      const middle = (axis) => points.reduce((sum, point) => sum + point[axis], 0) / points.length;
      return [name, [middle(2), middle(1)]];
    }));
    // A true plan is the park from above, turned and made smaller: from above +X is right of +Z down.
    const names = Object.keys(real), above = ([x, z]) => [x, -z];
    const between = (a, b) => [b[0] - a[0], b[1] - a[1]];
    const scale = Math.hypot(...between(read.pond, read.pavilion)) / Math.hypot(...between(real.pond, real.pavilion));
    const turned = (from, to) => {
      const [[ax, ay], [bx, by]] = [between(above(real[from]), above(real[to])), between(read[from], read[to])];
      return [(ax * bx + ay * by) / Math.hypot(ax, ay) / Math.hypot(bx, by), (ax * by - ay * bx) / Math.hypot(ax, ay) / Math.hypot(bx, by)];
    };
    const [cos, sin] = turned('pond', 'pavilion');
    for (const from of names) for (const to of names) {
      if (from === to) continue;
      const [c, s] = turned(from, to), pair = `${from} to ${to}`;
      expect(Math.hypot(c - cos, s - sin), pair).toBeLessThan(0.05);
      expect(Math.hypot(...between(read[from], read[to])) / Math.hypot(...between(real[from], real[to])) / scale, pair).toBeCloseTo(1, 1);
    }
  });

  it("turns every board in the park to the nearest way that people come by", () => {
    const { words } = parkArt(parkLayout);
    const bytes = buildGlb('park');
    const json = readGlbBytes(bytes);
    const ways = ['ParkSurface', 'LayBys'].flatMap((name) => meshTriangles(json, bytes, name))
      .filter((points) => points.every(([, y]) => y > 0.0055));
    const reached = ({ at: [x, , z], axis, sign }, side) => {
      for (let out = 0.2; out < 12; out += 0.1) {
        const [px, pz] = axis === 0 ? [x + side * sign * out, z] : [x, z + side * sign * out];
        const inside = ways.some((points) => {
          const turns = points.map((p, i) => {
            const q = points[(i + 1) % 3];
            return (q[0] - p[0]) * (pz - p[2]) - (q[2] - p[2]) * (px - p[0]);
          });
          return turns.every((turn) => turn > 0) || turns.every((turn) => turn < 0);
        });
        if (inside) return out;
      }
      return Infinity;
    };
    const boards = words.filter(({ text }) => /HỒ SEN|SƠ ĐỒ|KHÔNG|KHU TẬP/.test(text));
    expect(boards).toHaveLength(6);
    for (const board of boards) expect(reached(board, 1), board.text).toBeLessThan(reached(board, -1));
  });

  it("paves no path under what stands in the park, and shuts a gate where the temple's path meets the hedge", () => {
    const bytes = buildGlb('park');
    const json = readGlbBytes(bytes);
    // Lawns and dirt lie lower than 5.5 mm: they may run on under anything.
    const paved = meshTriangles(json, bytes, 'ParkSurface').filter((points) => points.every(([, y]) => y > 0.0055 && y < 0.013));
    const covers = ([a, b, c], x, z) => {
      const side = (p, q) => (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0]);
      const [s, t, v] = [side(a, b), side(b, c), side(c, a)];
      return (s > 1e-6 && t > 1e-6 && v > 1e-6) || (s < -1e-6 && t < -1e-6 && v < -1e-6);
    };
    const over = [];
    for (const { id, art, centerM: [cx, , cz], halfExtentsM: [hx, , hz] } of parkLayout.solids) {
      if (!['hedge', 'tree-trunk', 'bench', 'bin', 'plants', 'lamp', 'shrub', 'sign', 'banyan'].includes(art)) continue;
      const steps = Math.ceil(hx / 0.1);
      const under = Array.from({ length: 2 * steps + 1 }, (_, i) => cx + hx * 0.98 * (i / steps - 1))
        .some((x) => [-0.9, 0.05, 0.9].some((k) => paved.some((points) => covers(points, x, cz + k * hz))));
      if (under) over.push(id);
    }
    // The banyan and the shrub beside it stand on bare earth.
    expect(over.filter((id) => id !== 'park-banyan')).toEqual([]);
    const { x, halfWidthM } = parkTemplePath;
    const drawn = meshPositions(json, bytes, 'GreenerySolids');
    for (const z of [19 - 0.045, 19.5 + 0.045]) for (const side of [-1, 1]) {
      expect(drawn.some((point) => Math.hypot(point[0] - x - side * halfWidthM, point[1] - 1.045, point[2] - z) < 1e-3),
        `gate post ${side} at ${z}`).toBe(true);
    }
  });

  it("starts the leaves of the park's bamboo and tree belt at many heights, not on one line", () => {
    const { hems } = parkArt(parkLayout);
    expect(new Set(hems.map(({ id }) => id)).size).toBeGreaterThan(25);
    for (const { id, heights } of hems) {
      if (heights.length < 6) continue;
      const middle = heights.reduce((sum, y) => sum + y, 0) / heights.length;
      const spreadM = Math.sqrt(heights.reduce((sum, y) => sum + (y - middle) ** 2, 0) / heights.length);
      expect(spreadM, id).toBeGreaterThan(0.2);
      // No long level stretch.
      const level = heights.slice(2).filter((y, i) => Math.max(y, heights[i], heights[i + 1]) - Math.min(y, heights[i], heights[i + 1]) < 0.12);
      expect(level.length / heights.length, id).toBeLessThan(0.2);
    }
  });

  it("paints the park's ground lower than lesson 3's coloured areas, which would let it show through", () => {
    // `REGION_LIFT_M` in lesson-scene.ts.
    const REGION_LIFT_M = 0.015;
    const bytes = buildGlb('park');
    const json = readGlbBytes(bytes);
    const { regions } = scenarios[3];
    for (const name of ['ParkSurface', 'LayBys']) {
      const high = meshPositions(json, bytes, name).filter(([x, y, z]) => y > REGION_LIFT_M - 0.001
        && Object.values(regions).some(({ centerM, halfWidthM, halfLengthM }) => Math.abs(x - centerM[0]) < halfLengthM
          && Math.abs(z - centerM[2]) < halfWidthM));
      expect(high, name).toEqual([]);
    }
  });

  it("draws the park's bamboo without a gap to see a car through, stems, leaves and all", () => {
    const bytes = buildGlb('park');
    const json = readGlbBytes(bytes);
    const triangles = meshTriangles(json, bytes, 'GreenerySolids');
    const bamboo = parkLayout.solids.filter(({ art }) => art === 'bamboo');
    expect(bamboo.length).toBeGreaterThan(30);
    const gaps = [];
    for (const { id, centerM, halfExtentsM } of bamboo) {
      for (const axis of [0, 2]) for (const sign of [-1, 1]) {
        const across = 2 - axis, plane = centerM[axis] + sign * halfExtentsM[axis];
        // What stands in this side's plane, give or take 1 cm.
        const sheets = triangles.filter((points) => points.every((point) => Math.abs(point[axis] - plane) < 0.01));
        for (let u = centerM[across] - halfExtentsM[across] + 0.02; u < centerM[across] + halfExtentsM[across]; u += 0.31) {
          for (let y = 0.05; y < 2 * halfExtentsM[1]; y += 0.47) {
            const covered = sheets.some(([a, b, c]) => {
              const side = (p, q) => (q[across] - p[across]) * (y - p[1]) - (q[1] - p[1]) * (u - p[across]);
              const [s, t, v] = [side(a, b), side(b, c), side(c, a)];
              return (s >= -1e-6 && t >= -1e-6 && v >= -1e-6) || (s <= 1e-6 && t <= 1e-6 && v <= 1e-6);
            });
            const out = [0, 0, 0];
            out[axis] = plane + sign * 0.02;
            out[across] = u;
            out[1] = y;
            // No need where the next clump goes on, or on the edge of the map.
            const joined = Math.abs(out[0]) > 45.5 || Math.abs(out[2]) > 26
              || bamboo.some((other) => out.every((value, k) => Math.abs(value - other.centerM[k]) <= other.halfExtentsM[k]));
            if (!covered && !joined) gaps.push(`${id} ${axis ? 'z' : 'x'} ${plane.toFixed(2)} at ${u.toFixed(2)}, ${y.toFixed(2)}`);
          }
        }
      }
    }
    expect(gaps.slice(0, 10)).toEqual([]);
    // Stems show all along: it is not a clipped hedge.
    const { stems } = parkArt(parkLayout);
    expect(stems).toBeGreaterThan(400);
  }, 60_000);

  it("dresses the park's bamboo in stems and leaves wherever a driver or the chase view can see it", () => {
    const bytes = buildGlb('park');
    const triangles = meshTriangles(readGlbBytes(bytes), bytes, 'GreenerySolids');
    const boxes = parkLayout.solids.filter(({ art }) => art === 'bamboo' || art === 'grove').map((solid) => ({ solid,
      low: solid.centerM.map((value, k) => value - solid.halfExtentsM[k]), high: solid.centerM.map((value, k) => value + solid.halfExtentsM[k]) }));
    const eyes = new Map();
    const chase = chaseEyes(parkLayout);
    for (const place of reachablePlaces(parkLayout, 1)) {
      for (const eye of [[place.x, 1.1, place.z], [place.x, 1.7, place.z], ...chase(place)]) eyes.set(eye.map(Math.round).join(), [...eye]);
    }
    const hides = ({ low, high }, from, to) => {
      let [enter, leave] = [0, 1];
      for (let k = 0; k < 3; k++) {
        const step = to[k] - from[k];
        if (Math.abs(step) < 1e-9) {
          if (from[k] < low[k] || from[k] > high[k]) return false;
          continue;
        }
        const [a, b] = [(low[k] - from[k]) / step, (high[k] - from[k]) / step];
        enter = Math.max(enter, Math.min(a, b));
        leave = Math.min(leave, Math.max(a, b));
        if (enter > leave) return false;
      }
      return true;
    };
    let last = boxes[0];
    const seen = (point) => {
      for (const eye of eyes.values()) {
        if (hides(last, eye, point)) continue;
        const hider = boxes.find((one) => hides(one, eye, point));
        if (!hider) return true;
        last = hider;
      }
      return false;
    };
    const bare = [];
    // Every hider is as high as the bamboo: what is seen of a side is seen from the ground to the top.
    let looked = 0;
    for (const { solid: { id, art, centerM, halfExtentsM } } of boxes) {
      if (art !== 'bamboo') continue;
      for (const axis of [0, 2]) for (const sign of [-1, 1]) {
        const across = 2 - axis, plane = centerM[axis] + sign * halfExtentsM[axis], topM = 2 * halfExtentsM[1];
        const outOf = (point) => sign * (point[axis] - plane);
        const near = triangles.filter((points) => points.every((point) => outOf(point) > -1 && outOf(point) < 1.2
          && Math.abs(point[across] - centerM[across]) < halfExtentsM[across] + 0.6));
        const stems = near.filter((points) => points.every((point) => outOf(point) > 0.005 && outOf(point) < 0.06 && point[1] < 4.1)
          && Math.max(...points.map(([, y]) => y)) - Math.min(...points.map(([, y]) => y)) > 1);
        const leaves = near.filter((points) => points.some((point) => outOf(point) > 0.02 && point[1] > 4.1));
        const steps = Math.max(1, Math.round(2 * halfExtentsM[across] / 0.5));
        for (let i = 0; i < steps; i++) {
          const u = centerM[across] + halfExtentsM[across] * ((2 * i + 1) / steps - 1);
          if (!seen([0, 1, 2].map((k) => (k === 1 ? 5 : k === axis ? plane + sign * 0.1 : u)))) continue;
          looked++;
          const covers = ([a, b, c]) => {
            const side = (p, q) => (q[across] - p[across]) * (5 - p[1]) - (q[1] - p[1]) * (u - p[across]);
            const turns = [side(a, b), side(b, c), side(c, a)];
            return turns.every((turn) => turn >= 0) || turns.every((turn) => turn <= 0);
          };
          const missing = [
            [stems.some((points) => points.some((point) => Math.abs(point[across] - u) < 0.9)), 'stems'],
            [leaves.some(covers), 'leaves'],
            [leaves.some((points) => points.some((point) => point[1] > topM + 0.05 && Math.abs(point[across] - u) < 0.9)), 'a ragged top'],
          ].filter(([there]) => !there).map(([, what]) => what);
          if (missing.length) bare.push(`${id} ${axis ? 'z' : 'x'} ${plane.toFixed(1)} at ${u.toFixed(1)}: no ${missing.join(', ')}`);
        }
      }
    }
    expect(looked).toBeGreaterThan(150);
    expect(bare).toEqual([]);
  }, 60_000);

  it("fills the park's pond to its stone edge, and grows lotus only in the water", () => {
    const bytes = buildGlb('park');
    const { x, z, halfX, halfZ, cutM } = parkPond;
    const inPond = (px, pz) => Math.abs(px - x) <= halfX + 1e-6 && Math.abs(pz - z) <= halfZ + 1e-6
      && Math.abs(px - x) + Math.abs(pz - z) <= halfX + halfZ - cutM + 1e-6;
    const water = meshPositions(readGlbBytes(bytes), bytes, 'ParkSurface');
    for (const [sx, sz] of [[halfX, halfZ - cutM], [halfX - cutM, halfZ]]) {
      for (const [kx, kz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        expect(water.some(([px, , pz]) => Math.hypot(px - x - kx * sx, pz - z - kz * sz) < 1e-3), `${sx * kx}, ${sz * kz}`).toBe(true);
      }
    }
    for (const { id, centerM, halfExtentsM } of parkLayout.solids.filter(({ art }) => art === 'lotus')) {
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        expect(inPond(centerM[0] + sx * halfExtentsM[0], centerM[2] + sz * halfExtentsM[2]), id).toBe(true);
      }
    }
  });

  it('warns two-way drivers of the school and its zebra while they are still coming to them', () => {
    const { words, roadWords, furniture } = twoWayArt(twoWayLayout);
    const { zebraX, zebraHalfWidthM } = twoWayCrossings;
    /** Which way along x a sign's plate faces: the normal of its paint. */
    const plateFacing = (id, paint) => {
      const { centerM: [x, , z] } = twoWayLayout.solids.find((solid) => solid.id === `two-way-sign-${id}`);
      const plates = furniture.filter(({ color, points }) => color === paint
        && points.every((point) => Math.hypot(point[0] - x, point[2] - z) < 0.6));
      expect(plates.length, id).toBeGreaterThan(0);
      return plates.map(({ points: [a, b, c] }) => ({ name: id, x,
        heading: -Math.sign((b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1])) }));
    };
    const banners = words.filter(({ text }) => /TRƯỜNG HỌC ĐI CHẬM/.test(text));
    expect(banners).toHaveLength(1);
    expect(roadWords.map(({ text }) => text)).toEqual(['CHẬM', 'CHẬM']);
    // Whoever reads a board drives against the way it faces.
    const warnings = [...banners.map(({ text, at, sign }) => ({ name: text, x: at[0], heading: -sign })), ...roadWords.map(
      ({ text, x, heading }) => ({ name: text, x, heading })),
    ...plateFacing('children', palette.flagYellow), ...plateFacing('zebra', palette.trafficBlue)];
    for (const { name, x, heading } of warnings) {
      expect(heading * (zebraX - x), `${name} at ${x}`).toBeGreaterThan(zebraHalfWidthM + 2);
    }
    // Cars keep to the right, and the word lies in their own lane.
    for (const { z, heading } of roadWords) expect(Math.sign(z)).toBe(heading);
  });

  it('hangs the school banner where a learner can read it for 10 m of the drive, and not over lesson 8', () => {
    const { words } = twoWayArt(twoWayLayout);
    const banner = words.find(({ text }) => text === 'TRƯỜNG HỌC ĐI CHẬM');
    const { at: [bannerX, baseY, bannerZ], widthM, capM } = banner;
    // Marks stand over the letters and dots hang under them.
    const [bottomY, topY] = [baseY - 0.34 * capM, baseY + 1.58 * capM];
    expect(bottomY).toBeGreaterThan(3.5);
    const { centerM: [lessonX], halfLengthM } = scenarios[8].drivingBounds;
    expect(Math.abs(bannerX - lessonX) - halfLengthM).toBeGreaterThan(2.55);
    // 12 pixels tall on a picture 720 high, at the driver's 60 degrees.
    const readableM = capM * 360 / Math.tan(Math.PI / 6) / 12;
    const bytes = buildGlb('two-way'), json = readGlbBytes(bytes);
    const triangles = drawnMeshes(json).filter((name) => name !== 'Ground')
      .flatMap((name) => meshTriangles(json, bytes, name)).filter((points) => points.some(([x]) => x > -26 && x < bannerX - 0.05));
    const sub = (a, b) => a.map((value, axis) => value - b[axis]);
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    /** Whether a triangle stands between an eye and a point of the banner. */
    const hides = ([a, b, c], eye, ray) => {
      const [ab, ac, from] = [sub(b, a), sub(c, a), sub(eye, a)], p = cross(ray, ac), det = dot(ab, p);
      if (Math.abs(det) < 1e-9) return false;
      const u = dot(from, p) / det, q = cross(from, ab), v = dot(ray, q) / det, t = dot(ac, q) / det;
      return u >= 0 && v >= 0 && u + v <= 1 && t > 0.001 && t < 0.998;
    };
    const { spawn } = twoWayLayout;
    for (const { id, centerOfMassHeightM, driverEyeLocalM: [side, up, forward] } of Object.values(profiles)) {
      let [readM, chaseM] = [0, 0];
      for (let x = spawn.x; x < bannerX; x += 0.5) {
        // The learner has pulled out to the centre line by the parked row; heading +X, the right is +Z.
        const z = x < -19 ? 1.5 : Math.max(0, 1.5 - (x + 19) * 0.375);
        const eye = [x - forward, centerOfMassHeightM + up, z + side], awayM = bannerX - eye[0];
        // The windscreen's top edge is about 19 degrees up in the taller car.
        const upTop = (topY - eye[1]) / awayM;
        // The mirror inside hides what is far to the right and high up.
        const behindMirror = (bannerZ + widthM / 2 - eye[2]) / awayM > 0.41 && upTop > 0.17;
        const seen = [-0.5, 0, 0.5].every((s) => [bottomY, topY].every((y) => {
          const ray = sub([bannerX, y, bannerZ + s * widthM], eye);
          return !triangles.some((triangle) => hides(triangle, eye, ray));
        }));
        if (awayM > 0 && upTop < 0.34 && !behindMirror && seen && awayM < readableM) readM += 0.5;
        // The chase camera, 5 m behind and 2.5 m up, looks down at the car: its view ends just over the horizon.
        const slope = (topY - centerOfMassHeightM - 2.5) / (bannerX - x + 5);
        if (Math.atan(slope) < Math.PI / 6 - Math.atan(0.5)) chaseM += 0.5;
      }
      expect(readM, `${id} from the driver's seat`).toBeGreaterThanOrEqual(10);
      expect(chaseM, `${id} from behind`).toBeGreaterThanOrEqual(8);
    }
    expect(bannerX).toBeLessThan(twoWayCrossings.zebraX - twoWayCrossings.zebraHalfWidthM);
  }, 60_000);

  it('shows in each shop what its sign says, and dresses only where clothes are sold', () => {
    const TRADES = {
      window: /^ÁO DÀI$/, food: /^(BÁNH CUỐN|TRÀ SỮA|BÚN .+|PHỞ .+|CƠM .+|BIA HƠI)$/, clinic: /^NHA KHOA$/, phones: /^ĐIỆN THOẠI$/,
      salon: /^(GỘI ĐẦU|CẮT TÓC)$/, glasses: /^KÍNH MẮT$/, cakes: /^BÁNH NGỌT$/,
      goods: /^(HOA QUẢ|TRÁI CÂY|RAU SẠCH|GẠO SẠCH|TẠP HÓA|SÁCH VỞ|VĂN PHÒNG PHẨM|GIÀY DÉP|ĐỒ .+|SỬA XE .+|RỬA XE)$/,
    };
    for (const fronts of [alleyFronts, twoWayFronts]) {
      const shops = Object.values(fronts).flat().filter(([kind]) => kind === 'shop');
      expect(shops.length).toBeGreaterThan(5);
      for (const [, , { kind, text }] of shops) expect(text, `the ${kind} display`).toMatch(TRADES[kind]);
    }
    // The heads of the dressed stands, as drawn, and the board over each.
    const dressed = [alleyArt(alleyLayout), twoWayArt(twoWayLayout)].flatMap(({ lit, words }) => lit
      .filter(({ points }) => points.every(([, y]) => Math.abs(y - 1.89) > 0.099 && Math.abs(y - 1.89) < 0.101))
      .map(({ points: [[x, , z]] }) => words.filter(({ at }) => at[1] > 2.9).reduce((best, word) =>
        (Math.hypot(word.at[0] - x, word.at[2] - z) < Math.hypot(best.at[0] - x, best.at[2] - z) ? word : best)).text));
    expect(dressed.length).toBeGreaterThan(0);
    for (const text of dressed) expect(text).toMatch(/^(ÁO DÀI|MAY ĐO|MAY)$/);
  });

  it.each([['alley', alleyLayout, alleyArt, 1], ['two-way', twoWayLayout, twoWayArt, 7]])(
    'lights what every stall and cart of the %s sells, so that none is a black shape at night', (_id, layout, artOf, least) => {
      const { lit } = artOf(layout);
      const sellers = layout.solids.filter(({ art }) => art === 'stall' || art === 'cart');
      expect(sellers.length).toBeGreaterThanOrEqual(least);
      for (const solid of sellers) {
        // Under the roof, where the lamp itself hides: how much shines, seen from the road.
        const areaM2 = lit.filter(({ points }) => points.every((point) => point[1] < 2.05
          && toBoxLocal(solid, point).every((value, axis) => Math.abs(value) <= solid.halfExtentsM[axis] + 0.05)))
          .reduce((sum, { points }) => sum + Math.abs(points.reduce((twice, [x, y, z], i) => {
            const [nx, ny, nz] = points[(i + 1) % points.length], along = solid.id.startsWith('alley') ? [z, nz] : [x, nx];
            return twice + along[0] * ny - along[1] * y;
          }, 0)) / 2, 0);
        expect(areaM2, solid.id).toBeGreaterThan(0.15);
      }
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
