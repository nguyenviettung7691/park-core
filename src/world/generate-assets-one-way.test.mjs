import { describe, expect, it } from 'vitest';
import { buildGlb } from '../../tools/generate-assets.mjs';
import { environmentDimensions } from './environments.ts';
import { oneWayLayout, oneWayStreet } from './maps/oneWay.ts';
import { oneWayArrows } from '../../tools/asset-designs/oneWay.mjs';
import { doorCanopy } from '../../tools/asset-designs/street-details.mjs';
import { readGlbBytes, CANOPY_BASE_M, childNames, meshPositions } from './generate-assets-test-utils.mjs';

describe('layout maps (issues #52, #117) and the carpark (issue #53)', () => {
  describe('the one-way street (issue #117)', () => {
    const bytes = buildGlb('roadside');
    const json = readGlbBytes(bytes);
    const points = (name) => meshPositions(json, bytes, name);
    const inside = (solid, [x, y, z], slack) => [x, y, z].every((value, axis) =>
      Math.abs(value - solid.centerM[axis]) <= solid.halfExtentsM[axis] + slack);

    it('draws at most 9 meshes beside the hidden templates, whatever the driver looks at', () => {
      const hidden = new Set();
      const hide = (index) => {
        hidden.add(index);
        (json.nodes[index].children ?? []).forEach(hide);
      };
      json.nodes.forEach((node, index) => {
        if (node.name === 'PropTemplates' || node.name === 'PedestrianTemplate') hide(index);
      });
      const drawn = json.nodes.filter((node, index) => node.mesh !== undefined && !hidden.has(index));
      expect(drawn.length).toBeLessThanOrEqual(9);
    });

    it('keeps the lit shops inside the houses, and what no solid backs out of reach', () => {
      const buildings = oneWayLayout.solids.filter((solid) => solid.art === 'building');
      for (const point of points('LampsAndShopsLit')) {
        expect(point[1] >= CANOPY_BASE_M || buildings.some((solid) => inside(solid, point, 0.05)),
          `LampsAndShopsLit ${point}`).toBe(true);
      }
      // Low roofs, the schoolyard and the school stand behind the houses and the yard's wall.
      for (const [x, y, z] of points('StreetSurface').filter((point) => point[1] > 0.03)) {
        expect(x <= -14 || x >= 31.2 && (z >= -12 && z <= 18 || x >= 37 || Math.abs(z) >= 42),
          `StreetSurface ${x}, ${y}, ${z}`).toBe(true);
      }
      const [halfX, halfZ] = [environmentDimensions.roadside[0] / 2, environmentDimensions.roadside[2] / 2];
      for (const name of ['StreetSurface', 'RoadMarkings', 'LampsAndShopsLit']) {
        for (const [x, y, z] of points(name)) {
          expect(Math.abs(x) <= halfX && Math.abs(z) <= halfZ && y <= environmentDimensions.roadside[1],
            `${name} ${x}, ${y}, ${z}`).toBe(true);
        }
      }
    });

    it('paints only the lesson-area bays into ParkingMarkings, and the rest under the root', () => {
      expect(childNames(json, 'roadside asset')).toContain('RoadMarkings');
      const [from, to] = oneWayStreet.lessonZ;
      const bays = childNames(json, 'ParkingMarkings').flatMap(points);
      expect(bays.length).toBeGreaterThan(0);
      for (const [x, , z] of bays) {
        expect(z > from && z < to && x > oneWayStreet.bayX[0] - 0.1, `${x}, ${z}`).toBe(true);
      }
      // No bay paint of the map is left in the lesson area once ParkingMarkings is hidden.
      const [inner] = oneWayStreet.bayX;
      for (const [x, , z] of points('RoadMarkings')) {
        expect(z > from && z < to && x > inner - 0.1 && x < 3.4, `${x}, ${z}`).toBe(false);
      }
    });

    it('points every lane arrow the way traffic drives, clockwise round the loop', () => {
      const { leftLaneX, rightLaneX, exitStreetZ, returnStreetZ, backLaneX } = oneWayStreet;
      const within = (value, [from, to]) => value > from && value < to;
      const seen = new Set();
      for (const { x, z, yawRad } of oneWayArrows) {
        // Yaw 0 drives towards -Z; a positive yaw turns left.
        const heading = [-Math.sin(yawRad), -Math.cos(yawRad)].map((value) => Math.round(value) + 0);
        const [street, expected] = x === leftLaneX || x === rightLaneX ? [`main ${x}`, [0, -1]]
          : within(x, backLaneX) ? ['back', [0, 1]]
          : within(z, exitStreetZ) ? ['exit', [1, 0]]
          : within(z, returnStreetZ) ? ['return', [-1, 0]] : ['nowhere', null];
        seen.add(street);
        expect(heading, `${street} ${x}, ${z}`).toEqual(expected);
      }
      expect([...seen].sort()).toEqual(['back', 'exit', `main ${leftLaneX}`, `main ${rightLaneX}`, 'return']);
    });

    it('turns the last arrow of each street round the block right, where the road only goes right', () => {
      const { leftLaneX, rightLaneX } = oneWayStreet;
      const loop = oneWayArrows.filter(({ x }) => x !== leftLaneX && x !== rightLaneX);
      expect(loop.map(({ x, z, turn }) => [x, z, turn])).toEqual([
        [14, -37.5, 'right'], [26.5, -25, 'ahead'], [26.5, 0, 'ahead'], [26.5, 25, 'right'], [14, 38.5, 'right'],
      ]);
      // On the main street the exit side street is a choice.
      expect(oneWayArrows.filter(({ x, turn }) => x === rightLaneX && turn !== 'ahead'))
        .toEqual([{ x: rightLaneX, z: -19, yawRad: 0, turn: 'ahead-right' }]);
    });

    it('closes the tin roofs over the doors on every side but the wall', () => {
      const faces = doorCanopy({ at: (s, y, w) => [s, y, w] }, 0, [1, 1, 1]);
      const edges = faces.flatMap(({ points }) => points.map((from, i) => [from, points[(i + 1) % points.length]]));
      const names = edges.map((edge) => edge.map((point) => point.join()).join(' > '));
      expect(new Set(names).size).toBe(names.length);
      for (const [from, to] of edges.filter((edge) => edge.some(([, , w]) => w > 0))) {
        expect(names, `the other side of ${from} > ${to}`).toContain(`${to.join()} > ${from.join()}`);
      }
      // The first face is the roof: seen from above.
      const [a, b, c] = faces[0].points;
      expect((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])).toBeGreaterThan(0);
    });

  });
});
