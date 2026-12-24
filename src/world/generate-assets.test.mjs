import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { checkAssets, mapModules, reviewAssets, reviewEnvironment } from '../../tools/asset-workflow.mjs';
import {
  CANDIDATE_ENVIRONMENT_IDS, DRIVER_SEAT_DEFAULT, EXTERIOR_LAMPS_DEFAULT, SHIFTER_DEFAULT,
  SECONDARY_DEFAULT, TELLTALES_DEFAULT, WIPER_ARMS_DEFAULT, buildGlb, layoutAuthors,
} from '../../tools/generate-assets.mjs';
import { profiles } from '../vehicle/profiles.ts';
import { windshields } from '../vehicle/asset-contract.ts';
import { PROP_SPECS, templatesFor } from './props.ts';
import { environmentDimensions } from './environments.ts';
import { mapLayouts } from './maps/index.ts';
import { alleyDoors, alleyLayout } from './maps/alley.ts';
import { ambientSchedules } from './actor-schedules.ts';
import { scenarios } from '../lessons/scenarios.ts';
import { floorHeightAt } from './floor-profile.ts';
import { polygonsOverlap } from './footprint.ts';
import { basement, basementFloor, basementLayout } from './maps/basement.ts';
import { twoWayDoors, twoWayLayout } from './maps/twoWay.ts';
import { oneWayLayout, oneWayStreet } from './maps/oneWay.ts';
import { parkBend, parkFootpath, parkLayout, parkRoad, parkThicketPath } from './maps/park.ts';
import { carparkLayout } from './maps/carpark.ts';
import { toBoxLocal } from './oriented-box.ts';
import {
  basementArrows, basementMirrors, basementSigns, basementWords, bayNames,
} from '../../tools/asset-designs/basement.mjs';
import { alleyArt } from '../../tools/asset-designs/alley.mjs';
import { oneWayArrows } from '../../tools/asset-designs/oneWay.mjs';
import { authorPropTemplates } from '../../tools/asset-designs/props.mjs';
import { doorCanopy } from '../../tools/asset-designs/street-details.mjs';

const projectRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const generator = join(projectRoot, 'tools', 'generate-assets.mjs');
const assetIds = ['sedan', 'cuv', 'roadside', 'garage', 'alley', 'two-way', 'park', 'carpark'];
const temporaryRoots = [];

function generate(root) {
  const result = spawnSync(process.execPath, [generator, root], { encoding: 'utf8' });
  expect(result.status, result.stderr).toBe(0);
}

function readGlb(path) {
  const bytes = readFileSync(path);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  expect(bytes.toString('ascii', 0, 4)).toBe('glTF');
  expect(view.getUint32(4, true)).toBe(2);
  expect(view.getUint32(8, true)).toBe(bytes.byteLength);

  const jsonLength = view.getUint32(12, true);
  expect(view.getUint32(16, true)).toBe(0x4e4f534a);
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength));
  const binaryHeader = 20 + jsonLength;
  const binaryLength = view.getUint32(binaryHeader, true);
  expect(view.getUint32(binaryHeader + 4, true)).toBe(0x004e4942);
  expect(binaryHeader + 8 + binaryLength).toBe(bytes.byteLength);
  return json;
}

function readGlbBytes(bytes) {
  const buffer = Buffer.from(bytes);
  return JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12)));
}

function assetPath(root, assetId) {
  const kind = assetId === 'sedan' || assetId === 'cuv' ? 'vehicles' : 'environments';
  return join(root, 'public', 'assets', kind, `${assetId}.glb`);
}

describe('phase 5 original GLB generator', () => {
  afterEach(() => {
    for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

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
    expect(checkAssets(projectRoot)).toHaveLength(8);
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
    const firstRoot = mkdtempSync(join(tmpdir(), 'park-core-assets-a-'));
    const secondRoot = mkdtempSync(join(tmpdir(), 'park-core-assets-b-'));
    temporaryRoots.push(firstRoot, secondRoot);
    generate(firstRoot);
    generate(secondRoot);

    const first = readFileSync(assetPath(firstRoot, assetId));
    const second = readFileSync(assetPath(secondRoot, assetId));
    expect(first).toEqual(second);
    const json = readGlb(assetPath(firstRoot, assetId));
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
  });

  it('keeps every selected pair below the five MB payload budget', () => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-payload-'));
    temporaryRoots.push(root);
    generate(root);
    for (const vehicle of ['sedan', 'cuv']) {
      for (const environment of ['roadside', 'garage']) {
        expect(readFileSync(assetPath(root, vehicle)).length +
          readFileSync(assetPath(root, environment)).length).toBeLessThanOrEqual(5_000_000);
      }
    }
  });

  it.each(['sedan', 'cuv'])('includes named vehicle nodes and dimensions for %s', (assetId) => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-vehicle-'));
    temporaryRoots.push(root);
    generate(root);
    const json = readGlb(assetPath(root, assetId));
    const nodes = json.nodes;
    const names = nodes.map((node) => node.name);
    const requiredNodes = [
      'Body', 'WheelFL', 'WheelFR', 'WheelRL', 'WheelRR',
      'DriverEye', 'MirrorRear', 'MirrorLeft', 'MirrorRight',
      'MirrorSurfaceRear', 'MirrorSurfaceLeft', 'MirrorSurfaceRight',
    ];

    for (const name of requiredNodes) expect(names).toContain(name);
    expect(new Set(['WheelFL', 'WheelFR', 'WheelRL', 'WheelRR'].map((name) =>
      names.indexOf(name))).size).toBe(4);
    expect(nodes.find((node) => node.name === 'DriverEye').translation).toHaveLength(3);
    expect(nodes[0].extras.dimensionsM).toEqual(
      assetId === 'sedan' ? [1.8, 1.45, 4.6] : [1.8, 1.62, 4.35],
    );
    expect(nodes[0].extras.origin).toBe('center-of-mass');
    expect(names).toContain('Dashboard');
    expect(names).toContain('SteeringWheel');
  });

  it.each(['sedan', 'cuv'])('gives the %s cockpit named, transformable instrument and control parts', (id) => {
    const controls = ['SteeringColumn', 'SteeringWheelPivot', 'SpeedometerNeedle',
      'IndicatorLeftLamp', 'IndicatorRightLamp', 'ParkingBrakeLamp', 'BrakePedal', 'AcceleratorPedal'];
    const glb = readGlbBytes(buildGlb(id));
    const names = glb.nodes.map((node) => node.name);
    for (const name of controls) expect(names).toContain(name);
    // Both consoles have a hand lever since the issue #32 promotion; with { shifter: false } only
    // the CUV keeps one (issue #12 CUV interior subtask).
    expect(names).toContain('ParkingBrakeLever');
    expect(readGlbBytes(buildGlb(id, { shifter: false })).nodes.map((n) => n.name).includes('ParkingBrakeLever'))
      .toBe(id === 'cuv');
    const node = (name) => glb.nodes.find((candidate) => candidate.name === name);
    const pivot = glb.nodes.indexOf(node('SteeringWheelPivot'));
    expect(node('SteeringColumn').children).toContain(pivot);
    expect(node('SteeringWheelPivot').children.map((index) => glb.nodes[index].name)).toEqual(['SteeringWheel']);
    expect(node('SteeringColumn').rotation[0]).toBeLessThan(0);
    for (const name of [...controls.slice(2), 'ParkingBrakeLever']) {
      expect(node(name).mesh, name).toBeTypeOf('number');
    }
    // asset-scene sets driven rotations outright, so every driven node must rest at identity.
    for (const name of ['SteeringWheelPivot', 'SpeedometerNeedle', 'BrakePedal', 'AcceleratorPedal',
      'ParkingBrakeLever']) {
      expect(node(name).rotation, name).toBeUndefined();
    }
    // The lever grip extends forward (-Z) from its rear hinge, so +X rotation lifts it.
    const lever = node('ParkingBrakeLever');
    const accessor = glb.accessors[glb.meshes[lever.mesh].primitives[0].attributes.POSITION];
    expect(accessor.min[2]).toBeLessThan(-0.15);
    expect(accessor.max[2]).toBeLessThan(0.01);
  });

  it.each(['sedan', 'cuv'])('adds batched exterior lit-lamp nodes under Exterior for %s by default', (id) => {
    // The lamps were approved and promoted (issue #11), so default generation authors them.
    expect(EXTERIOR_LAMPS_DEFAULT).toBe(true);
    const glb = readGlbBytes(buildGlb(id));
    const index = (name) => glb.nodes.findIndex((node) => node.name === name);
    const ancestors = (name) => {
      const chain = [];
      let current = index(name);
      while (current >= 0) {
        chain.push(glb.nodes[current].name);
        current = glb.nodes.findIndex((node) => node.children?.includes(current));
      }
      return chain;
    };
    for (const name of ['BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalLeftLit', 'TurnSignalRightLit']) {
      expect(glb.nodes[index(name)]?.mesh, name).toBeTypeOf('number');
      expect(ancestors(name), name).toContain('Exterior');
    }
    expect(buildGlb(id, { lamps: true })).toEqual(buildGlb(id));
  });

  it.each(['sedan', 'cuv'])('leaves the lit-lamp nodes out of %s with the lamps: false opt-out', (id) => {
    const names = readGlbBytes(buildGlb(id, { lamps: false })).nodes.map((node) => node.name);
    for (const name of ['BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalLeftLit', 'TurnSignalRightLit']) {
      expect(names).not.toContain(name);
    }
  });

  it('no longer accepts the retired --lamps candidate flag', () => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-lamps-'));
    temporaryRoots.push(root);
    const result = spawnSync(process.execPath, [generator, '--lamps', '--vehicle', 'sedan', '--out', root],
      { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(existsSync(assetPath(root, 'sedan'))).toBe(false);
  });

  const triangleCount = (json) => json.meshes.reduce((sum, mesh) => sum + mesh.primitives.reduce(
    (part, primitive) => part + json.accessors[primitive.indices].count / 3, 0), 0);

  it.each(['sedan', 'cuv'])('authors a movable DriverSeat under Cockpit for %s by default', (id) => {
    // The adjustable seat was approved and promoted (issue #23), so default generation authors it.
    expect(DRIVER_SEAT_DEFAULT).toBe(true);
    expect(buildGlb(id, { driverSeat: true })).toEqual(buildGlb(id));
    const plain = readGlbBytes(buildGlb(id, { driverSeat: false }));
    expect(plain.nodes.map((node) => node.name)).not.toContain('DriverSeat');
    const glb = readGlbBytes(buildGlb(id));
    const seatIndex = glb.nodes.findIndex((node) => node.name === 'DriverSeat');
    expect(seatIndex).toBeGreaterThan(0);
    expect(glb.nodes.filter((node) => node.name === 'DriverSeat')).toHaveLength(1);
    const cockpit = glb.nodes.find((node) => node.name === 'Cockpit');
    expect(cockpit.children).toContain(seatIndex);
    const seat = glb.nodes[seatIndex];
    // asset-scene sets the seat position outright, so it rests unrotated and unscaled.
    expect(seat.rotation).toBeUndefined();
    expect(seat.scale).toBeUndefined();
    expect(seat.translation[0]).toBeCloseTo(-0.31, 6);
    const meshes = (seat.children ?? []).map((index) => glb.nodes[index]);
    expect(meshes.map((node) => node.name)).toEqual(['DriverSeatParts']);
    // Driver seat geometry spans the seat (x about -0.31 +/- 0.2) and never reaches the passenger side.
    const accessor = glb.accessors[glb.meshes[meshes[0].mesh].primitives[0].attributes.POSITION];
    const offset = meshes[0].translation ?? [0, 0, 0];
    expect(seat.translation[0] + offset[0] + accessor.min[0]).toBeGreaterThan(-0.55);
    expect(seat.translation[0] + offset[0] + accessor.max[0]).toBeLessThan(-0.05);
    const seated = triangleCount(glb), fixed = triangleCount(plain);
    expect(Math.abs(seated - fixed)).toBeLessThanOrEqual(12);
    expect(seated).toBeLessThanOrEqual(10_000);
  });

  it('no longer accepts the retired --driver-seat candidate flag', () => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-driver-seat-'));
    temporaryRoots.push(root);
    const result = spawnSync(process.execPath, [generator, '--driver-seat', '--vehicle', 'sedan', '--out', root],
      { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(existsSync(assetPath(root, 'sedan'))).toBe(false);
  });

  const shifterNodes = ['ShifterPivot', 'GearLampP', 'GearLampR', 'GearLampN', 'GearLampD', 'ParkingBrakeLever'];

  it.each(['sedan', 'cuv'])('authors the gated shifter, gear lamps and lever for %s by default', (id) => {
    // The gated shifter cockpit was approved and promoted (issue #32), so default generation authors it.
    expect(SHIFTER_DEFAULT).toBe(true);
    expect(buildGlb(id, { shifter: true })).toEqual(buildGlb(id));
    const plainNames = readGlbBytes(buildGlb(id, { shifter: false })).nodes.map((node) => node.name);
    for (const name of shifterNodes.slice(0, 5)) expect(plainNames).not.toContain(name);
    const glb = readGlbBytes(buildGlb(id));
    const node = (name) => glb.nodes.find((candidate) => candidate.name === name);
    const cockpit = node('Cockpit');
    for (const name of shifterNodes) {
      expect(glb.nodes.filter((candidate) => candidate.name === name), name).toHaveLength(1);
      expect(cockpit.children, name).toContain(glb.nodes.indexOf(node(name)));
      expect(node(name).mesh, name).toBeTypeOf('number');
      // asset-scene sets the pivot position and the lever rotation outright.
      expect(node(name).rotation, name).toBeUndefined();
      expect(node(name).scale, name).toBeUndefined();
    }
    // The pivot rests in the P notch on the console gate plate; the stalk rises above it.
    const pivot = node('ShifterPivot');
    expect(pivot.translation[0]).toBeCloseTo(0, 6);
    expect(pivot.translation[2]).toBeCloseTo(-1.12 - 1.5 * 0.035, 6);
    const stalk = glb.accessors[glb.meshes[pivot.mesh].primitives[0].attributes.POSITION];
    expect(stalk.min[1]).toBeGreaterThanOrEqual(-0.001);
    expect(stalk.max[1]).toBeGreaterThan(0.1);
    // One gear letter at one place (digital readout): the four lit glyphs share a centre, at
    // least 12 x 16.5 mm, and sit inside the instrument cluster face, in front of it.
    const centres = ['P', 'R', 'N', 'D'].map((gear) => {
      const bounds = glb.accessors[glb.meshes[node(`GearLamp${gear}`).mesh].primitives[0].attributes.POSITION];
      expect(bounds.max[0] - bounds.min[0], gear).toBeGreaterThanOrEqual(0.012);
      expect(bounds.max[1] - bounds.min[1], gear).toBeGreaterThanOrEqual(0.0165);
      return [0, 1].map((axis) => (bounds.min[axis] + bounds.max[axis]) / 2);
    });
    for (const centre of centres) {
      expect(Math.abs(centre[0] - centres[0][0])).toBeLessThan(0.002);
      expect(Math.abs(centre[1] - centres[0][1])).toBeLessThan(0.002);
    }
    // The parking-brake lamp is the circled (P) symbol: a ring about 3 cm across,
    // flanked by bracket arcs, so it is wider than tall.
    const park = glb.accessors[glb.meshes[node('ParkingBrakeLamp').mesh].primitives[0].attributes.POSITION];
    expect(park.max[1] - park.min[1]).toBeGreaterThan(0.028);
    expect(park.max[0] - park.min[0]).toBeGreaterThan(park.max[1] - park.min[1]);
    for (const gear of ['P', 'R', 'N', 'D']) {
      const lamp = node(`GearLamp${gear}`);
      const bounds = glb.accessors[glb.meshes[lamp.mesh].primitives[0].attributes.POSITION];
      const eyeX = node('DriverEye').translation[0];
      expect(lamp.translation).toEqual([0, 0, 0]);
      expect(bounds.min[0]).toBeGreaterThan(eyeX - 0.19);
      expect(bounds.max[0]).toBeLessThan(eyeX + 0.19);
      expect(bounds.min[1]).toBeGreaterThan(0.885 - 0.055);
      expect(bounds.max[1]).toBeLessThan(0.885 + 0.055);
      expect(bounds.min[2]).toBeGreaterThan(-1.395);
    }
    // Both levers are centred between the seats, hinged ahead of the storage box (front z -0.61),
    // and 0.17 m long, so lowered or raised the grip stays well behind the cup holders (x +/-0.05,
    // r 0.03, rear edge z -0.90): it ends at z > -0.83 (the { shifter: false } CUV lever reaches -0.871).
    const lever = node('ParkingBrakeLever');
    expect(lever.translation[0]).toBeCloseTo(0, 6);
    expect(lever.translation[2]).toBeCloseTo(id === 'sedan' ? -0.635 : -0.64, 6);
    const lowered = glb.accessors[glb.meshes[lever.mesh].primitives[0].attributes.POSITION];
    expect(lever.translation[2] + lowered.min[2]).toBeGreaterThan(-0.83);
    expect(lever.translation[2] + lowered.max[2]).toBeLessThan(-0.61);
    if (id === 'cuv') {
      // The CUV hinge keeps its place; only the lever is shorter than the { shifter: false } one.
      const plain = readGlbBytes(buildGlb(id, { shifter: false }));
      const plainLever = plain.nodes.find((candidate) => candidate.name === 'ParkingBrakeLever');
      expect(lever.translation).toEqual(plainLever.translation);
      expect(plainLever.translation[2] + plain.accessors[plain.meshes[plainLever.mesh].primitives[0]
        .attributes.POSITION].min[2]).toBeLessThan(-0.86);
    }
    expect(triangleCount(glb)).toBeLessThanOrEqual(10_000);
  });

  it('no longer accepts the retired --shifter candidate flag', () => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-shifter-'));
    temporaryRoots.push(root);
    const result = spawnSync(process.execPath, [generator, '--shifter', '--vehicle', 'sedan', '--out', root],
      { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(existsSync(assetPath(root, 'sedan'))).toBe(false);
  });

  const telltaleNodes = ['HeadlightLamp', 'WiperLamp'];

  it.each(['sedan', 'cuv'])('authors the HeadlightLamp and WiperLamp telltales for %s by default', (id) => {
    // The telltales were approved and promoted (issue #64), so default generation authors them;
    // { telltales: false } remains as a programmatic opt-out.
    expect(TELLTALES_DEFAULT).toBe(true);
    expect(buildGlb(id, { telltales: true })).toEqual(buildGlb(id));
    const plainNames = readGlbBytes(buildGlb(id, { telltales: false })).nodes.map((node) => node.name);
    for (const name of telltaleNodes) expect(plainNames).not.toContain(name);
    const glb = readGlbBytes(buildGlb(id));
    const node = (name) => glb.nodes.find((candidate) => candidate.name === name);
    const bounds = (name) => glb.accessors[glb.meshes[node(name).mesh].primitives[0].attributes.POSITION];
    const cockpit = node('Cockpit');
    const eyeX = node('DriverEye').translation[0];
    for (const name of telltaleNodes) {
      expect(glb.nodes.filter((candidate) => candidate.name === name), name).toHaveLength(1);
      expect(cockpit.children, name).toContain(glb.nodes.indexOf(node(name)));
      expect(node(name).mesh, name).toBeTypeOf('number');
      expect(node(name).translation, name).toEqual([0, 0, 0]);
      expect(node(name).rotation, name).toBeUndefined();
      expect(node(name).scale, name).toBeUndefined();
      // On the instrument cluster face, in front of it, and big enough to read (about 2 x 1.3 cm).
      const box = bounds(name);
      expect(box.min[0], name).toBeGreaterThan(eyeX - 0.19);
      expect(box.max[0], name).toBeLessThan(eyeX + 0.19);
      expect(box.min[1], name).toBeGreaterThan(0.885 - 0.055);
      expect(box.max[1], name).toBeLessThan(0.885 + 0.055);
      expect(box.min[2], name).toBeGreaterThan(-1.395);
      expect(box.max[0] - box.min[0], name).toBeGreaterThanOrEqual(0.02);
      expect(box.max[1] - box.min[1], name).toBeGreaterThanOrEqual(0.012);
    }
    // Clear of every other cluster lamp (and of each other) by at least 3 mm.
    const others = ['IndicatorLeftLamp', 'IndicatorRightLamp', 'ParkingBrakeLamp', 'GearLampP', ...telltaleNodes];
    for (const name of telltaleNodes) for (const other of others.filter((candidate) => candidate !== name)) {
      const a = bounds(name), b = bounds(other);
      const apart = [0, 1].some((axis) => a.min[axis] > b.max[axis] + 0.003 || b.min[axis] > a.max[axis] + 0.003);
      expect(apart, `${name} vs ${other}`).toBe(true);
    }
    // Everything else matches the opt-out: the telltales only add the two nodes.
    expect(glb.nodes.map((candidate) => candidate.name).filter((name) => !telltaleNodes.includes(name)))
      .toEqual(plainNames);
    expect(triangleCount(glb)).toBeLessThanOrEqual(10_000);
  });

  /** Every vertex of a named mesh in its own node frame. */
  function meshVertices(bytes, name) {
    const buffer = Buffer.from(bytes);
    const json = readGlbBytes(bytes);
    const node = json.nodes.find((candidate) => candidate.name === name);
    const accessor = json.accessors[json.meshes[node.mesh].primitives[0].attributes.POSITION];
    const start = 20 + buffer.readUInt32LE(12) + 8 + json.bufferViews[accessor.bufferView].byteOffset;
    return Array.from({ length: accessor.count }, (_, i) =>
      [0, 1, 2].map((axis) => buffer.readFloatLE(start + (i * 3 + axis) * 4)));
  }

  /** A windshield-plane point (x right, y up the slope, n outward) in the Body frame. */
  function onWindshield(spec, x, y, n = 0) {
    const s = Math.sin(spec.slopeRad), c = Math.cos(spec.slopeRad);
    return [spec.footM[0] + x, spec.footM[1] + y * s + n * c, spec.footM[2] + y * c - n * s];
  }

  it.each(['sedan', 'cuv'])('places the %s windshield contract on the authored glass', (id) => {
    const spec = windshields[id];
    const vertices = meshVertices(buildGlb(id), 'StaticWindowFaces');
    for (const [x, y] of [[-spec.halfWidthBottomM, 0], [spec.halfWidthBottomM, 0],
      [spec.halfWidthTopM, spec.heightM], [-spec.halfWidthTopM, spec.heightM]]) {
      const corner = onWindshield(spec, x, y);
      const nearest = Math.min(...vertices.map((v) => Math.hypot(...v.map((value, i) => value - corner[i]))));
      expect(nearest).toBeLessThan(0.002);
    }
  });

  const wiperNodes = ['WiperArmLeft', 'WiperArmRight'];

  it.each(['sedan', 'cuv'])('authors two %s wiper arms unless opted out', (id) => {
    expect(WIPER_ARMS_DEFAULT).toBe(true);
    expect(buildGlb(id, { wiperArms: true })).toEqual(buildGlb(id));
    const plain = readGlbBytes(buildGlb(id, { wiperArms: false })), bytes = buildGlb(id);
    const glb = readGlbBytes(bytes), spec = windshields[id];
    const names = (json) => json.nodes.map((node) => node.name);
    for (const name of wiperNodes) expect(names(plain)).not.toContain(name);
    expect(names(glb).filter((name) => !wiperNodes.includes(name))).toEqual(names(plain));
    const body = glb.nodes.find((node) => node.name === 'Body');
    const rotate = ([qx, qy, qz, qw], v) => {
      const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const t = cross([qx, qy, qz], v).map((value) => 2 * value), u = cross([qx, qy, qz], t);
      return v.map((value, i) => value + qw * t[i] + u[i]);
    };
    wiperNodes.forEach((name, index) => {
      const node = glb.nodes.find((candidate) => candidate.name === name);
      const blade = spec.blades[index];
      expect(body.children).toContain(glb.nodes.indexOf(node));
      const pivot = onWindshield(spec, blade.pivotXM, spec.pivotYM);
      node.translation.forEach((value, axis) => expect(value).toBeCloseTo(pivot[axis], 3));
      const vertices = meshVertices(bytes, name);
      // A vertex on the plane with the arm turned `angle` from rest: [right, up the slope, outward].
      const placed = (v, angle) => {
        const turned = [v[0] * Math.cos(angle) - v[1] * Math.sin(angle), v[0] * Math.sin(angle) + v[1] * Math.cos(angle), v[2]];
        const at = rotate(node.rotation, turned).map((value, axis) => value + node.translation[axis] - spec.footM[axis]);
        const s = Math.sin(spec.slopeRad), c = Math.cos(spec.slopeRad);
        return [at[0], at[1] * s + at[2] * c, at[1] * c - at[2] * s];
      };
      for (const angle of [0, spec.sweepRad]) {
        const points = vertices.map((v) => placed(v, angle));
        for (const [, , out] of points) {
          expect(out).toBeGreaterThanOrEqual(0.002);
          expect(out).toBeLessThanOrEqual(0.06);
        }
        const along = spec.restRad + angle;
        const reach = Math.max(...points.map(([x, y]) =>
          (x - blade.pivotXM) * Math.cos(along) + (y - spec.pivotYM) * Math.sin(along)));
        expect(Math.abs(reach - blade.lengthM)).toBeLessThan(0.01);
      }
      const triangles = glb.accessors[glb.meshes[node.mesh].primitives[0].indices].count / 3;
      expect(triangles).toBeLessThanOrEqual(120);
    });
    expect(triangleCount(glb)).toBeLessThanOrEqual(10_000);
    // Parked cars clone Exterior and the wheels.
    const subtree = (index) => [glb.nodes[index], ...(glb.nodes[index].children ?? []).flatMap(subtree)];
    const parked = glb.nodes.flatMap((node, index) =>
      node.name === 'Exterior' || /^Wheel[FR][LR]$/.test(node.name) ? subtree(index) : []);
    const parkedTriangles = parked.filter((node) => node.mesh !== undefined).reduce((sum, node) =>
      sum + glb.accessors[glb.meshes[node.mesh].primitives[0].indices].count / 3, 0);
    expect(parkedTriangles).toBeLessThanOrEqual(4000);
  });

  it('has retired the wiper-arm candidate flag', () => {
    for (const args of [[generator, '--wiper-arms', '--vehicle', 'sedan'],
      [join(projectRoot, 'tools', 'asset-workflow.mjs'), 'check', '--vehicle', 'sedan', '--wiper-arms']]) {
      const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('--wiper-arms');
      expect(result.stderr).toContain('ERR_PARSE_ARGS_UNKNOWN_OPTION');
    }
  });

  const secondaryNodes = ['SeatbeltLamp', 'HazardLamp'];

  it.each(['sedan', 'cuv'])('authors the SeatbeltLamp and HazardLamp cluster lamps for %s by default', (id) => {
    // The lamps were approved and promoted (issue #96), so default generation authors them;
    // { secondary: false } remains as a programmatic opt-out.
    expect(SECONDARY_DEFAULT).toBe(true);
    expect(buildGlb(id, { secondary: true })).toEqual(buildGlb(id));
    const plainNames = readGlbBytes(buildGlb(id, { secondary: false })).nodes.map((node) => node.name);
    for (const name of secondaryNodes) expect(plainNames).not.toContain(name);
    const glb = readGlbBytes(buildGlb(id));
    const node = (name) => glb.nodes.find((candidate) => candidate.name === name);
    const bounds = (name) => glb.accessors[glb.meshes[node(name).mesh].primitives[0].attributes.POSITION];
    const cockpit = node('Cockpit');
    const eyeX = node('DriverEye').translation[0];
    for (const name of secondaryNodes) {
      expect(glb.nodes.filter((candidate) => candidate.name === name), name).toHaveLength(1);
      expect(cockpit.children, name).toContain(glb.nodes.indexOf(node(name)));
      expect(node(name).mesh, name).toBeTypeOf('number');
      expect(node(name).translation, name).toEqual([0, 0, 0]);
      expect(node(name).rotation, name).toBeUndefined();
      expect(node(name).scale, name).toBeUndefined();
      // On the instrument cluster face, in front of it, and big enough to read (about 2 x 1.4 cm).
      const box = bounds(name);
      expect(box.min[0], name).toBeGreaterThan(eyeX - 0.19);
      expect(box.max[0], name).toBeLessThan(eyeX + 0.19);
      expect(box.min[1], name).toBeGreaterThan(0.885 - 0.055);
      expect(box.max[1], name).toBeLessThan(0.885 + 0.055);
      expect(box.min[2], name).toBeGreaterThan(-1.395);
      expect(box.max[0] - box.min[0], name).toBeGreaterThanOrEqual(0.016);
      expect(box.max[1] - box.min[1], name).toBeGreaterThanOrEqual(0.012);
    }
    // Clear of every other cluster lamp (and of each other) by at least 3 mm.
    const others = ['IndicatorLeftLamp', 'IndicatorRightLamp', 'ParkingBrakeLamp', 'GearLampP',
      ...telltaleNodes, ...secondaryNodes];
    for (const name of secondaryNodes) for (const other of others.filter((candidate) => candidate !== name)) {
      const a = bounds(name), b = bounds(other);
      const apart = [0, 1].some((axis) => a.min[axis] > b.max[axis] + 0.003 || b.min[axis] > a.max[axis] + 0.003);
      expect(apart, `${name} vs ${other}`).toBe(true);
    }
    // Everything else matches the opt-out: the lamps only add the two nodes.
    expect(glb.nodes.map((candidate) => candidate.name).filter((name) => !secondaryNodes.includes(name)))
      .toEqual(plainNames);
    expect(triangleCount(glb)).toBeLessThanOrEqual(10_000);
  });

  it('no longer accepts the retired --secondary candidate flag', () => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-secondary-'));
    temporaryRoots.push(root);
    const result = spawnSync(process.execPath, [generator, '--secondary', '--vehicle', 'sedan', '--out', root],
      { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(existsSync(assetPath(root, 'sedan'))).toBe(false);
  });

  it('no longer accepts the retired --telltales candidate flag', () => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-telltales-'));
    temporaryRoots.push(root);
    const result = spawnSync(process.execPath, [generator, '--telltales', '--vehicle', 'sedan', '--out', root],
      { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(existsSync(assetPath(root, 'sedan'))).toBe(false);
  });

  it.each(['sedan', 'cuv'])('keeps the hood below the driver eye for %s', (assetId) => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-cockpit-'));
    temporaryRoots.push(root);
    generate(root);
    const json = readGlb(assetPath(root, assetId));
    const parents = new Map();
    json.nodes.forEach((node, parentIndex) =>
      node.children?.forEach((childIndex) => parents.set(childIndex, parentIndex)));
    const worldY = (nodeIndex) => {
      let y = 0;
      for (let index = nodeIndex; index !== undefined; index = parents.get(index)) {
        y += json.nodes[index].translation?.[1] ?? 0;
      }
      return y;
    };
    const hoodIndex = json.nodes.findIndex((node) => node.name === 'Hood');
    const hood = json.nodes[hoodIndex];
    const primitive = json.meshes[hood.mesh].primitives[0];
    const bounds = json.accessors[primitive.attributes.POSITION];
    const hoodTop = worldY(hoodIndex) + bounds.max[1];
    const eye = json.nodes.find((node) => node.name === 'DriverEye');

    expect(hoodTop).toBeLessThan(eye.translation[1]);
  });

  it.each(['sedan', 'cuv'])('keeps cockpit shell geometry inside the body bounds for %s', (assetId) => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-cockpit-bounds-'));
    temporaryRoots.push(root);
    generate(root);
    const json = readGlb(assetPath(root, assetId));
    const parents = new Map();
    json.nodes.forEach((node, parentIndex) =>
      node.children?.forEach((childIndex) => parents.set(childIndex, parentIndex)));
    const worldY = (nodeIndex) => {
      let y = 0;
      for (let index = nodeIndex; index !== undefined; index = parents.get(index)) {
        y += json.nodes[index].translation?.[1] ?? 0;
      }
      return y;
    };
    const meshTop = (name) => {
      const nodeIndex = json.nodes.findIndex((node) => node.name === name);
      const primitive = json.meshes[json.nodes[nodeIndex].mesh].primitives[0];
      return worldY(nodeIndex) + json.accessors[primitive.attributes.POSITION].max[1];
    };

    expect(meshTop('Cabin')).toBeLessThanOrEqual(meshTop('Body'));
    expect(meshTop('Windshield')).toBeLessThanOrEqual(meshTop('Body'));
    expect(meshTop('RearWindow')).toBeLessThanOrEqual(meshTop('Body'));
  });

  it.each(['sedan', 'cuv'])('offsets the %s cabin by the eye shift and keeps it inside the body', (assetId) => {
    const json = readGlbBytes(buildGlb(assetId));
    const parents = new Map();
    json.nodes.forEach((node, parentIndex) =>
      node.children?.forEach((childIndex) => parents.set(childIndex, parentIndex)));
    // Translations only: the cabin meshes checked here sit under unrotated nodes.
    const origin = (nodeIndex) => {
      const sum = [0, 0, 0];
      for (let index = nodeIndex; index !== undefined; index = parents.get(index)) {
        json.nodes[index].translation?.forEach((value, axis) => { sum[axis] += value; });
      }
      return sum;
    };
    const named = (name) => json.nodes.findIndex((node) => node.name === name);
    const bounds = (name) => {
      const index = named(name);
      const accessor = json.accessors[json.meshes[json.nodes[index].mesh].primitives[0].attributes.POSITION];
      const offset = origin(index);
      return { min: accessor.min.map((v, axis) => v + offset[axis]), max: accessor.max.map((v, axis) => v + offset[axis]) };
    };
    const profile = profiles[assetId];
    const designEye = [1.12, -0.665];
    const cockpit = json.nodes[named('Cockpit')].translation;
    // Cockpit = ground plane (-COM) shifted up by the eye height difference.
    expect(cockpit[1]).toBeCloseTo(profile.driverEyeLocalM[1] - designEye[0], 6);
    expect(cockpit[2]).toBeCloseTo(profile.driverEyeLocalM[2] - designEye[1], 6);
    const body = bounds('Body');
    for (const name of ['SeatsAndInterior', 'Dashboard']) {
      const cabin = bounds(name);
      for (const axis of [0, 1, 2]) {
        expect(cabin.min[axis], `${name} min ${axis}`).toBeGreaterThanOrEqual(body.min[axis] - 1e-6);
        expect(cabin.max[axis], `${name} max ${axis}`).toBeLessThanOrEqual(body.max[axis] + 1e-6);
      }
    }
  });

  it.each(['roadside', 'garage'])('includes authored environment geometry for %s', (assetId) => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-environment-'));
    temporaryRoots.push(root);
    generate(root);
    const json = readGlb(assetPath(root, assetId));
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
      const names = readGlbBytes(buildGlb(id)).nodes.map((node) => node.name);
      expect(names).toContain('PedestrianTemplate');
      expect(buildGlb(id, { pedestrians: true })).toEqual(buildGlb(id));
      const optOut = readGlbBytes(buildGlb(id, { pedestrians: false })).nodes.map((node) => node.name);
      expect(optOut).not.toContain('PedestrianTemplate');
    });

    it.each(['sedan', 'cuv'])('does not change vehicle %s with the option off', (id) => {
      expect(buildGlb(id, { pedestrians: false })).toEqual(buildGlb(id));
    });

    it('rejects the retired --pedestrians flag', () => {
      const result = spawnSync(process.execPath, [generator, '--pedestrians'], { encoding: 'utf8' });
      expect(result.status).not.toBe(0);
    });
  });
});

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
  afterEach(() => {
    for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  /** The explicit canopy allowance for `tree-trunk` art (issue #52 park). */
  const CANOPY_BASE_M = 2.2, CANOPY_RADIUS_M = 2.6;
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
    garage: ['structure', ['bollard', 'booth', 'building', 'cabinet', 'glass', 'rail', 'ramp', 'slab', 'wall']],
  };
  const drawnAs = (id, art) => {
    const [name, arts] = DRAWN_TOGETHER[id] ?? [null, []];
    return arts.includes(art) ? name : art;
  };
  /** The node each mesh of solids hangs under: the loader keeps the basement's ceiling out of the overhead inset. */
  const parentOf = (id, art) => (id === 'garage' && { pillar: 'Pillars', ceiling: 'Ceiling' }[art]) || 'WallsAndCurbs';
  const solidsName = (art) =>
    `${art[0].toUpperCase()}${art.slice(1).replace(/-(.)/g, (_, c) => c.toUpperCase())}Solids`;
  const promotedLayouts = { garage: basementLayout, roadside: oneWayLayout, alley: alleyLayout, 'two-way': twoWayLayout, park: parkLayout,
    carpark: carparkLayout };
  const layouts = promotedLayouts;
  const triangleCount = (json) => json.meshes.reduce((sum, mesh) => sum + mesh.primitives.reduce(
    (part, primitive) => part + json.accessors[primitive.indices].count / 3, 0), 0);
  const childNames = (json, name) => {
    const node = json.nodes.find((item) => item.name === name);
    return (node?.children ?? []).map((index) => json.nodes[index].name);
  };
  /** World-space positions of one mesh node (translations only; the generator never rotates them). */
  const meshPositions = (json, bytes, name) => {
    const index = json.nodes.findIndex((node) => node.name === name);
    const node = json.nodes[index];
    const accessor = json.accessors[json.meshes[node.mesh].primitives[0].attributes.POSITION];
    const view = json.bufferViews[accessor.bufferView];
    const buffer = Buffer.from(bytes);
    const binaryStart = 20 + buffer.readUInt32LE(12) + 8;
    const offset = node.translation ?? [0, 0, 0];
    return Array.from({ length: accessor.count }, (_, i) => [0, 1, 2].map((axis) =>
      buffer.readFloatLE(binaryStart + view.byteOffset + (i * 3 + axis) * 4) + offset[axis]));
  };

  /** The triangles of one mesh, as three points each. */
  const meshTriangles = (json, bytes, name) => {
    const at = meshPositions(json, bytes, name);
    const node = json.nodes.find((item) => item.name === name);
    const accessor = json.accessors[json.meshes[node.mesh].primitives[0].indices];
    const buffer = Buffer.from(bytes);
    const start = 20 + buffer.readUInt32LE(12) + 8 + json.bufferViews[accessor.bufferView].byteOffset;
    return Array.from({ length: accessor.count / 3 }, (_, i) =>
      [0, 1, 2].map((corner) => at[buffer.readUInt16LE(start + (i * 3 + corner) * 2)]));
  };
  /** Names of the meshes drawn whatever the map's props: all but the hidden templates. */
  const drawnMeshes = (json) => {
    const hidden = new Set();
    const hide = (index) => {
      hidden.add(index);
      (json.nodes[index].children ?? []).forEach(hide);
    };
    json.nodes.forEach((node, index) => {
      if (/Template/.test(node.name)) hide(index);
    });
    return json.nodes.filter((node, index) => node.mesh !== undefined && !hidden.has(index)).map(({ name }) => name);
  };
  /** What hangs lowest over each point of a 0.2 m grid, and how high over the floor; paint does not count. */
  const lowestOver = (triangles, floorAt) => {
    const lowest = new Map();
    const step = 0.2;
    for (const { name, points: [a, b, c] } of triangles) {
      const area = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
      if (Math.abs(area) < 1e-9) continue;
      const range = (axis) => [Math.ceil(Math.min(a[axis], b[axis], c[axis]) / step),
        Math.floor(Math.max(a[axis], b[axis], c[axis]) / step)];
      const [i0, i1] = range(0), [j0, j1] = range(2);
      for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
          const [x, z] = [i * step, j * step];
          const u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / area;
          const v = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / area;
          if (u < 0 || v < 0 || u + v > 1) continue;
          const over = a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]) - floorAt(x, z);
          const key = `${x.toFixed(1)}, ${z.toFixed(1)}`;
          if (over > 0.06 && over < (lowest.get(key)?.over ?? Infinity)) lowest.set(key, { x, z, over, name });
        }
      }
    }
    return [...lowest.values()];
  };

  it('lists no candidate once the carpark is approved', () => {
    expect(CANDIDATE_ENVIRONMENT_IDS).toEqual([]);
  });

  it.each(Object.keys(layouts))('builds a deterministic %s GLB with the environment contract nodes', (id) => {
    const bytes = buildGlb(id);
    expect(buildGlb(id)).toEqual(bytes);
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
    const largestVehicle = Math.max(buildGlb('sedan').length, buildGlb('cuv').length);
    expect(bytes.length + largestVehicle).toBeLessThanOrEqual(5_000_000);
  });

  it.each(Object.keys(layouts))('draws the %s solids at exactly their boxes, one mesh per art class', (id) => {
    const bytes = buildGlb(id);
    const json = readGlbBytes(bytes);
    const byArt = Map.groupBy(layouts[id].solids, (solid) => drawnAs(id, solid.art));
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
      // What the basement and the alley draw off their solids has tests of its own below.
      for (const point of id === 'garage' || id === 'alley' ? [] : points) {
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

  describe('the basement (issue #117)', () => {
    const bytes = buildGlb('garage');
    const json = readGlbBytes(bytes);
    const points = (name) => meshPositions(json, bytes, name);
    const triangles = (name) => meshTriangles(json, bytes, name);
    const floorAt = (x, z) => floorHeightAt(basementFloor, x, z);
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
            expect(over >= CANOPY_BASE_M - 1e-4 || solids.some((solid) => inSolid(solid, point)) || inLobby(point)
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
      expect(open.filter(({ over }) => over < CANOPY_BASE_M - 1e-4)).toEqual([]);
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

    it('hangs each round mirror clear of walls and pipes', () => {
      const RIM_M = 0.36;
      const parts = triangles('CeilingSolids');
      for (const { at, look } of basementMirrors) {
        const length = Math.hypot(...look), [nx, nz] = look.map((value) => value / length);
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

  // The outdoor maps drawn in detail: `art` is what the design says it drew, from the same data.
  describe.each([
    ['alley', alleyLayout, alleyArt, ['LaneSurface', 'SpotLines'], 7],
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
        // Someone can stand 1 m in front of its middle.
        const [x, , z] = onWall(word, 0, 0, 1);
        expect(solids.some((solid) => solid.art !== 'stall' && overPlan(solid, x, z, 0)), `reading ${text}`).toBe(false);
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

  it('draws nothing new to drive into on the ground of lesson 5', () => {
    const bytes = buildGlb('alley');
    const json = readGlbBytes(bytes);
    const { centerM: [x, , z], halfWidthM, halfLengthM } = scenarios[5].drivingBounds;
    for (const name of drawnMeshes(json).filter((item) => item !== 'Ground')) {
      const low = meshPositions(json, bytes, name).filter(([px, py, pz]) => py > 0.03 && py < CANOPY_BASE_M
        && Math.abs(px - x) < halfLengthM - 0.05 && Math.abs(pz - z) < halfWidthM - 0.05
        && !alleyLayout.solids.some((solid) => Math.abs(px - solid.centerM[0]) <= solid.halfExtentsM[0] + 0.0451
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

  it('builds every map byte for byte as approved', () => {
    const approved = {
      garage: 'ee2540f654b335d5087f0acaec189203ecd57e7ed2630ca5cdb8fcdd84d6f24f',
      roadside: 'e21c3af13934eb345cd022e5540a286a29f7f9b9b61d50b5bc77acdf1c218ca7',
      alley: '338b019435db77fb48de14836bceabc068f1cade6d34496ca30cdae4c4519f9c',
      'two-way': '70a0afabbafb7ea2315bd54fc5954c955c7affab0dfdfed79ec8fe296aadd845',
      park: 'd1f19a819542f25ad83d09f86bd5955e1fc4f2b054d3a01fcfec1bfe58c9bb7b',
      carpark: '413de90767b391d558cab17a67f8ee46fa9d82283fc10caf3703f91c3028fe11',
    };
    for (const [id, sha256] of Object.entries(approved)) {
      expect(createHash('sha256').update(buildGlb(id)).digest('hex'), id).toBe(sha256);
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

  it('hangs the carpark ceiling beams at least CUV height + 0.15 m over each covered deck', () => {
    const bytes = buildGlb('carpark');
    const points = meshPositions(readGlbBytes(bytes), bytes, 'Beams');
    expect(points.length).toBeGreaterThan(0);
    const floors = [0, 2.8];
    for (const [, y] of points) {
      const floor = Math.max(...floors.filter((f) => f <= y));
      expect(y - floor, `beam vertex at ${y}`).toBeGreaterThanOrEqual(profiles.cuv.bodySizeM[1] + 0.15);
    }
  });

  it.each(Object.keys(layouts))('writes the candidate %s only where --environment --out points, mirroring the repo layout', (id) => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-candidate-'));
    temporaryRoots.push(root);
    const result = spawnSync(process.execPath, [generator, '--environment', id, '--out', root],
      { encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
    expect(readFileSync(assetPath(root, id))).toEqual(Buffer.from(buildGlb(id)));
    for (const other of [...assetIds, ...Object.keys(layouts)].filter((name) => name !== id)) {
      expect(existsSync(assetPath(root, other)), other).toBe(false);
    }
  });

  it('keeps any candidate out of the default generation and asset check, and promoted maps in', () => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-default-'));
    temporaryRoots.push(root);
    generate(root);
    expect(checkAssets(projectRoot).map((report) => report.id)).toEqual(assetIds);
    for (const id of Object.keys(promotedLayouts)) {
      expect(existsSync(assetPath(root, id)), id).toBe(true);
      expect(existsSync(assetPath(projectRoot, id)), id).toBe(true);
    }
    for (const id of CANDIDATE_ENVIRONMENT_IDS) {
      expect(existsSync(assetPath(root, id)), id).toBe(false);
      expect(() => checkAssets(projectRoot, [id])).toThrow(`Unknown asset: ${id}`);
      expect(existsSync(assetPath(projectRoot, id)), id).toBe(false);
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
});
