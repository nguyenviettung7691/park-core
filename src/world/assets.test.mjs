import { Box3, BufferGeometry, Mesh, Quaternion, Raycaster, Vector3 } from 'three';
import { profiles } from '../vehicle/profiles.ts';
import { deriveVehicleAssetContract } from '../vehicle/asset-contract.ts';
import { deriveGeometry } from '../vehicle/geometry.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildGlb } from '../../tools/generate-assets.mjs';
import { AssetLoadError, loadSceneAssets, showDriveNodes } from './assets.ts';
import { collidersForEnvironment, prototypeYard } from './colliders.ts';
import { alleyLayout } from './maps/alley.ts';
import { basementLayout } from './maps/basement.ts';
import { oneWayLayout } from './maps/oneWay.ts';
import { twoWayLayout } from './maps/twoWay.ts';
import { parkLayout } from './maps/park.ts';
import { carparkLayout } from './maps/carpark.ts';
import { PROP_SPECS, templatesFor } from './props.ts';
import { createParkedVehicle } from '../render/parked-vehicle.ts';
import { createNpcCar } from '../render/npc-car.ts';
import { NPC_CAR_HALF_EXTENTS_M } from './actor-schedules.ts';

const assetBytes = {
  '/assets/vehicles/sedan.glb': buildGlb('sedan'),
  '/assets/vehicles/cuv.glb': buildGlb('cuv'),
  '/assets/environments/roadside.glb': buildGlb('roadside'),
  '/assets/environments/garage.glb': buildGlb('garage'),
};

function rewriteJson(bytes, mutate) {
  const source = Buffer.from(bytes);
  const jsonLength = source.readUInt32LE(12);
  const json = JSON.parse(source.toString('utf8', 20, 20 + jsonLength));
  mutate(json);
  const jsonBytes = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPadding = (4 - jsonBytes.length % 4) % 4;
  const jsonChunk = Buffer.concat([jsonBytes, Buffer.alloc(jsonPadding, 0x20)]);
  const binaryHeaderOffset = 20 + jsonLength;
  const binaryLength = source.readUInt32LE(binaryHeaderOffset);
  const binaryChunk = source.subarray(binaryHeaderOffset, binaryHeaderOffset + 8 + binaryLength);
  const totalLength = 12 + 8 + jsonChunk.length + binaryChunk.length;
  const header = Buffer.alloc(20);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);
  header.writeUInt32LE(jsonChunk.length, 12);
  header.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([header, jsonChunk, binaryChunk]);
}

function mockedFetch(records = assetBytes, knownLengths = true) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    const path = new URL(String(url), 'https://park-core.test').pathname;
    calls.push({ path, signal: init?.signal });
    const bytes = records[path];
    if (!bytes) return new Response(null, { status: 404 });
    const headers = knownLengths ? { 'content-length': String(bytes.byteLength) } : {};
    return new Response(bytes, { status: 200, headers });
  }));
  return calls;
}

function disposalEvents(assets) {
  const disposed = [];
  const seen = new Set();
  for (const root of [assets.environment, assets.vehicle]) {
    root.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      for (const resource of [object.geometry, ...[].concat(object.material)]) {
        if (seen.has(resource)) continue;
        seen.add(resource);
        resource.addEventListener('dispose', () => disposed.push(resource));
      }
    });
  }
  return { disposed, expected: seen.size };
}

// Tests may put a stand-in layout here to exercise prop templates.
const testLayouts = vi.hoisted(() => ({}));
vi.mock('./maps/index.ts', () => ({ mapLayouts: testLayouts }));
const mapLayouts = { garage: basementLayout, roadside: oneWayLayout, alley: alleyLayout, 'two-way': twoWayLayout,
  park: parkLayout, carpark: carparkLayout };

beforeEach(() => { Object.assign(testLayouts, mapLayouts); });

afterEach(() => { vi.unstubAllGlobals(); });

/** Garage bytes whose `PropTemplates` group holds the named templates instead of its own. */
function garageWithTemplates(names, { mesh = true } = {}) {
  return rewriteJson(assetBytes['/assets/environments/garage.glb'], (json) => {
    const groundMesh = json.nodes.find((node) => node.name === 'Ground').mesh;
    const group = json.nodes.find((node) => node.name === 'PropTemplates');
    for (const index of group.children) json.nodes[index].name = 'Unused';
    for (const name of names) {
      group.children.push(json.nodes.push(mesh ? { name, mesh: groundMesh } : { name }) - 1);
    }
  });
}

describe('phase 5 scene asset loading', () => {
  it('loads a generated candidate after coordinated dimension and eye contract changes', async () => {
    const changed = { ...profiles.sedan,
      bodySizeM: [1.82, 1.47, 4.62],
      frontOverhangM: 0.91, rearOverhangM: 1.01,
      mirrorWidthM: 2.06, mirrorHeightM: 0.97,
      driverEyeLocalM: [-0.36, 0.63, profiles.sedan.driverEyeLocalM[2]] };
    vi.resetModules();
    vi.doMock('../vehicle/profiles.ts', () => ({ profiles: { ...profiles, sedan: changed } }));
    try {
      const { buildGlb: buildCandidate } = await import('../../tools/generate-assets.mjs');
      const { loadSceneAssets: loadCandidate } = await import('./assets.ts');
      const bytes = buildCandidate('sedan');
      expect(bytes).not.toEqual(assetBytes['/assets/vehicles/sedan.glb']);
      mockedFetch({ ...assetBytes, '/assets/vehicles/sedan.glb': bytes });
      const assets = await loadCandidate('garage', 'sedan', new AbortController().signal);
      try {
        expect(assets.anchors.driverEyeLocalM[1]).toBeCloseTo(0.63);
        const body = assets.vehicle.getObjectByName('Body');
        body.geometry.computeBoundingBox();
        const bounds = body.geometry.boundingBox.clone().applyMatrix4(body.matrixWorld);
        expect(bounds.getSize(new Vector3()).toArray()).toEqual([
          expect.closeTo(1.82, 4), expect.closeTo(1.32, 4), expect.closeTo(4.62, 4),
        ]);
      } finally { assets.dispose(); }
    } finally {
      vi.doUnmock('../vehicle/profiles.ts');
      vi.resetModules();
    }
  });

  it.each([
    ['MirrorRear', (node) => { node.rotation = [0, 0, 0, 1]; }],
    ['WheelFL', (node) => { node.translation[0] += 0.1; }],
  ])('rejects a wrong %s pose with a node-specific diagnostic', async (name, mutate) => {
    const records = { ...assetBytes,
      '/assets/vehicles/sedan.glb': rewriteJson(assetBytes['/assets/vehicles/sedan.glb'],
        (json) => mutate(json.nodes.find((node) => node.name === name))) };
    mockedFetch(records);
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({ reason: 'invalid-contract', cause: { message: expect.stringContaining(name) } });
  });

  it.each(['sedan', 'cuv'])('loads %s with or without the optional DriverSeat node', async (id) => {
    mockedFetch({ ...assetBytes, [`/assets/vehicles/${id}.glb`]: buildGlb(id, { driverSeat: false }) });
    const plain = await loadSceneAssets('garage', id, new AbortController().signal);
    try { expect(plain.vehicle.getObjectByName('DriverSeat')).toBeUndefined(); } finally { plain.dispose(); }
    mockedFetch();
    const seated = await loadSceneAssets('garage', id, new AbortController().signal);
    try {
      const seat = seated.vehicle.getObjectByName('DriverSeat');
      expect(seat?.parent?.name).toBe('Cockpit');
      expect(seat?.getObjectByName('DriverSeatParts')).toBeInstanceOf(Mesh);
    } finally { seated.dispose(); }
  });

  it('rejects a rotated DriverSeat, whose seat offset would not follow the vehicle axes', async () => {
    const bytes = rewriteJson(buildGlb('sedan'), (json) => {
      json.nodes.find((node) => node.name === 'DriverSeat').rotation = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
    });
    mockedFetch({ ...assetBytes, '/assets/vehicles/sedan.glb': bytes });
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({ reason: 'invalid-contract', cause: { message: expect.stringContaining('DriverSeat') } });
  });

  it.each(['sedan', 'cuv'])('loads %s with or without the optional gate and lamp nodes', async (id) => {
    mockedFetch({ ...assetBytes, [`/assets/vehicles/${id}.glb`]: buildGlb(id, { shifter: false }) });
    const plain = await loadSceneAssets('garage', id, new AbortController().signal);
    try { expect(plain.vehicle.getObjectByName('ShifterPivot')).toBeUndefined(); } finally { plain.dispose(); }
    mockedFetch();
    const assets = await loadSceneAssets('garage', id, new AbortController().signal);
    try {
      for (const name of ['ShifterPivot', 'GearLampP', 'GearLampR', 'GearLampN', 'GearLampD', 'ParkingBrakeLever',
        'HeadlightLamp', 'WiperLamp']) {
        expect(assets.vehicle.getObjectByName(name), name).toBeDefined();
      }
    } finally { assets.dispose(); }
  });

  it('rejects more than one ShifterPivot or a scaled one', async () => {
    const duplicate = rewriteJson(buildGlb('sedan'), (json) => {
      const index = json.nodes.findIndex((node) => node.name === 'ShifterPivot');
      const copy = json.nodes.push({ ...json.nodes[index], children: undefined }) - 1;
      json.nodes.find((node) => node.name === 'Cockpit').children.push(copy);
    });
    mockedFetch({ ...assetBytes, '/assets/vehicles/sedan.glb': duplicate });
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({ reason: 'invalid-contract', cause: { message: expect.stringContaining('ShifterPivot') } });
    for (const mutate of [(node) => { node.scale = [1.2, 1, 1]; },
      (node) => { node.rotation = [0, Math.SQRT1_2, 0, Math.SQRT1_2]; }]) {
      const bytes = rewriteJson(buildGlb('sedan'), (json) =>
        mutate(json.nodes.find((node) => node.name === 'ShifterPivot')));
      mockedFetch({ ...assetBytes, '/assets/vehicles/sedan.glb': bytes });
      await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
        .rejects.toMatchObject({ reason: 'invalid-contract', cause: { message: expect.stringContaining('ShifterPivot') } });
    }
  });

  it('rejects a mirror without UVs before rendering starts', async () => {
    const records = { ...assetBytes,
      '/assets/vehicles/sedan.glb': rewriteJson(assetBytes['/assets/vehicles/sedan.glb'], (json) => {
        const node = json.nodes.find((node) => node.name === 'MirrorSurfaceRear');
        delete json.meshes[node.mesh].primitives[0].attributes.TEXCOORD_0;
      }) };
    mockedFetch(records);
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({ cause: { message: expect.stringContaining('MirrorSurfaceRear') } });
  });

  it.each(['sedan', 'cuv'])('keeps %s forward cockpit sightlines open in the real exported shell', async (id) => {
    mockedFetch();
    const assets = await loadSceneAssets('garage', id, new AbortController().signal);
    try {
      assets.vehicle.updateMatrixWorld(true);
      const visibleMeshes = [];
      assets.vehicle.traverseVisible((node) => { if (node instanceof Mesh) visibleMeshes.push(node); });
      for (const x of [0, -0.35, 0.35]) {
        const ray = new Raycaster(new Vector3(...profiles[id].driverEyeLocalM),
          new Vector3(x, 0, -1).normalize(), 0.1, 3);
        ray.layers.enable(1);
        expect(ray.intersectObjects(visibleMeshes, false).map((hit) => hit.object.name)).toEqual([]);
      }
      expect(assets.vehicle.getObjectByName('Exterior')).toBeTruthy();
      const bounds = new Box3().setFromObject(assets.vehicle.getObjectByName('Body'));
      expect(bounds.max.y + profiles[id].centerOfMassHeightM).toBeCloseTo(profiles[id].bodySizeM[1], 4);
      const hood = new Box3().setFromObject(assets.vehicle.getObjectByName('Hood'));
      expect(hood.max.y).toBeLessThan(profiles[id].driverEyeLocalM[1]);
      const down = new Raycaster(new Vector3(...profiles[id].driverEyeLocalM),
        new Vector3(0, -0.35, -1).normalize(), 0.1, 2);
      down.layers.enable(1);
      expect(down.intersectObjects(visibleMeshes, false).map((hit) => hit.object.name)).toContain('SteeringWheel');
    } finally { assets.dispose(); }
  });

  it.each(['sedan', 'cuv'])('exports usable %s mirror UVs and outward-only window glazing', async (id) => {
    mockedFetch();
    const assets = await loadSceneAssets('garage', id, new AbortController().signal);
    try {
      for (const name of ['Rear', 'Left', 'Right']) {
        const surface = assets.vehicle.getObjectByName(`MirrorSurface${name}`);
        const uv = surface.geometry.getAttribute('uv');
        expect(uv, `${name} mirror needs texture coordinates`).toBeDefined();
        expect(uv.count).toBe(surface.geometry.getAttribute('position').count);
      }
      assets.vehicle.updateMatrixWorld(true);
      const ray = new Raycaster(new Vector3(0.3, 1.18 - profiles[id].centerOfMassHeightM, -4),
        new Vector3(0, 0, 1), 0.1, 5);
      ray.layers.enable(1);
      const meshes = [];
      assets.vehicle.traverseVisible((node) => { if (node instanceof Mesh) meshes.push(node); });
      expect(ray.intersectObjects(meshes, false)[0]?.object.name).toBe('ExteriorWindowFaces');
    } finally { assets.dispose(); }
  });

  it.each(['sedan', 'cuv'])('encloses %s cockpit controls and rearview display behind the windshield', async (id) => {
    mockedFetch();
    const assets = await loadSceneAssets('garage', id, new AbortController().signal);
    try {
      assets.vehicle.updateMatrixWorld(true);
      const meshes = [];
      assets.vehicle.traverseVisible((node) => { if (node instanceof Mesh) meshes.push(node); });
      for (const name of ['Dashboard', 'SteeringWheel', 'MirrorSurfaceRear', 'MirrorHousingRear']) {
        const bounds = new Box3().setFromObject(assets.vehicle.getObjectByName(name));
        const point = bounds.getCenter(new Vector3());
        point.y = bounds.max.y;
        const ray = new Raycaster(new Vector3(point.x, point.y, -4), new Vector3(0, 0, 1));
        ray.layers.enable(1);
        expect(ray.intersectObjects(meshes, false)[0]?.object.name, name).toBe('ExteriorWindowFaces');
      }
    } finally { assets.dispose(); }
  });

  it.each(['sedan', 'cuv'])('keeps both %s side-mirror faces visible from the fixed driver eye', async (id) => {
    mockedFetch();
    const assets = await loadSceneAssets('garage', id, new AbortController().signal);
    try {
      assets.vehicle.updateMatrixWorld(true);
      const meshes = [];
      assets.vehicle.traverseVisible((node) => { if (node instanceof Mesh) meshes.push(node); });
      const eye = new Vector3(...profiles[id].driverEyeLocalM);
      for (const side of ['Left', 'Right']) {
        const surface = assets.vehicle.getObjectByName(`MirrorSurface${side}`);
        surface.geometry.computeBoundingBox();
        const size = surface.geometry.boundingBox.getSize(new Vector3());
        for (let x = -4; x <= 4; x++) {
          for (let y = -4; y <= 4; y++) {
            const point = new Vector3(x * size.x / 10, y * size.y / 10, 0).applyMatrix4(surface.matrixWorld);
            const ray = new Raycaster(eye, point.clone().sub(eye).normalize(), 0, eye.distanceTo(point) + 0.001);
            ray.layers.enable(1);
            expect(ray.intersectObjects(meshes, false)[0]?.object.name, `${side} sample ${x},${y}`)
              .toBe(surface.name);
          }
        }
      }
    } finally { assets.dispose(); }
  });

  it.each(['sedan', 'cuv'])('authors %s mirror glass at the contract pose and size, facing the eye', async (id) => {
    mockedFetch();
    const assets = await loadSceneAssets('garage', id, new AbortController().signal);
    try {
      assets.vehicle.updateMatrixWorld(true);
      const contract = deriveVehicleAssetContract(profiles[id]);
      const eye = new Vector3(...profiles[id].driverEyeLocalM);
      for (const side of ['Left', 'Right', 'Rear']) {
        const spec = contract.mirrors[side.toLowerCase()];
        const surface = assets.vehicle.getObjectByName(`MirrorSurface${side}`);
        const pivot = assets.vehicle.getObjectByName(`Mirror${side}`);
        const expected = new Quaternion(...spec.rotation);
        for (const node of [surface, pivot]) {
          expect(node.getWorldPosition(new Vector3()).distanceTo(new Vector3(...spec.positionM)), side)
            .toBeLessThan(1e-4);
          expect(node.getWorldQuaternion(new Quaternion()).angleTo(expected), side).toBeLessThan(1e-4);
        }
        surface.geometry.computeBoundingBox();
        const extent = surface.geometry.boundingBox.getSize(new Vector3());
        expect(extent.x / 2, side).toBeCloseTo(spec.halfSizeM[0], 4);
        expect(extent.y / 2, side).toBeCloseTo(spec.halfSizeM[1], 4);
        const center = surface.getWorldPosition(new Vector3());
        const normal = new Vector3(0, 0, 1).applyQuaternion(surface.getWorldQuaternion(new Quaternion()));
        expect(eye.clone().sub(center).dot(normal), side).toBeGreaterThan(0);
        expect(assets.anchors.mirrors[side.toLowerCase()].halfSizeM).toEqual(spec.halfSizeM);
        if (side !== 'Rear') expect(center.z).toBeLessThan(eye.z - 0.4);
      }
      const rear = assets.vehicle.getObjectByName('MirrorSurfaceRear').getWorldPosition(new Vector3());
      expect(rear.y).toBeGreaterThan(eye.y + 0.1);
      expect(rear.z).toBeLessThan(eye.z - 0.15);
    } finally { assets.dispose(); }
  });

  it.each(['sedan', 'cuv'])('keeps every visible %s side-mirror part inside its collider box', async (id) => {
    mockedFetch();
    const assets = await loadSceneAssets('garage', id, new AbortController().signal);
    try {
      assets.vehicle.updateMatrixWorld(true);
      const toLocal = assets.vehicle.matrixWorld.clone().invert();
      const boxes = deriveGeometry(profiles[id]).mirrors;
      for (const [side, index] of [['Left', 0], ['Right', 1]]) {
        const box = boxes[index];
        const min = new Vector3(...box.centerLocalM).sub(new Vector3(...box.halfExtentsM));
        const max = new Vector3(...box.centerLocalM).add(new Vector3(...box.halfExtentsM));
        for (const name of [`MirrorHousing${side}`, `MirrorSurface${side}`]) {
          const mesh = assets.vehicle.getObjectByName(name);
          const position = mesh.geometry.getAttribute('position');
          const point = new Vector3();
          for (let i = 0; i < position.count; i++) {
            point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).applyMatrix4(toLocal);
            for (const axis of ['x', 'y', 'z']) {
              expect(point[axis], `${name} vertex ${i} ${axis}`).toBeGreaterThanOrEqual(min[axis] - 0.001);
              expect(point[axis], `${name} vertex ${i} ${axis}`).toBeLessThanOrEqual(max[axis] + 0.001);
            }
          }
        }
      }
    } finally { assets.dispose(); }
  });

  it.each(['sedan', 'cuv'])('fits a parked or ambient %s clone, side mirrors included, inside its 1.8 m box', async (id) => {
    // Layout clearances (two-way passing lines) are measured against these boxes, so the rendered
    // clone must not be wider than its collider.
    mockedFetch();
    const assets = await loadSceneAssets('garage', id, new AbortController().signal);
    try {
      const halfExtentsM = PROP_SPECS['parked-car'].halfExtentsM;
      const car = createParkedVehicle(assets.vehicle,
        { id: 'parked', kind: 'obstacle', centerM: [0, halfExtentsM[1], 0], halfExtentsM, yawRad: 0 });
      car.updateMatrixWorld(true);
      assets.vehicle.updateMatrixWorld(true);
      // The housings are merged into the body mesh, so look for their vertices rather than their nodes.
      const shell = car.getObjectByName('Body');
      const position = shell.geometry.getAttribute('position');
      for (const name of ['MirrorHousingLeft', 'MirrorHousingRight']) {
        const housing = assets.vehicle.getObjectByName(name);
        const where = new Box3().setFromObject(housing).applyMatrix4(car.children[0].matrixWorld).expandByScalar(1e-4);
        let found = 0;
        for (let i = 0; i < position.count; i++) {
          if (where.containsPoint(new Vector3().fromBufferAttribute(position, i).applyMatrix4(shell.matrixWorld))) found++;
        }
        expect(found, name).toBeGreaterThanOrEqual(housing.geometry.getAttribute('position').count);
      }
      const size = new Box3().setFromObject(car).getSize(new Vector3());
      expect(size.x).toBeLessThanOrEqual(halfExtentsM[0] * 2 + 1e-4);
      expect(size.z).toBeLessThanOrEqual(halfExtentsM[2] * 2 + 1e-4);
    } finally { assets.dispose(); }
  });

  it('keeps each mirror housing behind its glass so the reflection is unobstructed', async () => {
    mockedFetch();
    const assets = await loadSceneAssets('garage', 'sedan', new AbortController().signal);
    try {
      assets.vehicle.updateMatrixWorld(true);
      const eye = new Vector3(...profiles.sedan.driverEyeLocalM);
      const raycaster = new Raycaster();
      for (const side of ['Left', 'Right', 'Rear']) {
        const surface = assets.vehicle.getObjectByName(`MirrorSurface${side}`);
        const housing = assets.vehicle.getObjectByName(`MirrorHousing${side}`);
        const center = surface.getWorldPosition(new Vector3());
        raycaster.set(eye, center.clone().sub(eye).normalize());
        raycaster.far = eye.distanceTo(center) - 1e-3;
        expect(raycaster.intersectObject(housing, true), side).toHaveLength(0);
      }
    } finally { assets.dispose(); }
  });

  it.each(['garage', 'roadside'])('keeps %s details on the appropriate camera layers', async (id) => {
    mockedFetch();
    const assets = await loadSceneAssets(id, 'sedan', new AbortController().signal);
    try {
      if (id === 'garage') {
        expect(assets.environment.getObjectByName('StructureSolids')).toBeTruthy();
        expect(assets.environment.getObjectByName('CeilingSolids')).toBeTruthy();
        assets.environment.getObjectByName('Ceiling').traverse((node) => {
          expect(node.layers.isEnabled(2)).toBe(true);
          expect(node.layers.isEnabled(0)).toBe(false);
        });
      } else {
        expect(assets.environment.getObjectByName('StreetSurface')).toBeTruthy();
        expect(assets.environment.getObjectByName('RoadMarkings')).toBeTruthy();
      }
      for (const name of ['Ground', 'WallsAndCurbs']) {
        assets.environment.getObjectByName(name).traverse((node) =>
          expect(node.layers.isEnabled(0)).toBe(true));
      }
    } finally { assets.dispose(); }
  });

  it('loads only the selected vehicle/environment pair and disposes resources once', async () => {
    const calls = mockedFetch();
    const progress = [];
    const assets = await loadSceneAssets('garage', 'sedan', new AbortController().signal,
      (value) => progress.push(value));

    // No NPC car model asked for: the other car's GLB is never fetched.
    expect(new Set(calls.map((call) => call.path))).toEqual(new Set([
      '/assets/vehicles/sedan.glb', '/assets/environments/garage.glb',
    ]));
    expect(assets.npcVehicles.sedan).toBe(assets.vehicle);
    expect(assets.npcVehicles.cuv).toBe(assets.vehicle);
    expect(assets.vehicle.getObjectByName('Body')).toBeTruthy();
    expect(assets.environment.getObjectByName('Ground')).toBeTruthy();
    expect(assets.vehicle.isGroup).toBe(true);
    expect(assets.environment.isGroup).toBe(true);
    expect(assets.wheelNodes.map((node) => node.name)).toEqual([
      'WheelFL', 'WheelFR', 'WheelRL', 'WheelRR',
    ]);
    expect(assets.anchors.driverEyeLocalM[0]).toBeCloseTo(-0.36, 4);
    expect(assets.anchors.mirrors.left.rotation)
      .toEqual(deriveVehicleAssetContract(profiles.sedan).mirrors.left.rotation.map((v) => expect.closeTo(v, 5)));
    expect(assets.environment.getObjectByName('Ceiling').layers.isEnabled(2)).toBe(true);
    expect(assets.vehicle.getObjectByName('MirrorSurfaceRear').layers.isEnabled(1)).toBe(true);
    expect(progress).toHaveLength(2);
    expect(progress.every((item) => item.totalBytes === item.loadedBytes)).toBe(true);

    const tracked = disposalEvents(assets);
    assets.dispose();
    assets.dispose();
    expect(tracked.disposed).toHaveLength(tracked.expected);
  });

  it('loadSceneAssets loads the other vehicle as an NPC template, reports it, and disposes it', async () => {
    const calls = mockedFetch();
    const progress = [];
    const assets = await loadSceneAssets('garage', 'sedan', new AbortController().signal,
      (value) => progress.push(value), { npcModels: ['sedan', 'cuv'] });
    expect(calls.map((call) => call.path)).toEqual([
      '/assets/vehicles/sedan.glb', '/assets/environments/garage.glb', '/assets/vehicles/cuv.glb',
    ]);
    expect(progress.map((item) => item.resource)).toEqual(['vehicle', 'environment', 'npc-vehicle']);
    expect(progress[2]).toEqual({
      resource: 'npc-vehicle',
      loadedBytes: assetBytes['/assets/vehicles/cuv.glb'].byteLength,
      totalBytes: assetBytes['/assets/vehicles/cuv.glb'].byteLength,
    });
    expect(assets.npcVehicles.sedan).toBe(assets.vehicle);
    expect(assets.npcVehicles.cuv).not.toBe(assets.vehicle);
    expect(assets.npcVehicles.cuv.getObjectByName('Body')).toBeTruthy();
    const geometries = [];
    assets.npcVehicles.cuv.traverse((object) => {
      if (object instanceof Mesh) {
        object.geometry.addEventListener('dispose', () => geometries.push(object.geometry));
      }
    });
    expect(geometries).toHaveLength(0);
    assets.dispose();
    expect(geometries.length).toBeGreaterThan(0);
    mockedFetch();
    const cuv = await loadSceneAssets('garage', 'cuv', new AbortController().signal, undefined,
      { npcModels: ['sedan'] });
    expect(cuv.npcVehicles.cuv).toBe(cuv.vehicle);
    expect(cuv.npcVehicles.sedan).not.toBe(cuv.vehicle);
    cuv.dispose();
  });

  it.each(['sedan', 'cuv'])('an NPC %s built from the generated GLB fits its actor box, mirrors included', async (id) => {
    mockedFetch();
    const assets = await loadSceneAssets('garage', id, new AbortController().signal);
    try {
      const car = createNpcCar(assets.vehicle, id);
      car.root.updateMatrixWorld(true);
      const bounds = new Box3().setFromObject(car.root);
      const [halfWidthM, halfHeightM] = NPC_CAR_HALF_EXTENTS_M[id];
      // Centred across, base at y = 0: every part, mirror housings included, inside the box.
      expect(Math.max(-bounds.min.x, bounds.max.x)).toBeLessThanOrEqual(halfWidthM);
      expect(bounds.max.y).toBeLessThanOrEqual(2 * halfHeightM);
      // ...and not padded by more than a few centimetres.
      expect(halfWidthM - Math.max(-bounds.min.x, bounds.max.x)).toBeLessThan(0.05);
    } finally { assets.dispose(); }
  });

  it('skips the other vehicle when the NPC cars only use the learner\'s model', async () => {
    const calls = mockedFetch();
    const progress = [];
    const assets = await loadSceneAssets('roadside', 'cuv', new AbortController().signal,
      (value) => progress.push(value), { npcModels: ['cuv'] });
    expect(calls.map((call) => call.path)).not.toContain('/assets/vehicles/sedan.glb');
    expect(progress).toHaveLength(2);
    expect(assets.npcVehicles.sedan).toBe(assets.vehicle);
    expect(assets.npcVehicles.cuv).toBe(assets.vehicle);
    assets.dispose();
  });

  it('fails an NPC car model as its own resource, never as the learner\'s car', async () => {
    const records = { ...assetBytes };
    delete records['/assets/vehicles/cuv.glb'];
    mockedFetch(records);
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal, undefined,
      { npcModels: ['cuv'] })).rejects.toMatchObject({
      name: AssetLoadError.name, resource: 'npc-vehicle', reason: 'network',
    });
    mockedFetch({ ...assetBytes, '/assets/vehicles/cuv.glb': rewriteJson(
      assetBytes['/assets/vehicles/cuv.glb'],
      (json) => { json.nodes = json.nodes.filter((node) => node.name !== 'WheelFL'); },
    ) });
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal, undefined,
      { npcModels: ['cuv'] })).rejects.toMatchObject({ resource: 'npc-vehicle' });
  });

  it('loads the garage wheel-stop template hidden under WallsAndCurbs, 1.8 x 0.11 x 0.15 m', async () => {
    mockedFetch();
    const garage = await loadSceneAssets('garage', 'sedan', new AbortController().signal);
    const template = garage.environment.getObjectByName('WheelStopTemplate');
    expect(template).toBeTruthy();
    expect(template.visible).toBe(false);
    expect(template.parent.name).toBe('WallsAndCurbs');
    const meshes = [];
    template.traverse((node) => { if (node instanceof Mesh) meshes.push(node); });
    expect(meshes).toHaveLength(1);
    template.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(template);
    const size = bounds.getSize(new Vector3());
    expect(size.x).toBeCloseTo(1.8, 4);
    expect(size.y).toBeCloseTo(0.11, 4);
    expect(size.z).toBeCloseTo(0.15, 4);
    expect(bounds.getCenter(new Vector3()).length()).toBeLessThan(1e-4);
    garage.dispose();
    const roadside = await loadSceneAssets('roadside', 'sedan', new AbortController().signal);
    expect(roadside.environment.getObjectByName('WheelStopTemplate')).toBeUndefined();
    roadside.dispose();
  });

  it.each(['garage', 'roadside'])('hides the optional PedestrianTemplate in %s and loads without it', async (id) => {
    mockedFetch({ ...assetBytes, [`/assets/environments/${id}.glb`]: buildGlb(id, { pedestrians: false }) });
    const plain = await loadSceneAssets(id, 'sedan', new AbortController().signal);
    expect(plain.environment.getObjectByName('PedestrianTemplate')).toBeUndefined();
    plain.dispose();
    mockedFetch();
    const candidate = await loadSceneAssets(id, 'sedan', new AbortController().signal);
    const template = candidate.environment.getObjectByName('PedestrianTemplate');
    expect(template).toBeTruthy();
    expect(template.visible).toBe(false);
    candidate.dispose();
  });

  it('hides a PropTemplates group and its templates', async () => {
    testLayouts.garage = { ...basementLayout, props: [] };
    mockedFetch({ ...assetBytes, '/assets/environments/garage.glb': garageWithTemplates(['RockTemplate']) });
    const garage = await loadSceneAssets('garage', 'sedan', new AbortController().signal);
    expect(garage.environment.getObjectByName('PropTemplates').visible).toBe(false);
    expect(garage.environment.getObjectByName('RockTemplate').visible).toBe(false);
    garage.dispose();
  });

  it('requires every prop template the map layout places, as a single mesh', async () => {
    testLayouts.garage = { id: 'garage', solids: [], spawn: { x: 0, z: 4, yawRad: 0 }, route: [], parkingSpots: [],
      props: [{ id: 'garage-prop-m1', kind: 'motorbike', x: 0, z: 0, yawRad: 0 },
        { id: 'garage-prop-c1', kind: 'parked-car', x: 5, z: 0, yawRad: 0 }] };
    mockedFetch({ ...assetBytes, '/assets/environments/garage.glb': garageWithTemplates([]) });
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({ resource: 'environment', reason: 'invalid-contract' });
    mockedFetch({ ...assetBytes,
      '/assets/environments/garage.glb': garageWithTemplates(['MotorbikeTemplate'], { mesh: false }) });
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({ resource: 'environment', reason: 'invalid-contract' });
    mockedFetch({ ...assetBytes, '/assets/environments/garage.glb': garageWithTemplates(['MotorbikeTemplate']) });
    const garage = await loadSceneAssets('garage', 'sedan', new AbortController().signal);
    expect(garage.environment.getObjectByName('MotorbikeTemplate')).toBeInstanceOf(Mesh);
    expect(garage.environment.getObjectByName('PropTemplates').visible).toBe(false);
    garage.dispose();
  });

  it.each(Object.keys(mapLayouts))('loads the candidate %s with its prop templates hidden', async (id) => {
    mockedFetch({ ...assetBytes, [`/assets/environments/${id}.glb`]: buildGlb(id) });
    const scene = await loadSceneAssets(id, 'sedan', new AbortController().signal);
    expect(scene.environment.getObjectByName('PropTemplates').visible).toBe(false);
    const templates = templatesFor(mapLayouts[id].props);
    expect(templates.length).toBeGreaterThan(0);
    for (const name of templates) {
      expect(scene.environment.getObjectByName(name), name).toBeInstanceOf(Mesh);
      expect(scene.environment.getObjectByName(name).visible, name).toBe(false);
    }
    expect(scene.environment.getObjectByName('PedestrianTemplate').visible).toBe(false);
    scene.dispose();
  });

  it.each(Object.keys(mapLayouts).flatMap((id) => templatesFor(mapLayouts[id].props)
    .map((name) => [id, name])))('rejects a %s GLB lacking its %s', async (id, name) => {
    const bytes = rewriteJson(buildGlb(id), (json) => {
      json.nodes.find((node) => node.name === name).name = 'Unused';
    });
    mockedFetch({ ...assetBytes, [`/assets/environments/${id}.glb`]: bytes });
    await expect(loadSceneAssets(id, 'sedan', new AbortController().signal))
      .rejects.toMatchObject({ resource: 'environment', reason: 'invalid-contract' });
  });

  it('shows a map as for free drive when it loads, and refuses two nodes for one mode', async () => {
    const path = '/assets/environments/carpark.glb';
    const carpark = buildGlb('carpark');
    const load = (bytes) => {
      mockedFetch({ ...assetBytes, [path]: bytes });
      return loadSceneAssets('carpark', 'sedan', new AbortController().signal);
    };
    const shown = ({ environment }) => ['LessonOnly', 'FreeDriveOnly']
      .map((name) => environment.getObjectByName(name)?.visible);
    const assets = await load(carpark);
    expect(shown(assets)).toEqual([false, true]);
    showDriveNodes(assets.environment, 'lesson');
    expect(shown(assets)).toEqual([true, false]);
    assets.dispose();
    // A map drawn before there were such nodes loads and switches without them.
    const without = await load(rewriteJson(carpark, (json) => {
      for (const node of json.nodes) if (/^(LessonOnly|FreeDriveOnly)$/.test(node.name)) node.name = 'Unused';
    }));
    expect(() => showDriveNodes(without.environment, 'lesson')).not.toThrow();
    without.dispose();
    await expect(load(rewriteJson(carpark, (json) => {
      json.nodes.find((node) => node.name === 'FreeDriveOnly').name = 'LessonOnly';
    }))).rejects.toMatchObject({ resource: 'environment', reason: 'invalid-contract' });
  });

  it('reports an indeterminate transfer when content length is unavailable', async () => {
    const progress = [];
    mockedFetch(assetBytes, false);
    const assets = await loadSceneAssets('roadside', 'cuv', new AbortController().signal,
      (value) => progress.push(value));
    expect(progress).toHaveLength(2);
    expect(progress.every((item) => item.totalBytes === null)).toBe(true);
    assets.dispose();
  });

  it.each([
    ['rotated 5° from its pivot', (node) => {
      const angle = 5 * Math.PI / 180;
      const turn = new Quaternion(0, Math.sin(angle / 2), 0, Math.cos(angle / 2));
      node.rotation = new Quaternion(...node.rotation).multiply(turn).toArray();
    }],
    ['moved 5 mm from its pivot', (node) => { node.translation[1] += 0.005; }],
  ])('rejects a vehicle whose MirrorSurfaceLeft is %s', async (_name, mutate) => {
    const records = {
      ...assetBytes,
      '/assets/vehicles/sedan.glb': rewriteJson(assetBytes['/assets/vehicles/sedan.glb'], (json) => {
        mutate(json.nodes.find((node) => node.name === 'MirrorSurfaceLeft'));
      }),
    };
    mockedFetch(records);
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({
        name: AssetLoadError.name, resource: 'vehicle', reason: 'invalid-contract',
      });
  });

  it('rejects a vehicle whose MirrorSurfaceLeft glass differs from the contract size', async () => {
    const records = {
      ...assetBytes,
      '/assets/vehicles/sedan.glb': rewriteJson(assetBytes['/assets/vehicles/sedan.glb'], (json) => {
        json.nodes.find((node) => node.name === 'MirrorSurfaceLeft').scale = [1.1, 1, 1];
      }),
    };
    mockedFetch(records);
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({
        name: AssetLoadError.name, resource: 'vehicle', reason: 'invalid-contract',
      });
  });

  it.each([
    ['missing', (json, node) => { node.name = 'SomethingElse'; }],
    ['moved 5 mm', (json, node) => { node.translation[1] += 0.005; }],
    ['of another size', (json, node) => { node.scale = [1.1, 1, 1]; }],
    ['without UVs', (json, node) => { delete json.meshes[node.mesh].primitives[0].attributes.TEXCOORD_0; }],
  ])('rejects a vehicle whose CameraScreen is %s (#201)', async (_name, mutate) => {
    mockedFetch({
      ...assetBytes,
      '/assets/vehicles/sedan.glb': rewriteJson(assetBytes['/assets/vehicles/sedan.glb'], (json) => {
        mutate(json, json.nodes.find((node) => node.name === 'CameraScreen'));
      }),
    });
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({ reason: 'invalid-contract', cause: { message: expect.stringContaining('CameraScreen') } });
  });

  it('rejects a vehicle with a missing required wheel node as a vehicle failure', async () => {
    const records = {
      ...assetBytes,
      '/assets/vehicles/sedan.glb': rewriteJson(assetBytes['/assets/vehicles/sedan.glb'], (json) => {
        json.nodes.find((node) => node.name === 'WheelRR').name = 'WheelMissing';
      }),
    };
    mockedFetch(records);
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({
        name: AssetLoadError.name, resource: 'vehicle', reason: 'invalid-contract',
      });
  });

  it('rejects a vehicle whose declared dimensions exceed the metadata tolerance', async () => {
    const records = {
      ...assetBytes,
      '/assets/vehicles/sedan.glb': rewriteJson(assetBytes['/assets/vehicles/sedan.glb'], (json) => {
        json.nodes[0].extras.dimensionsM[0] += 0.021;
      }),
    };
    mockedFetch(records);
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({ resource: 'vehicle', reason: 'invalid-contract' });
  });

  it('rejects a translated vehicle body that would disagree with its collider profile', async () => {
    const records = {
      ...assetBytes,
      '/assets/vehicles/sedan.glb': rewriteJson(assetBytes['/assets/vehicles/sedan.glb'], (json) => {
        json.nodes.find((node) => node.name === 'Body').translation[2] += 0.03;
      }),
    };
    mockedFetch(records);
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({ resource: 'vehicle', reason: 'invalid-contract' });
  });

  it('rejects cabin geometry extending beyond the vehicle body bounds', async () => {
    const records = {
      ...assetBytes,
      '/assets/vehicles/sedan.glb': rewriteJson(assetBytes['/assets/vehicles/sedan.glb'], (json) => {
        json.nodes.find((node) => node.name === 'Cabin').translation[1] += 0.2;
      }),
    };
    mockedFetch(records);
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({ resource: 'vehicle', reason: 'invalid-contract' });
  });

  it('rejects a scaled asset root despite matching declared dimensions', async () => {
    const records = {
      ...assetBytes,
      '/assets/vehicles/sedan.glb': rewriteJson(assetBytes['/assets/vehicles/sedan.glb'], (json) => {
        json.nodes[0].scale = [1.1, 1, 1];
      }),
    };
    mockedFetch(records);
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({ resource: 'vehicle', reason: 'invalid-contract' });
  });

  it('rejects a scaled driver-eye anchor despite matching local position', async () => {
    const records = {
      ...assetBytes,
      '/assets/vehicles/sedan.glb': rewriteJson(assetBytes['/assets/vehicles/sedan.glb'], (json) => {
        json.nodes.find((node) => node.name === 'DriverEye').scale = [1.1, 1, 1];
      }),
    };
    mockedFetch(records);
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({ resource: 'vehicle', reason: 'invalid-contract' });
  });

  it('rejects a mismatched driver-eye anchor transform', async () => {
    const records = {
      ...assetBytes,
      '/assets/vehicles/sedan.glb': rewriteJson(assetBytes['/assets/vehicles/sedan.glb'], (json) => {
        json.nodes.find((node) => node.name === 'DriverEye').translation[0] += 0.03;
      }),
    };
    mockedFetch(records);
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({ resource: 'vehicle', reason: 'invalid-contract' });
  });

  it('returns driver-eye coordinates relative to the vehicle root', async () => {
    const records = {
      ...assetBytes,
      '/assets/vehicles/sedan.glb': rewriteJson(assetBytes['/assets/vehicles/sedan.glb'], (json) => {
        const eyeIndex = json.nodes.findIndex((node) => node.name === 'DriverEye');
        const eye = json.nodes[eyeIndex];
        eye.translation[0] -= 0.03;
        json.nodes[0].children = json.nodes[0].children.filter((index) => index !== eyeIndex);
        json.nodes.push({ name: 'TranslatedAnchorParent', translation: [0.03, 0, 0], children: [eyeIndex] });
        json.nodes[0].children.push(json.nodes.length - 1);
      }),
    };
    mockedFetch(records);
    const assets = await loadSceneAssets('garage', 'sedan', new AbortController().signal);
    assets.anchors.driverEyeLocalM.forEach((value, index) =>
      expect(value).toBeCloseTo([-0.36, 0.6, -0.665][index], 6));
    assets.dispose();
  });

  it('rejects a translated environment floor that would disagree with its collider', async () => {
    const records = {
      ...assetBytes,
      '/assets/environments/garage.glb': rewriteJson(assetBytes['/assets/environments/garage.glb'], (json) => {
        json.nodes.find((node) => node.name === 'Ground').translation[0] += 0.03;
      }),
    };
    mockedFetch(records);
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({ resource: 'environment', reason: 'invalid-contract' });
  });

  it('disposes the loaded vehicle when the selected environment is malformed', async () => {
    const dispose = vi.spyOn(BufferGeometry.prototype, 'dispose');
    const records = { ...assetBytes, '/assets/environments/garage.glb': new Uint8Array([0, 1, 2]) };
    mockedFetch(records);
    await expect(loadSceneAssets('garage', 'sedan', new AbortController().signal))
      .rejects.toMatchObject({ resource: 'environment', reason: 'invalid-glb' });
    expect(dispose).toHaveBeenCalled();
  });

  it('honors abort before starting network work', async () => {
    const controller = new AbortController();
    const calls = mockedFetch();
    controller.abort();
    await expect(loadSceneAssets('garage', 'sedan', controller.signal))
      .rejects.toMatchObject({ name: 'AssetLoadError', reason: 'aborted' });
    expect(calls).toHaveLength(0);
  });

  it('keeps physics colliders explicit and environment-specific', () => {
    const garage = collidersForEnvironment('garage');
    const roadside = collidersForEnvironment('roadside');
    expect(garage.find((box) => box.id === 'garage-ground')).toMatchObject({
      kind: 'ground', centerM: [0, -0.12, 0], halfExtentsM: [26, 0.12, 42],
    });
    expect(garage.some((box) => box.id.startsWith('garage-pillar'))).toBe(true);
    expect(roadside.some((box) => box.kind === 'curb')).toBe(true);
    expect(garage).not.toBe(prototypeYard);
    expect(roadside).not.toBe(prototypeYard);
  });
});
