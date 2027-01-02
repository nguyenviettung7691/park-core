import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkAssets, environmentSourceFiles, mapModules, reviewEnvironment } from '../../tools/asset-workflow.mjs';
import { CANDIDATE_ENVIRONMENT_IDS, buildGlb, layoutAuthors } from '../../tools/generate-assets.mjs';
import { PROP_SPECS, templatesFor } from './props.ts';
import { environmentDimensions } from './environments.ts';
import { mapLayouts } from './maps/index.ts';
import { alleyLayout } from './maps/alley.ts';
import { basementLayout } from './maps/basement.ts';
import { twoWayLayout } from './maps/twoWay.ts';
import { oneWayLayout } from './maps/oneWay.ts';
import { parkLayout } from './maps/park.ts';
import { carparkLayout } from './maps/carpark.ts';
import { toBoxLocal } from './oriented-box.ts';
import { authorPropTemplates } from '../../tools/asset-designs/props.mjs';
import {
  projectRoot, generator, assetIds, temporaryRoots, removeTemporaryRoots, readGlbBytes, assetPath,
  triangleCount, CANOPY_BASE_M, childNames, drawnMeshes, meshPositions, builtGlb, expectSameBytes,
} from './generate-assets-test-utils.mjs';

describe('prop template designs', () => {
  function authored(names) {
    const nodes = [{ name: 'WallsAndCurbs', parent: null }];
    const writer = {
      root: 0,
      addNode(name, parent) { nodes.push({ name, parent }); return nodes.length - 1; },
      addMesh(name, parent, geometry, _color, translation = [0, 0, 0], rotation) {
        nodes.push({ name, parent, geometry, translation, rotation });
        return nodes.length - 1;
      },
    };
    const group = authorPropTemplates(writer, writer.root, names);
    expect(nodes[group]).toEqual({ name: 'PropTemplates', parent: writer.root });
    return nodes.filter((node) => node.parent === group);
  }

  it('authors one ground-centred mesh per template under PropTemplates, sized to its prop spec', () => {
    const specs = Object.values(PROP_SPECS).filter((spec) => spec.template);
    const nodes = authored(specs.map((spec) => spec.template));
    expect(nodes.map((node) => node.name)).toEqual(specs.map((spec) => spec.template));
    for (const [index, spec] of specs.entries()) {
      const { geometry, translation, rotation } = nodes[index];
      expect(translation).toEqual([0, 0, 0]);
      expect(rotation).toBeUndefined();
      const triangles = geometry.indices.length / 3;
      expect(triangles, spec.template).toBeLessThanOrEqual(spec.template === 'MotorbikeTemplate' ? 600 : 120);
      expect(geometry.colors).toHaveLength(geometry.positions.length);
      for (let axis = 0; axis < 3; axis++) {
        const values = geometry.positions.filter((_, i) => i % 3 === axis);
        const [low, high] = [Math.min(...values), Math.max(...values)];
        const half = spec.halfExtentsM[axis];
        const [expectLow, expectHigh] = axis === 1 ? [0, 2 * half] : [-half, half];
        expect(Math.abs(low - expectLow), `${spec.template} axis ${axis} min`).toBeLessThanOrEqual(0.02);
        expect(Math.abs(high - expectHigh), `${spec.template} axis ${axis} max`).toBeLessThanOrEqual(0.02);
      }
    }
  });

  it('authors only the requested templates and rejects unknown names', () => {
    expect(authored(['RockTemplate']).map((node) => node.name)).toEqual(['RockTemplate']);
    expect(authored([])).toEqual([]);
    expect(() => authored(['SofaTemplate'])).toThrow('Unknown prop template: SofaTemplate');
  });

  it('points the motorbike front wheel and headlamp toward -Z', () => {
    const [bike] = authored(['MotorbikeTemplate']);
    const front = [], back = [];
    for (let i = 0; i < bike.geometry.positions.length; i += 3) {
      const [y, z] = [bike.geometry.positions[i + 1], bike.geometry.positions[i + 2]];
      if (y > 0.6) (z < 0 ? front : back).push(y);
    }
    // Handlebars and lamp rise at the front; the seat behind them stays lower.
    expect(Math.max(...front)).toBeGreaterThan(Math.max(...back));
  });
});

describe('layout maps (issues #52, #117) and the carpark (issue #53)', () => {
  afterEach(removeTemporaryRoots);

  /** The explicit canopy allowance for `tree-trunk` art of the one-way street. */
  const CANOPY_RADIUS_M = 2.6;
  /**
   * How far parts of the one-way street may reach out of their solid above CANOPY_BASE_M: awnings
   * and balconies, sign plates, meter boxes. Only up among the cables may more hang from a pole.
   */
  const OVERHEAD_M = { building: 1.2, sign: 0.4, pole: 0.25 };
  const CABLES = { fromY: 3.9, toY: 6.8, reachM: 11.2 };
  /** Art classes drawn as one mesh, to save draw calls. */
  const DRAWN_TOGETHER = {
    roadside: ['furniture', ['bin', 'cafe', 'pole', 'sign', 'stall', 'wall']],
    alley: ['furniture', ['bin', 'plants', 'pole', 'shrine', 'stall', 'wall']],
    'two-way': ['furniture', ['bench', 'bin', 'cafe', 'cart', 'curb', 'fence', 'flagpole', 'gate', 'plants', 'pole',
      'shelter', 'sign', 'stall', 'tree-trunk']],
    garage: ['structure', ['bollard', 'booth', 'building', 'cabinet', 'glass', 'rail', 'ramp', 'slab', 'wall']],
    park: ['furniture', ['bench', 'bin', 'cafe', 'cart', 'exercise', 'fence', 'lamp', 'pavilion', 'platform', 'pond', 'sign',
      'temple']],
    carpark: ['structure', ['bollard', 'building', 'cabinet', 'mirror', 'parapet', 'pillar', 'ramp', 'slab', 'wall']],
  };
  /** All that grows in the park is a mesh of its own: together they would have too many corners for one. */
  const GREENERY = ['bamboo', 'banyan', 'grove', 'hedge', 'lotus', 'plants', 'shrub', 'tree-trunk'];
  const drawnAs = (id, art, only) => {
    // What stands in lessons alone is a mesh of its own, under the node that hides it otherwise.
    if (only) return only;
    if (id === 'park' && GREENERY.includes(art)) return 'greenery';
    const [name, arts] = DRAWN_TOGETHER[id] ?? [null, []];
    return arts.includes(art) ? name : art;
  };
  /** The node each mesh of solids hangs under: the loader keeps the basement's ceiling out of the overhead inset. */
  const parentOf = (id, art) => (id === 'garage' && { pillar: 'Pillars', ceiling: 'Ceiling' }[art])
    || { lesson: 'LessonOnly' }[art] || 'WallsAndCurbs';
  const solidsName = (art) =>
    `${art[0].toUpperCase()}${art.slice(1).replace(/-(.)/g, (_, c) => c.toUpperCase())}Solids`;
  const promotedLayouts = { garage: basementLayout, roadside: oneWayLayout, alley: alleyLayout, 'two-way': twoWayLayout, park: parkLayout,
    carpark: carparkLayout };
  const layouts = promotedLayouts;

  it.each(['garage', 'carpark'])('paints the glass of every round mirror in the %s where the live picture covers it (#202)', (id) => {
    const bytes = builtGlb(id), json = readGlbBytes(bytes);
    const points = drawnMeshes(json).flatMap((name) => meshPositions(json, bytes, name));
    for (const { at, look, glassM } of layouts[id].roundMirrors) {
      const [lookX, lookZ] = look.map((value) => value / Math.hypot(...look));
      // The common size of real ones for car parks.
      expect(glassM).toBe(0.4);
      const near = points.map(([x, y, z]) => [x - at[0], y - at[1], z - at[2]]).filter((p) => Math.hypot(...p) < 0.6)
        .map(([x, y, z]) => ({ ahead: x * lookX + z * lookZ, out: Math.hypot(x * lookZ - z * lookX, y) }));
      const ring = (outM) => near.filter(({ ahead, out }) => ahead > 0 && ahead < 0.03 && Math.abs(out - outM) < 2e-3);
      expect(ring(glassM).length, `glass at ${at}`).toBeGreaterThanOrEqual(12);
      expect(ring(glassM + 0.05).length, `rim at ${at}`).toBeGreaterThanOrEqual(24);
      // Nothing stands before the glass but its hood, if it has one.
      expect(near.filter(({ ahead, out }) => ahead > 0.03 && out < glassM)).toEqual([]);
    }
  });

  it('lists no candidate once the carpark is approved', () => {
    expect(CANDIDATE_ENVIRONMENT_IDS).toEqual([]);
  });

  it.each(Object.keys(layouts))('builds a deterministic %s GLB with the environment contract nodes', (id) => {
    const bytes = builtGlb(id);
    expectSameBytes(buildGlb(id), bytes);
    const json = readGlbBytes(bytes);
    expect(json.nodes[json.scenes[0].nodes[0]].name).toBe(`${id} asset`);
    expect(json.nodes[json.scenes[0].nodes[0]].extras.dimensionsM).toEqual(environmentDimensions[id]);
    const names = json.nodes.map((node) => node.name);
    for (const name of ['Ground', 'ParkingMarkings', 'WallsAndCurbs', 'PropTemplates', 'PedestrianTemplate']) {
      expect(names.filter((item) => item === name), name).toHaveLength(1);
    }
    expect(childNames(json, 'WallsAndCurbs')).toContain('PropTemplates');
    expect(childNames(json, 'PropTemplates')).toEqual([...templatesFor(layouts[id].props)]);
    expect(childNames(json, 'ParkingMarkings').length).toBeGreaterThan(0);
    expect(json.materials.every((material) => material.extensions.KHR_materials_unlit)).toBe(true);
    expect(json.asset.extras.license).toBe('CC-BY-NC-4.0');
    expect(triangleCount(json)).toBeLessThanOrEqual(30_000);
    const largestVehicle = Math.max(builtGlb('sedan').length, builtGlb('cuv').length);
    expect(bytes.length + largestVehicle).toBeLessThanOrEqual(5_000_000);
  });

  it.each(Object.keys(layouts))('draws the %s solids at exactly their boxes, one mesh per art class', (id) => {
    const bytes = builtGlb(id);
    const json = readGlbBytes(bytes);
    const byArt = Map.groupBy(layouts[id].solids, (solid) => drawnAs(id, solid.art, solid.only));
    // One merged mesh per art class: few draw calls for the static art.
    const parents = json.nodes.flatMap((node) => (node.children ?? [])
      .map((index) => [json.nodes[index].name, node.name])).filter(([name]) => name.endsWith('Solids'));
    expect(parents.sort()).toEqual([...byArt.keys()].map((art) => [solidsName(art), parentOf(id, art)]).sort());
    for (const [art, solids] of byArt) {
      const name = solidsName(art);
      const points = meshPositions(json, bytes, name);
      // The solid's own frame (yaw, and pitch for the carpark's ramps and ramp parapets).
      const local = (solid, point) => toBoxLocal(solid, point);
      const within = (solid, point, slack) => local(solid, point)
        .every((value, axis) => Math.abs(value) <= solid.halfExtentsM[axis] + slack);
      // Tree canopies may overhang their trunk, but only above head height of any car (2.2 m),
      // within CANOPY_RADIUS_M of the trunk's axis and under the map's height.
      const [, mapHeightM] = environmentDimensions[id];
      const inCanopy = (solid, point) => art === 'tree-trunk' && point[1] >= CANOPY_BASE_M
        && point[1] <= mapHeightM && Math.hypot(point[0] - solid.centerM[0], point[2] - solid.centerM[2])
          <= CANOPY_RADIUS_M;
      const overhead = (solid, point) => {
        if (id !== 'roadside' || point[1] < CANOPY_BASE_M || point[1] > mapHeightM) return false;
        const amongCables = solid.art === 'pole' && point[1] >= CABLES.fromY && point[1] <= CABLES.toY;
        const reachM = amongCables ? CABLES.reachM : OVERHEAD_M[solid.art] ?? 0.05;
        return [0, 2].every((axis) =>
          Math.abs(point[axis] - solid.centerM[axis]) <= solid.halfExtentsM[axis] + reachM);
      };
      // What the basement, the alley, the two-way street, the park and the car park draw off their solids has tests of its own.
      for (const point of ['garage', 'alley', 'two-way', 'park', 'carpark'].includes(id) ? [] : points) {
        expect(solids.some((solid) => within(solid, point, 0.05 + 1e-4) || inCanopy(solid, point)
          || overhead(solid, point)),
          `${name} vertex ${point}`).toBe(true);
      }
      for (const solid of solids) {
        // Every top corner of the box is drawn, so the art matches the collider's outline.
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const corner = [sx * solid.halfExtentsM[0], solid.halfExtentsM[1], sz * solid.halfExtentsM[2]];
          expect(points.some((point) => local(solid, point)
            .every((value, axis) => Math.abs(value - corner[axis]) <= 1e-3)), `${solid.id} corner ${corner}`)
            .toBe(true);
        }
      }
    }
  });

  it('builds every map byte for byte as approved', () => {
    const approved = {
      garage: '0bbdd142f4e387f1d0ffc720ecc95a265402fbec672e392c1c41e2354745c257',
      roadside: '7cccc6208cfceb3dcf44acff309a445d30e89847f88d080022ac15b2eb6f1c1a',
      alley: 'ccb2aec9b10409350d383b924d3c551c3b0b5c0edc22a22be0e82137a62a0e7c',
      'two-way': 'ee774a9b4a8a32901a60939aa084e9320360abcea60f5dfd7494b299bd514275',
      park: '3f55045e051d235e1acf507f1c27c4b6d4d1eec2091a102244f15c4655dc0287',
      carpark: 'd1c256edd85ecbda12653a2d83b96d105e0741632d7f265a84edce30d06fe512',
    };
    for (const [id, sha256] of Object.entries(approved)) {
      expect(createHash('sha256').update(builtGlb(id)).digest('hex'), id).toBe(sha256);
    }
  });

  it('hangs nothing under the carpark decks lower than 2.2 m over the floor', () => {
    const bytes = builtGlb('carpark');
    // The street has no deck, and the east strip, past the building's edge, has decks of its own: `generate-assets-carpark.test.mjs` looks at it too.
    const points = meshPositions(readGlbBytes(bytes), bytes, 'Overhead').filter(([x, , z]) => x < 17.7 && z < 22);
    // The beams, which carry the decks, reach lowest.
    expect(points.length).toBeGreaterThan(0);
    const floors = [0, 2.8, 5.6];
    for (const [, y] of points) {
      const floor = Math.max(...floors.filter((f) => f <= y));
      expect(y - floor, `vertex at ${y}`).toBeGreaterThanOrEqual(CANOPY_BASE_M - 1e-4);
    }
  });

  it('raises the carpark barrier arm over 2.2 m for free drive, across the way in', () => {
    const bytes = builtGlb('carpark');
    const json = readGlbBytes(bytes);
    expect(childNames(json, 'FreeDriveOnly')).toEqual(['FreeDriveArt']);
    // Over the lane beside the housing: nothing else hangs there.
    const lane = meshPositions(json, bytes, 'FreeDriveArt').filter(([x, y, z]) => x > 7.5 && x < 11.95 && y > 0.1 && z > 21.2);
    expect(Math.min(...lane.map(([, y]) => y))).toBeGreaterThan(2.2);
    expect(Math.max(...lane.map(([, y]) => y))).toBeLessThan(2.55);
    expect(Math.max(...lane.map(([x]) => x))).toBeGreaterThan(11);
  });

  it.each(Object.keys(layouts))('writes the candidate %s only where --environment --out points, mirroring the repo layout', (id) => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-candidate-'));
    temporaryRoots.push(root);
    const result = spawnSync(process.execPath, [generator, '--environment', id, '--out', root],
      { encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
    expectSameBytes(readFileSync(assetPath(root, id)), builtGlb(id));
    for (const other of [...assetIds, ...Object.keys(layouts)].filter((name) => name !== id)) {
      expect(existsSync(assetPath(root, other)), other).toBe(false);
    }
  });

  it('checks a generated map from the repository and a root, and review refuses a stale folder or unknown environment', () => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-candidate-env-'));
    temporaryRoots.push(root);
    const result = spawnSync(process.execPath, [generator, '--environment', 'alley', '--out', root],
      { encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
    const [report] = checkAssets(root, ['alley']);
    expect(report.id).toBe('alley');
    expect(report.triangles).toBeLessThanOrEqual(30000);
    const workflow = join(projectRoot, 'tools', 'asset-workflow.mjs');
    const inRepository = spawnSync(process.execPath, [workflow, 'check', '--environment', 'alley'],
      { encoding: 'utf8' });
    expect(inRepository.status, inRepository.stderr).toBe(0);
    expect(JSON.parse(inRepository.stdout)[0].sha256).toBe(report.sha256);
    const checked = spawnSync(process.execPath,
      [workflow, 'check', '--environment', 'alley', '--candidate', root], { encoding: 'utf8' });
    expect(checked.status, checked.stderr).toBe(0);
    expect(JSON.parse(checked.stdout)[0].sha256).toBe(report.sha256);
    // A map's review folder must be fresh; other maps may already share the review root.
    const review = mkdtempSync(join(tmpdir(), 'park-core-env-review-'));
    temporaryRoots.push(review);
    mkdirSync(join(review, 'alley'));
    writeFileSync(join(review, 'alley', 'report.json'), '{"automated":"passed"}');
    expect(() => reviewEnvironment({ environment: 'alley', candidate: root, out: review }))
      .toThrow('fresh directory');
    expect(() => reviewEnvironment({ environment: 'mall', candidate: root, out: review }))
      .toThrow('Unknown environment');
  });

  it('rejects an unknown --environment', () => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-unknown-'));
    temporaryRoots.push(root);
    const result = spawnSync(process.execPath, [generator, '--environment', 'mall', '--out', root],
      { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
  });
});

describe('new-map registration', () => {
  it('keeps the generator authors and review modules in step with the runtime map layouts', () => {
    const ids = Object.keys(mapLayouts).sort();
    expect(Object.keys(layoutAuthors).sort()).toEqual(ids);
    expect(Object.keys(mapModules).sort()).toEqual(ids);
  });

  it('records in a review every design file that draws the map', () => {
    for (const [environment, module] of Object.entries(mapModules)) {
      const drawnFrom = new Set([`tools/asset-designs/${module}.mjs`]);
      for (const file of drawnFrom) {
        const source = readFileSync(join(projectRoot, ...file.split('/')), 'utf8');
        for (const [, path] of source.matchAll(/from '(\.[^']+\.mjs)'/g)) drawnFrom.add(posix.join(posix.dirname(file), path));
      }
      expect(drawnFrom.size, environment).toBeGreaterThan(5);
      expect([...drawnFrom].filter((file) => !environmentSourceFiles(environment).includes(file)), environment).toEqual([]);
    }
  });
});
