import { boxGeometry } from './asset-geometry.mjs';
import { authorVehicle } from './asset-designs/vehicles.mjs';
import { authorBasement } from './asset-designs/basement.mjs';
import { authorOneWay } from './asset-designs/oneWay.mjs';
import { authorAlley } from './asset-designs/alley.mjs';
import { authorTwoWay } from './asset-designs/twoWay.mjs';
import { authorPark } from './asset-designs/park.mjs';
import { authorCarpark } from './asset-designs/carpark.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { environmentDimensions, PROMOTED_ENVIRONMENT_IDS } from '../src/world/environments.ts';
import { profiles } from '../src/vehicle/profiles.ts';
import { deriveVehicleAssetContract, MIRROR_HOUSING } from '../src/vehicle/asset-contract.ts';
import { oneWayLayout } from '../src/world/maps/oneWay.ts';
import { alleyLayout } from '../src/world/maps/alley.ts';
import { basementLayout } from '../src/world/maps/basement.ts';
import { twoWayLayout } from '../src/world/maps/twoWay.ts';
import { parkLayout } from '../src/world/maps/park.ts';
import { carparkLayout } from '../src/world/maps/carpark.ts';

/**
 * Exterior lit-lamp nodes (issue #11) were approved by the developer (delegated approval,
 * 2026-11-27, PR #22) and are authored by default, so default generation reproduces the promoted
 * public vehicle GLBs. `buildGlb(id, { lamps: false })` remains as a programmatic opt-out.
 */
export const EXTERIOR_LAMPS_DEFAULT = true;

/**
 * The movable `DriverSeat` node (issue #23) was approved by the developer (2026-11-28, PR #28) and
 * is authored by default, so default generation reproduces the promoted public vehicle GLBs.
 * `buildGlb(id, { driverSeat: false })` remains as a programmatic opt-out.
 */
export const DRIVER_SEAT_DEFAULT = true;

/**
 * The hidden `PedestrianTemplate` (issue #25) was approved by the developer (2026-11-28, PR #29)
 * and is authored into both environment GLBs by default; the former opt-in `--pedestrians` flag is
 * retired. `buildGlb(id, { pedestrians: false })` remains as a programmatic opt-out.
 */
export const PEDESTRIAN_TEMPLATE_DEFAULT = true;

/**
 * The gated-shifter cockpit (issue #32: console gate plate with a movable `ShifterPivot`,
 * `GearLampP/R/N/D` cluster glyphs, the circled (P) `ParkingBrakeLamp` and a shortened console
 * `ParkingBrakeLever` on both vehicles) was approved by the developer (2026-11-30, PR #33) and is
 * authored by default, so default generation reproduces the promoted public vehicle GLBs; the
 * former opt-in `--shifter` flag is retired. `buildGlb(id, { shifter: false })` remains as a
 * programmatic opt-out.
 */
export const SHIFTER_DEFAULT = true;

/**
 * Headlight and wiper cluster telltales (issue #64: `HeadlightLamp` and `WiperLamp` on the cluster
 * face, with dim prints in `Dashboard`, on both vehicles) were approved by the developer
 * (2026-12-13) and are authored by default, so default generation reproduces the promoted public
 * vehicle GLBs; the former opt-in `--telltales` flag is retired. `buildGlb(id, { telltales: false })`
 * remains as a programmatic opt-out.
 */
export const TELLTALES_DEFAULT = true;

/**
 * Seatbelt and hazard cluster lamps (issue #96: `SeatbeltLamp` and `HazardLamp` on the cluster face,
 * with dim prints in `Dashboard`, on both vehicles) were approved by the developer (2026-12-17) and
 * are authored by default, so default generation reproduces the promoted public vehicle GLBs; the
 * former opt-in `--secondary` flag is retired. `buildGlb(id, { secondary: false })` remains as a
 * programmatic opt-out.
 */
export const SECONDARY_DEFAULT = true;

/**
 * Physical wiper arms (issue #118: `WiperArmLeft` and `WiperArmRight` on the windshield of both
 * vehicles) are approved by the developer (2026-12-22) and promoted, so the former opt-in
 * `--wiper-arms` flag is retired. `buildGlb(id, { wiperArms: false })` remains as a programmatic
 * opt-out.
 */
export const WIPER_ARMS_DEFAULT = true;

/**
 * Lamps that go on and off (issue #200: the node `Lamps`, and the faces of the shining meshes in its order) wait
 * for the developer's approval: opt in with `--map-lamps` or `buildGlb(id, { mapLamps: true })`.
 */
export const MAP_LAMPS_DEFAULT = false;

function authoringProfile(id, { lamps, driverSeat, shifter, telltales, secondary, wiperArms }) {
  const profile = profiles[id];
  return { ...profile, clearanceM: profile.groundClearanceM,
    comHeightM: profile.centerOfMassHeightM,
    contract: deriveVehicleAssetContract(profile), mirrorHousing: MIRROR_HOUSING, lamps, driverSeat,
    shifter, telltales, secondary, wiperArms };
}

/**
 * Environments awaiting developer approval. `buildGlb` builds them and `--environment <id> --out <root>`
 * writes one under `<root>/public/assets/environments`, but the default generation and `assets:check`
 * cover promoted ids only, and no candidate is ever written into this repository. The multi-storey
 * car park (issue #53) stays here until the developer approves it.
 */
export const CANDIDATE_ENVIRONMENT_IDS = /** @type {string[]} */ ([]);

/** Layout maps' art: each author draws its map from the same layout the runtime collides. */
export const layoutAuthors = {
  roadside: (writer, options) => authorOneWay(writer, oneWayLayout, options),
  garage: (writer, options) => authorBasement(writer, basementLayout, options),
  alley: (writer, options) => authorAlley(writer, alleyLayout, options),
  'two-way': (writer, options) => authorTwoWay(writer, twoWayLayout, options),
  park: (writer, options) => authorPark(writer, parkLayout, options),
  carpark: (writer, options) => authorCarpark(writer, carparkLayout, options),
};

const vehicleNames = new Set(['sedan', 'cuv']);
const allAssetIds = ['sedan', 'cuv', ...PROMOTED_ENVIRONMENT_IDS];
const buildableIds = [...allAssetIds, ...CANDIDATE_ENVIRONMENT_IDS];
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function createGltf(assetId, dimensionsM, origin, options) {
  const binaryParts = [];
  const nodes = [];
  const meshes = [];
  const materials = [];
  const accessors = [];
  const bufferViews = [];
  let binaryLength = 0;

  function pushBinary(buffer, target) {
    while (binaryLength % 4 !== 0) {
      binaryParts.push(Buffer.alloc(1));
      binaryLength++;
    }
    const byteOffset = binaryLength;
    binaryParts.push(buffer);
    binaryLength += buffer.byteLength;
    const index = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: buffer.byteLength, target });
    return index;
  }

  function floatBuffer(values) {
    const buffer = Buffer.alloc(values.length * 4);
    values.forEach((value, index) => buffer.writeFloatLE(value, index * 4));
    return buffer;
  }

  function addFloatAccessor(values, type, target, withBounds = false) {
    const view = pushBinary(floatBuffer(values), target);
    const count = values.length / ({ VEC4: 4, VEC3: 3, VEC2: 2 }[type] ?? 1);
    const accessor = { bufferView: view, componentType: 5126, count, type };
    if (withBounds) {
      const triples = Array.from({ length: count }, (_, index) =>
        values.slice(index * 3, index * 3 + 3));
      accessor.min = [0, 1, 2].map((axis) => Math.min(...triples.map((point) => point[axis])));
      accessor.max = [0, 1, 2].map((axis) => Math.max(...triples.map((point) => point[axis])));
    }
    accessors.push(accessor);
    return accessors.length - 1;
  }

  function addIndexAccessor(values) {
    while (binaryLength % 4 !== 0) {
      binaryParts.push(Buffer.alloc(1));
      binaryLength++;
    }
    const buffer = Buffer.alloc(values.length * 2);
    values.forEach((value, index) => buffer.writeUInt16LE(value, index * 2));
    const view = pushBinary(buffer, 34963);
    accessors.push({
      bufferView: view, componentType: 5123, count: values.length,
      type: 'SCALAR', min: [Math.min(...values)], max: [Math.max(...values)],
    });
    return accessors.length - 1;
  }

  function addNode(name, parent, fields = {}) {
    const nodeIndex = nodes.length;
    nodes.push({ name, ...fields });
    if (parent !== null) (nodes[parent].children ??= []).push(nodeIndex);
    return nodeIndex;
  }

  function addMesh(name, parent, geometry, materialColor, translation = [0, 0, 0], rotation) {
    const positionAccessor = addFloatAccessor(geometry.positions, 'VEC3', 34962, true);
    const normalAccessor = addFloatAccessor(geometry.normals, 'VEC3', 34962);
    const colorAccessor = addFloatAccessor(geometry.colors, geometry.rgba ? 'VEC4' : 'VEC3', 34962);
    const indexAccessor = addIndexAccessor(geometry.indices);
    const materialIndex = materials.length;
    materials.push({
      name: `${name} vertex-color`,
      pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1 },
      doubleSided: !geometry.singleSided,
      ...(geometry.rgba ? { alphaMode: 'BLEND' } : {}),
      extensions: { KHR_materials_unlit: {} },
    });
    const meshIndex = meshes.length;
    const attributes = { POSITION: positionAccessor, NORMAL: normalAccessor, COLOR_0: colorAccessor };
    if (geometry.uvs) attributes.TEXCOORD_0 = addFloatAccessor(geometry.uvs, 'VEC2', 34962);
    meshes.push({ name, primitives: [{
      attributes,
      indices: indexAccessor, material: materialIndex, mode: 4,
    }] });
    return addNode(name, parent, rotation
      ? { mesh: meshIndex, translation, rotation } : { mesh: meshIndex, translation });
  }

  function box(name, parent, center, size, color) {
    return addMesh(name, parent, boxGeometry(size, color), color, center);
  }

  const root = addNode(`${assetId} asset`, null, { extras: { dimensionsM, origin } });
  const writer = { root, addNode, addMesh, box };
  if (vehicleNames.has(assetId)) authorVehicle(writer, assetId, authoringProfile(assetId, options));
  else layoutAuthors[assetId](writer, { pedestrians: options.pedestrians, mapLamps: options.mapLamps });

  const binary = Buffer.concat(binaryParts);
  const json = {
    asset: { version: '2.0', generator: 'Park-Core deterministic original asset generator',
      extras: { license: 'CC-BY-NC-4.0', copyright: '2026 Park-Core contributors',
        licenseUrl: 'https://creativecommons.org/licenses/by-nc/4.0/' } },
    extensionsUsed: ['KHR_materials_unlit'],
    extensionsRequired: ['KHR_materials_unlit'],
    scene: 0,
    scenes: [{ nodes: [root] }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binaryLength }],
  };
  const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPadding = (4 - jsonBuffer.length % 4) % 4;
  const jsonChunk = Buffer.concat([jsonBuffer, Buffer.alloc(jsonPadding, 0x20)]);
  const binaryPadding = (4 - binary.length % 4) % 4;
  const binaryChunk = Buffer.concat([binary, Buffer.alloc(binaryPadding)]);
  const totalLength = 12 + 8 + jsonChunk.length + 8 + binaryChunk.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonChunk.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  const binaryHeader = Buffer.alloc(8);
  binaryHeader.writeUInt32LE(binaryChunk.length, 0);
  binaryHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jsonHeader, jsonChunk, binaryHeader, binaryChunk]);
}

/**
 * @param {'sedan' | 'cuv' | 'roadside' | 'garage' | 'alley' | 'two-way' | 'park' | 'carpark'} assetId
 * @param {{ lamps?: boolean, driverSeat?: boolean, pedestrians?: boolean, shifter?: boolean,
 *   telltales?: boolean, secondary?: boolean, wiperArms?: boolean }} [options]
 *   lamps: author the exterior lit-lamp nodes; driverSeat: author the movable DriverSeat node;
 *   shifter: author the gated-shifter cockpit parts (vehicles only); telltales: author the
 *   `HeadlightLamp`/`WiperLamp` cluster telltales (vehicles only); secondary: author the
 *   `SeatbeltLamp`/`HazardLamp` cluster lamps (vehicles only); wiperArms: author the
 *   `WiperArmLeft`/`WiperArmRight` nodes (vehicles only); pedestrians: add the hidden
 *   `PedestrianTemplate` (environments only)
 * @returns {Uint8Array}
 */
export function buildGlb(assetId, { lamps = EXTERIOR_LAMPS_DEFAULT, driverSeat = DRIVER_SEAT_DEFAULT,
  pedestrians = PEDESTRIAN_TEMPLATE_DEFAULT, shifter = SHIFTER_DEFAULT, telltales = TELLTALES_DEFAULT,
  secondary = SECONDARY_DEFAULT, wiperArms = WIPER_ARMS_DEFAULT, mapLamps = MAP_LAMPS_DEFAULT } = {}) {
  if (!buildableIds.includes(assetId)) throw new RangeError(`Unknown asset: ${assetId}`);
  const dimensionsM = vehicleNames.has(assetId)
    ? profiles[assetId].bodySizeM
    : environmentDimensions[assetId];
  return createGltf(assetId, dimensionsM,
    vehicleNames.has(assetId) ? 'center-of-mass' : 'world-ground',
    { lamps, driverSeat, pedestrians, shifter, telltales, secondary, wiperArms, mapLamps });
}

/** @param {string} outputRoot
 * @param {readonly string[]} assetIds
 * @param {{ lamps?: boolean, driverSeat?: boolean, pedestrians?: boolean, shifter?: boolean,
 *   telltales?: boolean, secondary?: boolean, wiperArms?: boolean }} [options] */
export function writeAssets(outputRoot, assetIds = allAssetIds, options = {}) {
  for (const assetId of assetIds) {
    if (!buildableIds.includes(assetId)) throw new RangeError(`Unknown asset: ${assetId}`);
    if (CANDIDATE_ENVIRONMENT_IDS.includes(assetId) && resolve(outputRoot) === projectRoot) {
      throw new Error(`${assetId} is a candidate: write it with --out <directory> outside the repository`);
    }
  }
  for (const assetId of assetIds) {
    const folder = vehicleNames.has(assetId) ? 'vehicles' : 'environments';
    const path = join(outputRoot, 'public', 'assets', folder, `${assetId}.glb`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, buildGlb(assetId, options));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { vehicle: { type: 'string' }, environment: { type: 'string' }, out: { type: 'string' },
      'map-lamps': { type: 'boolean' } },
  });
  if (positionals.length > 1 || (positionals.length && values.out)) {
    throw new Error('Use one output root: --out <directory> or the legacy positional directory');
  }
  if (values.vehicle && !vehicleNames.has(values.vehicle)) {
    throw new RangeError('--vehicle must be sedan or cuv');
  }
  const environments = [...PROMOTED_ENVIRONMENT_IDS, ...CANDIDATE_ENVIRONMENT_IDS];
  if (values.environment && !environments.includes(values.environment)) {
    throw new RangeError(`--environment must be one of ${environments.join(', ')}`);
  }
  if (values.vehicle && values.environment) throw new Error('Use --vehicle or --environment, not both');
  const outputRoot = resolve(values.out ?? positionals[0] ?? projectRoot);
  const selected = values.vehicle ?? values.environment;
  writeAssets(outputRoot, selected ? [selected] : allAssetIds, { mapLamps: values['map-lamps'] });
}
