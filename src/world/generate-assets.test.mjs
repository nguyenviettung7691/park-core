import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { checkAssets, reviewAssets } from '../../tools/asset-workflow.mjs';
import { CANDIDATE_ENVIRONMENT_IDS, buildGlb } from '../../tools/generate-assets.mjs';
import { mapLayouts } from './maps/index.ts';
import {
  projectRoot, generator, assetIds, temporaryRoots, removeTemporaryRoots, generatedRoot, removeGeneratedRoot,
  readGlb, readGlbBytes, assetPath, builtGlb, expectSameBytes,
} from './generate-assets-test-utils.mjs';

afterAll(removeGeneratedRoot);

let checked;
/** What `checkAssets` says of the checked-in models. */
const checkedAssets = () => checked ??= checkAssets(projectRoot);

describe('layout maps (issues #52, #117) and the carpark (issue #53)', () => {
  it('keeps any candidate out of the default generation and asset check, and promoted maps in', () => {
    const root = generatedRoot();
    expect(checkedAssets().map((report) => report.id)).toEqual(assetIds);
    for (const id of Object.keys(mapLayouts)) {
      expect(existsSync(assetPath(root, id)), id).toBe(true);
      expect(existsSync(assetPath(projectRoot, id)), id).toBe(true);
    }
    for (const id of CANDIDATE_ENVIRONMENT_IDS) {
      expect(existsSync(assetPath(root, id)), id).toBe(false);
      expect(() => checkAssets(projectRoot, [id])).toThrow(`Unknown asset: ${id}`);
      expect(existsSync(assetPath(projectRoot, id)), id).toBe(false);
    }
  });
});

describe('phase 5 original GLB generator', () => {
  afterEach(removeTemporaryRoots);

  it('generates only the selected vehicle and detects stale output without rewriting it', () => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-selected-'));
    temporaryRoots.push(root);
    const result = spawnSync(process.execPath, [generator, '--vehicle', 'sedan', '--out', root],
      { encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
    expect(checkAssets(root, ['sedan'])[0].id).toBe('sedan');
    for (const id of ['cuv', 'garage', 'roadside']) expect(existsSync(assetPath(root, id))).toBe(false);
    const path = assetPath(root, 'sedan');
    const stale = readFileSync(path);
    stale[stale.length - 1] ^= 1;
    writeFileSync(path, stale);
    expect(() => checkAssets(root, ['sedan'])).toThrow('stale or foreign');
    expect(readFileSync(path)).toEqual(stale);
  });

  it('keeps checked-in GLBs in sync with their editable source', () => {
    expect(checkedAssets()).toHaveLength(8);
  });

  it('refuses to mix a new review with existing evidence', () => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-review-existing-'));
    temporaryRoots.push(root);
    const report = join(root, 'report.json');
    writeFileSync(report, '{"automated":"passed"}');
    expect(() => reviewAssets({ vehicle: 'sedan', out: root })).toThrow('fresh directory');
    expect(readFileSync(report, 'utf8')).toBe('{"automated":"passed"}');
  });

  it.each(assetIds)('writes a valid deterministic GLB for %s', (assetId) => {
    // Built once by the command and once here: two runs, in two processes.
    expectSameBytes(readFileSync(assetPath(generatedRoot(), assetId)), builtGlb(assetId));
    const json = readGlb(assetPath(generatedRoot(), assetId));
    expect(json.asset.version).toBe('2.0');
    expect(json.asset.extras).toMatchObject({
      license: 'CC-BY-NC-4.0',
      copyright: '2026 Park-Core contributors',
    });
    expect(json.scenes).toHaveLength(1);
    expect(json.nodes.length).toBeGreaterThan(0);
    expect(json.meshes.length).toBeGreaterThan(0);
    expect(json.materials.every((material) => material.pbrMetallicRoughness)).toBe(true);
    expect(json.materials.every((material) => material.extensions.KHR_materials_unlit)).toBe(true);
    expect(json.images).toBeUndefined();
    expect(json.buffers[0].uri).toBeUndefined();

    const triangles = json.meshes.reduce((sum, mesh) =>
      sum + mesh.primitives.reduce((part, primitive) =>
        part + json.accessors[primitive.indices].count / 3, 0), 0);
    expect(triangles).toBeGreaterThan(0);
    expect(triangles).toBeLessThanOrEqual(assetId === 'sedan' || assetId === 'cuv' ? 10_000 : 30_000);
  }, 60_000);

  it('keeps every selected pair below the five MB payload budget', () => {
    for (const vehicle of ['sedan', 'cuv']) {
      for (const environment of ['roadside', 'garage']) {
        expect(readFileSync(assetPath(generatedRoot(), vehicle)).length +
          readFileSync(assetPath(generatedRoot(), environment)).length).toBeLessThanOrEqual(5_000_000);
      }
    }
  });

  it.each(['roadside', 'garage'])('includes authored environment geometry for %s', (assetId) => {
    const json = readGlb(assetPath(generatedRoot(), assetId));
    const names = json.nodes.map((node) => node.name);
    expect(names).toContain('Ground');
    expect(names).toContain('ParkingMarkings');
    expect(names).toContain('WallsAndCurbs');
    expect(json.nodes[0].extras.dimensionsM.every((value) => value > 0)).toBe(true);
    if (assetId === 'garage') {
      expect(names).toContain('Pillars');
      expect(names).toContain('Ceiling');
      expect(json.nodes.find((node) => node.name === 'Ceiling').children.length).toBeGreaterThan(0);
    }
  });

  describe('opt-in pedestrian template (issue #25)', () => {
    const NODES = ['PedestrianBody', 'PedestrianHead', 'PedestrianLegL', 'PedestrianLegR',
      'PedestrianArmL', 'PedestrianArmR'];
    const inspect = (json) => {
      const parents = new Map();
      json.nodes.forEach((node, parent) => node.children?.forEach((child) => parents.set(child, parent)));
      const isUnder = (index, rootIndex) => {
        for (let at = index; at !== undefined; at = parents.get(at)) if (at === rootIndex) return true;
        return false;
      };
      const worldTranslation = (index) => {
        const sum = [0, 0, 0];
        for (let at = index; at !== undefined; at = parents.get(at)) {
          (json.nodes[at].translation ?? [0, 0, 0]).forEach((v, axis) => { sum[axis] += v; });
        }
        return sum;
      };
      const rootIndex = json.nodes.findIndex((node) => node.name === 'PedestrianTemplate');
      let triangles = 0, minY = Infinity, maxY = -Infinity;
      json.nodes.forEach((node, index) => {
        if (node.mesh === undefined || !isUnder(index, rootIndex)) return;
        for (const primitive of json.meshes[node.mesh].primitives) {
          triangles += json.accessors[primitive.indices].count / 3;
          const bounds = json.accessors[primitive.attributes.POSITION];
          const offset = worldTranslation(index)[1];
          minY = Math.min(minY, bounds.min[1] + offset);
          maxY = Math.max(maxY, bounds.max[1] + offset);
        }
      });
      return { rootIndex, triangles, minY, maxY, isUnder };
    };

    it.each(['roadside', 'garage'])('adds a 1.7 m, 300-800 triangle PedestrianTemplate to %s', (id) => {
      const json = readGlbBytes(buildGlb(id, { pedestrians: true }));
      const { rootIndex, triangles, minY, maxY, isUnder } = inspect(json);
      expect(rootIndex).toBeGreaterThanOrEqual(0);
      for (const name of NODES) {
        const index = json.nodes.findIndex((node) => node.name === name);
        expect(index, name).toBeGreaterThanOrEqual(0);
        expect(json.nodes[index].mesh, name).toBeTypeOf('number');
        expect(isUnder(index, rootIndex), name).toBe(true);
      }
      const pivot = (name) => json.nodes.find((node) => node.name === name).translation;
      expect(pivot('PedestrianLegL')[1]).toBeCloseTo(0.8, 6);
      expect(pivot('PedestrianLegR')[1]).toBeCloseTo(0.8, 6);
      expect(pivot('PedestrianArmL')[1]).toBeCloseTo(1.4, 6);
      expect(pivot('PedestrianArmR')[1]).toBeCloseTo(1.4, 6);
      expect(triangles).toBeGreaterThanOrEqual(300);
      expect(triangles).toBeLessThanOrEqual(800);
      expect(minY).toBeCloseTo(0, 2);
      expect(maxY - minY).toBeGreaterThan(1.65);
      expect(maxY - minY).toBeLessThan(1.75);
      const total = json.meshes.reduce((sum, mesh) => sum + mesh.primitives.reduce((part, primitive) =>
        part + json.accessors[primitive.indices].count / 3, 0), 0);
      expect(total).toBeLessThanOrEqual(30_000);
    });

    it.each(['roadside', 'garage'])('authors the approved template by default in %s', (id) => {
      const names = readGlbBytes(builtGlb(id)).nodes.map((node) => node.name);
      expect(names).toContain('PedestrianTemplate');
      expectSameBytes(buildGlb(id, { pedestrians: true }), builtGlb(id));
      const optOut = readGlbBytes(buildGlb(id, { pedestrians: false })).nodes.map((node) => node.name);
      expect(optOut).not.toContain('PedestrianTemplate');
    });

    it.each(['sedan', 'cuv'])('does not change vehicle %s with the option off', (id) => {
      expectSameBytes(buildGlb(id, { pedestrians: false }), builtGlb(id));
    });

    it('rejects the retired --pedestrians flag', () => {
      const result = spawnSync(process.execPath, [generator, '--pedestrians'], { encoding: 'utf8' });
      expect(result.status).not.toBe(0);
    });
  });
});
