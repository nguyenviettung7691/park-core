import { describe, expect, it } from 'vitest';
import { buildGlb } from '../../tools/generate-assets.mjs';
import { environmentDimensions } from './environments.ts';
import { profiles } from '../vehicle/profiles.ts';
import { ambientSchedules } from './actor-schedules.ts';
import { floorHeightAt } from './floor-profile.ts';
import { polygonsOverlap } from './footprint.ts';
import { basement, basementFloor, basementLayout } from './maps/basement.ts';
import { toBoxLocal } from './oriented-box.ts';
import {
  basementArrows, basementSigns, basementWords, bayNames,
} from '../../tools/asset-designs/basement.mjs';
import {
  readGlbBytes, triangleCount, CANOPY_BASE_M, childNames, meshPositions, meshTriangles, drawnMeshes, lowestOver,
} from './generate-assets-test-utils.mjs';

describe('layout maps (issues #52, #117) and the carpark (issue #53)', () => {
  describe('the basement (issue #117)', () => {
    const bytes = buildGlb('garage');
    const json = readGlbBytes(bytes);
    const points = (name) => meshPositions(json, bytes, name);
    const triangles = (name) => meshTriangles(json, bytes, name);
    const floorAt = (x, z) => floorHeightAt(basementFloor, x, z);
    /**
     * The round mirrors, 0.9 m with their rims under a ceiling of 3 m, hang a little lower than all else (#202): over
     * corners by the walls, and still well over every car and walker.
     */
    const MIRROR_BASE_M = 2.05;
    const ofMirror = (x, z) => basementLayout.roundMirrors.some(({ at }) => Math.hypot(x - at[0], z - at[2]) < 0.5);
    const drawn = drawnMeshes(json);
    const PAINT = ['BayLines', 'RoadMarkings'];
    const { solids } = basementLayout;
    const inPlan = ({ centerM, halfExtentsM }, x, z, slack) => Math.abs(x - centerM[0]) <= halfExtentsM[0] + slack
      && Math.abs(z - centerM[2]) <= halfExtentsM[2] + slack;
    const inSolid = (solid, point) => toBoxLocal(solid, point)
      .every((value, axis) => Math.abs(value) <= solid.halfExtentsM[axis] + 0.0451);
    /** Behind the lobby's glass, where nobody goes. */
    const inLobby = ([x, y, z]) => x >= 3 && x <= 11 && z >= basement.southAisleZ[1] && z <= 26.8 && y >= 0 && y <= 3;
    const barriers = solids.filter(({ art }) => art === 'bollard');

    it('draws at most 9 meshes, so that the whole scene fits the 100 draw calls from anywhere', () => {
      expect(drawn.length).toBeLessThanOrEqual(9);
      expect(triangleCount(json)).toBeLessThanOrEqual(30_000);
    });

    it('keeps everything inside a solid, over every head, or flat on the floor', () => {
      expect(drawn).toEqual(expect.arrayContaining(PAINT));
      const [halfX, topY, halfZ] = environmentDimensions.garage.map((size, axis) => (axis === 1 ? size : size / 2));
      for (const name of drawn.filter((item) => item !== 'Ground')) {
        for (const point of points(name)) {
          const [x, y, z] = point, over = y - floorAt(x, z);
          // Earth beside the outer walls, for the overhead inset alone.
          if (name === 'StructureSolids' && Math.abs(x) >= halfX && Math.abs(x) <= halfX + 7 && Math.abs(y - 2.9) < 1e-4) continue;
          expect(Math.abs(x) <= halfX + 1e-4 && Math.abs(z) <= halfZ + 1e-4 && y <= topY + 1e-4, `${name} ${point}`).toBe(true);
          if (PAINT.includes(name)) expect(over >= 0.001 && over <= 0.03, `${name} ${point}`).toBe(true);
          else {
            expect(over >= CANOPY_BASE_M - 1e-4 || (ofMirror(x, z) && over >= MIRROR_BASE_M) || solids.some((solid) => inSolid(solid, point)) || inLobby(point)
              // A raised arm stands on its housing.
              || barriers.some((solid) => inPlan(solid, x, z, 0)), `${name} ${point}`).toBe(true);
          }
        }
      }
    });

    it('leaves 2.2 m under everything drawn, wherever a car or a walker can be', () => {
      const lowest = lowestOver(drawn.filter((item) => item !== 'Ground' && !PAINT.includes(item))
        .flatMap((name) => triangles(name).map((points) => ({ name, points }))), floorAt);
      const standing = solids.filter(({ kind }) => kind === 'obstacle');
      const open = lowest.filter(({ x, z }) => Math.abs(x) < 25.6 && z > -41.4 && z < 26.7
        && !standing.some((solid) => inPlan(solid, x, z, 0.0451)) && !inLobby([x, 0, z]));
      // It looked nearly everywhere: only the street has no roof.
      expect(open.length).toBeGreaterThan(40_000);
      expect(open.filter(({ x, z, over }) => over < (ofMirror(x, z) ? MIRROR_BASE_M : CANOPY_BASE_M) - 1e-4)).toEqual([]);
    });

    it('paints nothing of its own on the lesson area, but in ParkingMarkings, which lessons hide', () => {
      expect(childNames(json, 'garage asset')).toContain('RoadMarkings');
      expect(childNames(json, 'ParkingMarkings')).toEqual(['BayLines']);
      const area = [[-8.5, 0, -13.5], [8.5, 0, -13.5], [8.5, 0, 13.5], [-8.5, 0, 13.5]];
      const over = (name) => triangles(name).filter((triangle) => polygonsOverlap(triangle, area));
      expect(over('RoadMarkings')).toEqual([]);
      expect(over('BayLines').length).toBeGreaterThan(0);
    });

    it('paints every bay where it is, open to its number only', () => {
      const paint = triangles('BayLines');
      const painted = (x, z) => paint.some(([a, b, c]) => {
        const side = (p, q) => (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0]);
        const sides = [side(a, b), side(b, c), side(c, a)];
        return sides.every((value) => value >= -1e-6) || sides.every((value) => value <= 1e-6);
      });
      expect(basementLayout.parkingSpots).toHaveLength(51);
      for (const { centerM: [cx, , cz], halfWidthM: hw, halfLengthM: hl, headingRad } of basementLayout.parkingSpots) {
        const at = (across, along) => (headingRad === 0 ? [cx + across, cz + along] : [cx + along, cz + across]);
        const steps = (half) => Array.from({ length: 9 }, (_, i) => half * (i / 4 - 1));
        for (const along of steps(hl - 0.1)) {
          for (const side of [-hw, hw]) expect(painted(...at(side, along)), `side of the bay at ${cx}, ${cz}`).toBe(true);
        }
        expect([-hl, hl].some((end) => steps(hw - 0.1).every((across) => painted(...at(across, end)))),
          `mouth of the bay at ${cx}, ${cz}`).toBe(true);
        // Nothing crosses the middle of a bay; its number stands within 0.8 m of the mouth.
        for (const along of steps(hl - 0.9)) {
          for (const across of steps(hw - 0.15)) {
            expect(painted(...at(across, along)), `inside the bay at ${cx}, ${cz}`).toBe(false);
          }
        }
      }
    });

    it('numbers the bays of each row from 1 up, one after the other', () => {
      const names = bayNames(basementLayout.parkingSpots);
      expect(new Set(names).size).toBe(51);
      const rows = Map.groupBy(names.map((name, i) => ({ letter: name[0], number: Number(name.slice(1)),
        ...basementLayout.parkingSpots[i] })), ({ letter }) => letter);
      expect([...rows].map(([letter, bays]) => `${letter}${bays.length}`).sort()).toEqual(['A9', 'C13', 'D10', 'E10', 'G9']);
      for (const [letter, bays] of rows) {
        expect(bays.map(({ number }) => number), letter).toEqual(bays.map((_, i) => i + 1));
        expect(new Set(bays.map(({ headingRad }) => headingRad)).size, letter).toBe(1);
        for (const [i, bay] of bays.entries()) {
          if (i === 0) continue;
          const [from, to] = [bays[i - 1].centerM, bay.centerM];
          // The next bay along, past the stair door at most, or the first of the row behind.
          if (to[2] === from[2] || to[0] === from[0]) {
            expect(Math.hypot(to[0] - from[0], to[2] - from[2]), `${letter}${i + 1}`).toBeLessThan(4.8);
          } else expect(i, letter).toBe(5);
        }
      }
    });

    it('writes on the open face of each wall', () => {
      expect(basementWords.length).toBeGreaterThan(5);
      const walls = solids.filter(({ kind }) => kind === 'obstacle');
      for (const [text, axis, sign, wallAt, place, foot, capM] of basementWords) {
        const point = (out) => (axis === 0 ? [wallAt + sign * out, foot + capM / 2, place] : [place, foot + capM / 2, wallAt + sign * out]);
        const inside = (out) => walls.some((solid) => toBoxLocal(solid, point(out))
          .every((value, i) => Math.abs(value) < solid.halfExtentsM[i]));
        expect([inside(-0.02), inside(0.02)], text).toEqual([true, false]);
      }
    });

    it('hangs each round mirror over the heads of all who can come there, and off every driving line', () => {
      const tallest = Math.max(...Object.values(profiles).map(({ bodySizeM }) => bodySizeM[1]), 1.8);
      expect(MIRROR_BASE_M - tallest).toBeGreaterThan(0.2);
      const lines = [basementLayout.route.map(([x, z]) => [x, z]), ...ambientSchedules.garage.map(({ actor }) => actor.path)];
      for (const { at: [x, , z] } of basementLayout.roundMirrors) {
        const gaps = lines.flatMap((line) => line.slice(1).map(([bx, bz], i) => {
          const [ax, az] = line[i], lengthSq = (bx - ax) ** 2 + (bz - az) ** 2;
          const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / lengthSq));
          return Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az));
        }));
        expect(Math.min(...gaps), `mirror at ${x}, ${z}`).toBeGreaterThan(1);
      }
    });

    it('hangs each round mirror clear of walls and pipes', () => {
      const parts = triangles('CeilingSolids');
      expect(basementLayout.roundMirrors).toHaveLength(4);
      for (const { at, look, glassM } of basementLayout.roundMirrors) {
        const [nx, nz] = look.map((value) => value / Math.hypot(...look)), RIM_M = glassM + 0.05;
        const name = `mirror at ${at}`;
        for (let i = 0; i < 24; i++) {
          const [across, up] = [Math.cos(i * Math.PI / 12) * RIM_M, Math.sin(i * Math.PI / 12) * RIM_M];
          const rim = [at[0] + across * nz, at[1] + up, at[2] - across * nx];
          expect(solids.some((solid) => toBoxLocal(solid, rim)
            .every((value, axis) => Math.abs(value) < solid.halfExtentsM[axis])), name).toBe(false);
        }
        // Nothing passes through the glass from one side to the other.
        const ahead = (p) => (p[0] - at[0]) * nx + (p[2] - at[2]) * nz;
        for (const [a, b, c] of parts) {
          for (const [p, q] of [[a, b], [b, c], [c, a]]) {
            const [from, to] = [ahead(p), ahead(q)];
            if (Math.min(from, to) > -0.1 || Math.max(from, to) < 0.1) continue;
            const t = from / (from - to), hit = p.map((value, axis) => value + t * (q[axis] - value) - at[axis]);
            expect(Math.hypot(...hit), name).toBeGreaterThan(RIM_M);
          }
        }
      }
    });

    it('points every arrow the way the traffic drives, and names every way on at the junction ahead', () => {
      const cars = ambientSchedules.garage.map(({ actor }) => actor).filter(({ kind }) => kind === 'car');
      // The learner may take any of the traffic's ways, or the lap over the top lane; the street goes on.
      const ways = [...cars.map(({ path }) => path), basementLayout.route.map(([x, z]) => [x, z]),
        [[-26, basement.streetLineZ], [26, basement.streetLineZ]]];
      const JUNCTION_M = 12;
      const seen = new Set();
      for (const { x, z, yawRad, turn } of basementArrows) {
        const heading = [-Math.sin(yawRad), -Math.cos(yawRad)];
        const name = `arrow at ${x}, ${z}`;
        const onwards = [];
        for (const way of ways) {
          const legs = way.slice(1).map((to, i) => {
            const from = way[i], length = Math.hypot(to[0] - from[0], to[1] - from[1]);
            return { from, length, ahead: [(to[0] - from[0]) / length, (to[1] - from[1]) / length] };
          });
          for (const [i, { from, length, ahead }] of legs.entries()) {
            const t = Math.max(0, Math.min(length, (x - from[0]) * ahead[0] + (z - from[1]) * ahead[1]));
            if (Math.hypot(from[0] + t * ahead[0] - x, from[1] + t * ahead[1] - z) >= 0.5) continue;
            const along = ahead[0] * heading[0] + ahead[1] * heading[1];
            expect(along, name).toBeGreaterThan(0.95);
            // Where this way next leaves the arrow's line for a lane across it.
            const next = legs.slice(i + 1).find((leg) =>
              Math.abs(leg.ahead[0] * heading[0] + leg.ahead[1] * heading[1]) < 0.05);
            onwards.push(next === undefined ? { distance: Infinity } : {
              distance: (next.from[0] - x) * heading[0] + (next.from[1] - z) * heading[1],
              right: next.ahead[0] * -heading[1] + next.ahead[1] * heading[0] > 0,
            });
          }
        }
        expect(onwards.length, `traffic at ${x}, ${z}`).toBeGreaterThan(0);
        const nearest = Math.min(...onwards.map(({ distance }) => distance));
        const turning = onwards.filter(({ distance }) => distance < nearest + 1);
        const expected = nearest > JUNCTION_M ? 'ahead' : turning.length === onwards.length ? 'right' : 'ahead-right';
        if (nearest <= JUNCTION_M) expect(turning.every(({ right }) => right), name).toBe(true);
        expect(turn, name).toBe(expected);
        seen.add(`${Math.round(heading[0])},${Math.round(heading[1])}`);
      }
      expect(seen.size).toBe(4);
    });

    it('turns each hanging sign to the drivers it is for: no entry to those against the traffic', () => {
      const flow = { 'ramp-up': [0, -1], 'ramp-down': [0, 1], south: [-1, 0], top: [1, 0], in: [0, 1], out: [0, -1] };
      const shown = new Set();
      // Neither side of a sign has the back of another in its middle or round its edge.
      for (const [i, one] of basementSigns.entries()) {
        for (const other of basementSigns.slice(i + 1)) {
          const across = one.axis === 0 ? 'z' : 'x', deep = one.axis === 0 ? 'x' : 'z';
          if (one.axis !== other.axis || one.sign === other.sign || Math.abs(one[deep] - other[deep]) > 1) continue;
          expect(Math.abs(one[across] - other[across]), `${one.shows} and ${other.shows}`)
            .toBeGreaterThan(((one.widthM ?? 0.66) + (other.widthM ?? 0.66)) / 2);
        }
      }
      for (const { shows, lane, axis, sign } of basementSigns) {
        const facing = axis === 0 ? [sign, 0] : [0, sign];
        const withTraffic = facing[0] * flow[lane][0] + facing[1] * flow[lane][1];
        expect(withTraffic, `${shows} in ${lane}`).toBe(shows === 'no-entry' ? 1 : -1);
        shown.add(shows);
      }
      expect([...shown].sort()).toEqual(['2,2 m', 'HẦM GỬI XE', 'LỐI RA', 'LỐI VÀO', 'give-way', 'no-entry'].sort());
      for (const lane of ['ramp-up', 'ramp-down']) {
        expect(basementSigns.some((sign) => sign.shows === 'no-entry' && sign.lane === lane), lane).toBe(true);
      }
    });
  });
});
