import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { scenarios } from '../lessons/scenarios.ts';
import { buildGlb } from '../../tools/generate-assets.mjs';
import { carparkArrows, carparkBoards, carparkSigns, carparkWords } from '../../tools/asset-designs/carpark.mjs';
import { ambientSchedules } from './actor-schedules.ts';
import { environmentDimensions } from './environments.ts';
import {
  CARPARK_FLOORS_Y, carparkBuilding, carparkCoreDoors, carparkCrossings, carparkDownRamps, carparkLayout, carparkRamps,
  carparkStreet,
} from './maps/carpark.ts';
import { toBoxLocal, topSurfaceY } from './oriented-box.ts';
import {
  CANOPY_BASE_M, childNames, drawnMeshes, floatingParts, meshPositions, meshTriangles, readGlbBytes, triangleCount,
} from './generate-assets-test-utils.mjs';

describe('the detail of the car park (issue #117)', () => {
  const bytes = buildGlb('carpark');
  const json = readGlbBytes(bytes);
  const drawn = drawnMeshes(json);
  const { solids } = carparkLayout;
  const [L0, L1, L2] = CARPARK_FLOORS_Y;
  /** Paint lies on the floors; `FreeDriveArt` holds some of it, beside what hangs. */
  const PAINT = ['FloorPaint'];
  const grounds = solids.filter(({ kind }) => kind === 'ground');
  const standing = solids.filter(({ kind }) => kind === 'obstacle');
  /** The floor under a point: the deck, ramp or ground nearest below it. */
  const floorUnder = (x, y, z) => Math.max(0, ...grounds.map((solid) => topSurfaceY(solid, x, z))
    .filter((top) => top !== null && top <= y + 1e-3));
  const inBox = (solid, point, slack) => toBoxLocal(solid, point)
    .every((value, axis) => Math.abs(value) <= solid.halfExtentsM[axis] + slack);
  /** Whether a point is in a solid, or stands right over one, where nobody is. */
  const heldBy = (solid, [x, y, z], slack) => inBox(solid, [x, y, z], slack)
    || (!solid.pitchRad && y > solid.centerM[1] && y - solid.centerM[1] - solid.halfExtentsM[1] < 2.2
      && inBox(solid, [x, solid.centerM[1], z], slack));

  it('draws few meshes and at most 30,000 triangles', () => {
    expect(drawn.length).toBeLessThanOrEqual(7);
    expect(triangleCount(json)).toBeLessThanOrEqual(30_000);
  });

  it('keeps everything on the map, and in a solid, over head height or flat on a floor', () => {
    const [halfX, topY, halfZ] = environmentDimensions.carpark.map((size, axis) => (axis === 1 ? size : size / 2));
    const stray = [];
    for (const name of drawn.filter((item) => item !== 'Ground')) {
      for (const point of meshPositions(json, bytes, name)) {
        const [x, y, z] = point, over = y - floorUnder(x, y, z);
        const onMap = Math.abs(x) <= halfX + 1e-4 && Math.abs(z) <= halfZ + 1e-4 && y <= topY + 1e-4;
        const painted = over >= -1e-3 && over <= 0.03;
        const inPlace = PAINT.includes(name) ? painted : painted || over >= CANOPY_BASE_M - 1e-3
          || solids.some((solid) => inBox(solid, point, 0.0451)) || standing.some((solid) => heldBy(solid, point, 0.0451));
        if (!onMap || !inPlace) stray.push(`${name} ${point.map((value) => value.toFixed(3))}`);
      }
    }
    expect(stray.slice(0, 10)).toEqual([]);
  });

  it('turns all its floor paint up to the light', () => {
    // Lines are thin boxes: their undersides lie on the floor itself, and only they may look down.
    const under = meshTriangles(json, bytes, 'FloorPaint')
      .filter(([a, b, c]) => a[1] - floorUnder(...a) > 2.5e-3 && (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) < -1e-6);
    expect(under.slice(0, 5)).toEqual([]);
  });

  it('leaves 2.2 m under everything drawn, on every deck and ramp, wherever a car or a walker can be', () => {
    const STEP_M = 0.2;
    const low = new Set();
    let looked = 0;
    for (const name of drawn.filter((item) => item !== 'Ground' && !PAINT.includes(item))) {
      for (const [a, b, c] of meshTriangles(json, bytes, name)) {
        const area = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
        if (Math.abs(area) < 1e-9) continue;
        const range = (axis) => [Math.ceil(Math.min(a[axis], b[axis], c[axis]) / STEP_M),
          Math.floor(Math.max(a[axis], b[axis], c[axis]) / STEP_M)];
        const [i0, i1] = range(0), [j0, j1] = range(2);
        for (let i = i0; i <= i1; i++) {
          for (let j = j0; j <= j1; j++) {
            const x = i * STEP_M, z = j * STEP_M;
            // Where cars and walkers are: the building with its strips, and the street.
            if (z < -21.75 || z > 30 || x > 22.35 || (z < 22 && x < -17.75)) continue;
            const u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / area;
            const v = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / area;
            if (u < 0 || v < 0 || u + v > 1) continue;
            const y = a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]), over = y - floorUnder(x, y, z);
            looked += 1;
            if (over <= 0.03 || over >= CANOPY_BASE_M - 1e-3) continue;
            if (!solids.some((solid) => inBox(solid, [x, y, z], 0.0451))
              && !standing.some((solid) => heldBy(solid, [x, y, z], 0.0451))) {
              low.add(`${name} ${x.toFixed(1)}, ${y.toFixed(2)}, ${z.toFixed(1)}`);
            }
          }
        }
      }
    }
    expect(looked).toBeGreaterThan(100_000);
    expect([...low].slice(0, 10)).toEqual([]);
  });

  it('leaves nothing floating', () => {
    const upright = drawn.filter((name) => name !== 'Ground' && !PAINT.includes(name))
      .flatMap((name) => meshTriangles(json, bytes, name).map((points) => ({ name, points })))
      .filter(({ points }) => !points.every(([x, y, z]) => y - floorUnder(x, y, z) < 0.03));
    expect(floatingParts(upright, solids).slice(0, 10)).toEqual([]);
  });

  it('draws in the bounds of lesson 7 exactly what was there before, under the deck over it', () => {
    const { centerM: [cx, , cz], halfWidthM, halfLengthM } = scenarios[7].drivingBounds;
    const reaches = (points) => [[0, cx - halfWidthM, cx + halfWidthM], [1, 0, 2.56], [2, cz - halfLengthM, cz + halfLengthM]]
      .every(([axis, from, to]) => Math.max(...points.map((point) => point[axis])) >= from + (axis === 1 ? 0 : 1e-6)
        && Math.min(...points.map((point) => point[axis])) < to);
    const free = childNames(json, 'FreeDriveOnly');
    const seen = drawn.filter((name) => !free.includes(name)).flatMap((name) => meshTriangles(json, bytes, name))
      .filter(reaches).filter((points) => points.some(([, y]) => y > 1e-4))
      .map((points) => points.map((point) => point.map((value) => (Math.round(value * 1000) / 1000 + 0).toFixed(3)).join())
        .sort().join(' ')).sort();
    expect(seen).toHaveLength(472);
    // The bay lines, the arrow, the pillars, the beams and the deck as the car park of issue #53 had them.
    expect(createHash('sha256').update(seen.join('\n')).digest('hex')).toBe('b53e0f35e8c58055d3e83969de7be38fa2f5556e0750d7a5d4d0d16d1cde2088');
  });

  const signedTurn = (from, to) => Math.atan2(from[0] * to[1] - from[1] * to[0], from[0] * to[0] + from[1] * to[1]);
  /** The ways cars take: the traffic's and the tour's, each as legs with their length and direction. */
  const ways = [...ambientSchedules.carpark.map(({ actor }) => actor).filter(({ kind }) => kind === 'car')
    .map(({ path, pathY }) => path.map(([x, z], i) => [x, z, pathY?.[i] ?? 0])), carparkLayout.route.map(([x, z, y = 0]) => [x, z, y])]
    .map((way) => way.slice(1).map((to, i) => {
      const from = way[i], length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1e-9;
      return { from, to, length, ahead: [(to[0] - from[0]) / length, (to[1] - from[1]) / length] };
    }));
  /** What a car heading `heading` at `gone` metres before the end of leg `i` does within `reachM`, and where. */
  const onwardFrom = (legs, i, heading, gone, reachM) => {
    for (let k = i + 1; k < legs.length && gone < reachM; k++) {
      const turned = signedTurn(heading, legs[k].ahead);
      if (Math.abs(turned) > 1.2) return { onward: turned > 0 ? 'right' : 'left', gone };
      gone += legs[k].length;
    }
    return { onward: 'ahead', gone };
  };

  it('points every arrow the way the circuit runs on its deck, and names each way on at the junction ahead', () => {
    const JUNCTION_M = 13;
    expect(carparkArrows.length).toBeGreaterThan(20);
    for (const { x, z, y, yawRad, turn } of carparkArrows) {
      const name = `${turn} arrow at ${x}, ${y}, ${z}`, heading = [-Math.sin(yawRad), -Math.cos(yawRad)];
      const found = [];
      for (const legs of ways) {
        legs.forEach(({ from, to, length, ahead }, i) => {
          const t = Math.max(0, Math.min(length, (x - from[0]) * ahead[0] + (z - from[1]) * ahead[1])) / length;
          const [px, pz, py] = from.map((value, axis) => value + t * (to[axis] - value));
          if (Math.hypot(px - x, pz - z) > 1 || Math.abs(py - y) > 0.2) return;
          const along = ahead[0] * heading[0] + ahead[1] * heading[1];
          // Ways cross at the junctions; along the same line they all go the arrow's way.
          if (Math.abs(along) < 0.8) return;
          expect(along, name).toBeGreaterThan(0.8);
          found.push(onwardFrom(legs, i, heading, (1 - t) * length, JUNCTION_M));
        });
      }
      // What turns only at a later junction goes straight on at this one.
      const nearest = Math.min(...found.map(({ gone }) => gone));
      const onwards = new Set(found.map(({ onward, gone }) => (gone > nearest + 4 ? 'ahead' : onward)));
      expect([...onwards].sort().join('-'), name).toBe(turn);
    }
    // Drawn where the list says, one arrow each.
    const paint = [...PAINT, 'FreeDriveArt'].flatMap((name) => meshPositions(json, bytes, name));
    for (const { x, z, y } of carparkArrows) {
      expect(paint.filter((p) => Math.hypot(p[0] - x, p[2] - z) < 2.2 && Math.abs(p[1] - y) < 0.35).length,
        `paint at ${x}, ${z}`).toBeGreaterThanOrEqual(7);
    }
  });

  /** Every board with an arrow, on a wall or over a lane: where it is, and which way its reader heads. */
  const pointing = [
    ...carparkSigns.filter(({ arrow }) => arrow).map(({ shows, arrow, x, y, z, axis, sign }) => ({ shows, arrow, at: [x, y, z], axis, sign })),
    ...carparkBoards.filter(({ arrow }) => arrow).map(({ text, ...board }) => ({ ...board, shows: text })),
  ];

  it('points no board against the circuit: cars that come up to it do go that way, to what it names', () => {
    expect(pointing.length).toBeGreaterThan(6);
    const wrong = [];
    for (const { shows, arrow, at: [x, y, z], axis, sign } of pointing) {
      const name = `${shows} ${arrow} at ${x}, ${y}, ${z}`, deckY = CARPARK_FLOORS_Y.findLast((floor) => floor <= y);
      const heading = axis === 0 ? [-sign, 0] : [0, -sign], found = [];
      for (const legs of ways) {
        legs.forEach(({ from, to, length, ahead }, i) => {
          if (ahead[0] * heading[0] + ahead[1] * heading[1] < 0.95 || length < 0.5) return;
          // Read from up to 13 m before it, out of the lane beside it or the one that ends at it.
          const before = (point) => (x - point[0]) * heading[0] + (z - point[1]) * heading[1];
          const aside = Math.abs((x - from[0]) * heading[1] - (z - from[1]) * heading[0]);
          if (aside > 3 || Math.abs(from[2] - deckY) > 0.2 || before(from) < 1 || before(to) > 13) return;
          // A turn more than 5 m past it is the next junction's.
          const start = Math.max(0, before(from) - 13), { onward } = onwardFrom(legs, i, heading, length - start, before(from) - start + 5);
          const later = legs.slice(i).map((leg) => leg.to);
          const next = later.find((point) => Math.abs(point[2] - deckY) > 1);
          const leads = { 'LỐI LÊN': next?.[2] > deckY, 'LỐI XUỐNG': next?.[2] < deckY,
            'LỐI RA': next ? next[2] < deckY : later.some((point) => point[1] > carparkStreet.gateZ) }[shows];
          found.push({ onward, leads });
        });
      }
      if (!found.some(({ onward, leads }) => onward === arrow && leads)) wrong.push(`${name}: cars go ${found.map(({ onward }) => onward)}`);
    }
    expect(wrong).toEqual([]);
  });

  it('keeps every sign and wall board clear of what it is not fixed to', () => {
    const boards = [
      ...carparkSigns.map(({ shows, x, y, z, axis, sign, widthM, colors }) => ({ name: `${shows} at ${x}, ${y}, ${z}`, x, z, axis, sign,
        half: colors ? widthM / 2 : 0.33, ys: [y, y + (colors ? 0.33 : 0.66)], round: !colors, before: 0.05 })),
      ...carparkBoards.map(({ text, at: [x, y, z], axis, sign, widthM, heightM }) => ({ name: `${text} at ${x}, ${y}, ${z}`, x, z, axis, sign,
        half: widthM / 2, ys: [y, y + heightM], round: false, before: 0.05 })),
    ];
    const triangles = drawn.filter((name) => name !== 'Ground').flatMap((name) => meshTriangles(json, bytes, name));
    const cut = new Set();
    for (const { name, x, z, axis, sign, half, ys: [y0, y1], round, before } of boards) {
      const along = 2 - axis, centre = [x, z][along / 2], plane = [x, z][axis / 2], middle = (y0 + y1) / 2;
      const inside = (s, up) => (round ? Math.hypot(s - centre, up - middle) < half - 0.01
        : Math.abs(s - centre) < half - 0.01 && up > y0 + 0.01 && up < y1 - 0.01);
      // In no solid: its face, over the whole of it.
      for (let i = 0; i <= 12; i++) {
        for (let k = 0; k <= 8; k++) {
          const s = centre + half * (i / 6 - 1), up = y0 + (y1 - y0) * k / 8;
          if (!inside(s, up)) continue;
          const point = axis === 0 ? [plane + sign * before, up, s] : [s, up, plane + sign * before];
          for (const { id } of solids.filter((solid) => inBox(solid, point, 0))) cut.add(`${name} is in ${id}`);
        }
      }
      // And nothing drawn passes through it: no edge of a triangle comes from before it to behind it.
      const depth = (point) => (point[axis] - plane) * sign;
      const through = triangles.some((points) => {
        const depths = points.map(depth);
        if (Math.max(...depths) < 0.08 || Math.min(...depths) > -0.08) return false;
        const crossing = points.flatMap((a, i) => {
          const b = points[(i + 1) % 3], [da, db] = [depths[i], depths[(i + 1) % 3]];
          if (da * db >= 0) return [];
          const t = da / (da - db);
          return [[a[along] + t * (b[along] - a[along]), a[1] + t * (b[1] - a[1])]];
        });
        return crossing.length === 2 && Array.from({ length: 41 }, (_, i) => i / 40)
          .some((t) => inside(crossing[0][0] + t * (crossing[1][0] - crossing[0][0]), crossing[0][1] + t * (crossing[1][1] - crossing[0][1])));
      });
      if (through) cut.add(`${name} is cut by a part`);
    }
    expect([...cut]).toEqual([]);
  });

  it('names both ways up and down, the way out, and closes the wrong end of each ramp', () => {
    const { laneX: up, footZ, headZ } = carparkRamps, { laneX: down } = carparkDownRamps;
    // Over the lane or on the walls beside it.
    const over = (shows, y, laneX, z, sign) => carparkSigns.filter((sign_) => sign_.shows === shows && sign_.sign === sign
      && sign_.axis === 2 && sign_.x > laneX[0] - 0.4 && sign_.x < laneX[1] + 0.4 && sign_.y - y >= 2.2 - 1e-9 && sign_.y - y < 2.9
      && Math.abs(sign_.z - z) < 1.6);
    for (const y of [L0, L1]) {
      expect(over('LỐI LÊN', y, up, footZ, 1), `up from ${y}`).not.toHaveLength(0);
      expect(over('no-entry', y, down, footZ, 1), `foot of the way down on ${y}`).not.toHaveLength(0);
    }
    for (const y of [L1, L2]) {
      expect(over('LỐI XUỐNG', y, down, headZ, -1), `down from ${y}`).not.toHaveLength(0);
      expect(over('no-entry', y, up, headZ, -1), `head of the way up on ${y}`).not.toHaveLength(0);
    }
    expect(over('LỐI RA', L0, down, carparkStreet.gateZ, -1)).toHaveLength(1);
  });

  it('writes each word on a wall or a board, readable from open floor in front of it', () => {
    expect(carparkWords.length).toBeGreaterThan(12);
    for (const { text, at: [x, y, z], axis, sign, widthM, capM, board } of carparkWords) {
      const point = (s, up, out) => (axis === 0 ? [x + sign * out, y + up, z - sign * s] : [x + sign * s, y + up, z + sign * out]);
      for (const s of [-widthM / 2, 0, widthM / 2]) {
        for (const up of [0, capM]) {
          const inWall = (out) => standing.some((solid) => inBox(solid, point(s, up, out), 0));
          if (!board) expect(inWall(-0.06), `behind ${text}`).toBe(true);
          expect(inWall(0.06), `before ${text}`).toBe(false);
        }
      }
      for (const digits of text.match(/[\d ]{7,}/g) ?? []) expect(digits.trim(), text).toMatch(/^000/);
    }
  });

  it('lets a driver see into both ticket windows, as far as the lit wall behind the cashier', () => {
    const windows = carparkWords.filter(({ text }) => text === 'VÉ XE');
    expect(windows).toHaveLength(2);
    const triangles = drawn.flatMap((name) => meshTriangles(json, bytes, name));
    for (const { at: [plane, , z], sign } of windows) {
      /** How far behind the wall a level look at the window, `s` along it and `y` up, first meets something. */
      const depthAt = (s, y) => Math.min(...triangles.flatMap(([a, b, c]) => {
        const [u, v, w] = [[b, c], [c, a], [a, b]].map(([p, q]) => (p[2] - z - s) * (q[1] - y) - (p[1] - y) * (q[2] - z - s));
        const area = u + v + w;
        if (Math.abs(area) < 1e-9 || [u, v, w].some((part) => part / area < 0)) return [];
        const depth = (plane - (u * a[0] + v * b[0] + w * c[0]) / area) * sign;
        return depth > -1 ? [depth] : [];
      }));
      const depths = [-0.55, -0.3, -0.07, 0.13, 0.41, 0.57].flatMap((s) => [1.07, 1.21, 1.43, 1.71].map((y) => depthAt(s, y)));
      expect(Math.min(...depths), `the nearest thing in the window at ${plane}`).toBeGreaterThan(0.3);
      expect(Math.max(...depths), `the back of the window at ${plane}`).toBeCloseTo(0.5, 3);
    }
  });

  it('paints the ground of each row of motorbikes in the mode that has the bikes', () => {
    const rows = carparkLayout.props.filter(({ kind }) => kind === 'motorbike');
    const pads = { true: meshTriangles(json, bytes, 'FreeDriveArt'), false: meshTriangles(json, bytes, 'FloorPaint') };
    const under = (triangles, { x, z, y = 0 }) => triangles.some((points) => points.every((p) => Math.abs(p[1] - y) < 0.02)
      && Math.min(...points.map((p) => p[0])) < x && Math.max(...points.map((p) => p[0])) > x
      && Math.min(...points.map((p) => p[2])) < z && Math.max(...points.map((p) => p[2])) > z);
    expect(rows.some(({ freeDriveOnly }) => freeDriveOnly)).toBe(true);
    for (const bike of rows) {
      const { id, freeDriveOnly = false } = bike;
      expect([under(pads[freeDriveOnly], bike), under(pads[!freeDriveOnly], bike)], id).toEqual([true, false]);
    }
  });

  it('paints the crossings where walkers cross, and draws the core\'s doors where they come out', () => {
    const triangles = meshTriangles(json, bytes, 'FloorPaint');
    for (const { y, z, widthM, x: [x0, x1] } of carparkCrossings) {
      const on = triangles.filter((points) => points.every(([px, py, pz]) => Math.abs(py - y) < 0.03 && px > x0 - 1e-6 && px < x1 + 1e-6
        && Math.abs(pz - z) <= widthM / 2 + 1e-6));
      expect(on.length, `crossing at ${y}, ${z}`).toBeGreaterThanOrEqual(8);
    }
    const doors = meshPositions(json, bytes, 'StructureSolids')
      .filter(([x]) => x > carparkCoreDoors.x + 0.01 && x < carparkCoreDoors.x + 0.046);
    for (const y of CARPARK_FLOORS_Y) {
      const leaf = doors.filter((point) => point[1] >= y && point[1] < y + 2.25 && point[2] > -15.9 && point[2] < -14.3);
      const zs = leaf.map(([, , z]) => z);
      expect(Math.min(...zs), `door on ${y}`).toBeLessThanOrEqual(carparkCoreDoors.z[0] - 0.3);
      expect(Math.max(...zs), `door on ${y}`).toBeGreaterThanOrEqual(carparkCoreDoors.z[1] + 0.3);
      expect(Math.max(...leaf.map((point) => point[1])) - y).toBeGreaterThan(1.9);
    }
  });

  it('closes the view all round: houses past every side of the building', () => {
    const houses = solids.filter(({ id }) => /^carpark-(house|front)-/.test(id));
    const covers = (axis, at, side) => houses.some(({ centerM, halfExtentsM }) => Math.abs(centerM[axis] - at) <= halfExtentsM[axis]
      && side(centerM[2 - axis]));
    for (let z = -21.5; z < 22; z += 0.5) {
      expect(covers(2, z, (x) => x < -carparkBuilding.halfX), `west at ${z}`).toBe(true);
      expect(covers(2, z, (x) => x > carparkBuilding.halfX), `east at ${z}`).toBe(true);
    }
    for (let x = -22.5; x < 23; x += 0.5) expect(covers(0, x, (z) => z < -carparkBuilding.halfZ), `north at ${x}`).toBe(true);
  });
});
