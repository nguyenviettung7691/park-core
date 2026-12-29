import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { buildGlb, CANDIDATE_ENVIRONMENT_IDS } from './generate-assets.mjs';
import { PROMOTED_ENVIRONMENT_IDS } from '../src/world/environments.ts';
import { profiles } from '../src/vehicle/profiles.ts';
import { deriveVehicleAssetContract } from '../src/vehicle/asset-contract.ts';

export const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ids = ['sedan', 'cuv', ...PROMOTED_ENVIRONMENT_IDS];
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const assetPath = (root, id) => join(root, 'public', 'assets',
  id === 'sedan' || id === 'cuv' ? 'vehicles' : 'environments', `${id}.glb`);

export function inspectAsset(id, bytes) {
  if (bytes.length < 28 || bytes.toString('ascii', 0, 4) !== 'glTF' ||
      bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length) {
    throw new Error(`${id}: invalid GLB header`);
  }
  const jsonLength = bytes.readUInt32LE(12);
  if (bytes.readUInt32LE(16) !== 0x4e4f534a || 20 + jsonLength + 8 > bytes.length) {
    throw new Error(`${id}: invalid GLB JSON chunk`);
  }
  const document = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength));
  const triangles = document.meshes.reduce((sum, mesh) => sum + mesh.primitives.reduce(
    (part, primitive) => part + document.accessors[primitive.indices].count / 3, 0), 0);
  const vehicle = id === 'sedan' || id === 'cuv';
  if (!Number.isFinite(triangles) || triangles <= 0 || triangles > (vehicle ? 10000 : 30000)) {
    throw new Error(`${id}: triangle budget exceeded or invalid (${triangles})`);
  }
  const contract = vehicle ? deriveVehicleAssetContract(profiles[id]) : null;
  const misaligned = contract && contract.bodyVisualZ.some((value, i) =>
    Math.abs(value - contract.bodyPhysicalZ[i]) > 0.02);
  return { id, bytes: bytes.length, sha256: sha256(bytes), triangles,
    nodes: document.nodes.length, materials: document.materials.length,
    attribution: document.asset.extras,
    contract,
    warnings: misaligned ? [
      `Visual/physical body Z extents differ: ${contract.bodyVisualZ.join(', ')} vs ${contract.bodyPhysicalZ.join(', ')} m; review dimensional edits explicitly.`,
    ] : [] };
}

/**
 * `options` are passed to buildGlb (defaults reproduce the approved public GLBs). Candidate
 * environments (not yet promoted) are checked only from a candidate root, never the repository.
 */
export function checkAssets(root = projectRoot, selected = ids, options = {}) {
  const reports = selected.map((id) => {
    const candidateOk = CANDIDATE_ENVIRONMENT_IDS.includes(id) && resolve(root) !== projectRoot;
    if (!ids.includes(id) && !candidateOk) {
      throw new RangeError(`Unknown asset: ${id}${CANDIDATE_ENVIRONMENT_IDS.includes(id)
        ? ' (a candidate environment is checked only with --candidate <root>)' : ''}`);
    }
    const bytes = readFileSync(assetPath(root, id));
    if (!bytes.equals(Buffer.from(buildGlb(id, options)))) {
      throw new Error(`${id}: stale or foreign GLB; output does not match current authoring source`);
    }
    return inspectAsset(id, bytes);
  });
  for (const vehicle of reports.filter((report) => ['sedan', 'cuv'].includes(report.id))) {
    for (const environment of PROMOTED_ENVIRONMENT_IDS) {
      const environmentBytes = reports.find((report) => report.id === environment)?.bytes
        ?? readFileSync(assetPath(projectRoot, environment)).length;
      if (vehicle.bytes + environmentBytes > 5000000) {
        throw new Error(`${vehicle.id}/${environment}: selected pair exceeds 5,000,000 bytes`);
      }
    }
  }
  for (const environment of reports.filter((report) => CANDIDATE_ENVIRONMENT_IDS.includes(report.id))) {
    for (const vehicle of ['sedan', 'cuv']) {
      if (readFileSync(assetPath(projectRoot, vehicle)).length + environment.bytes > 5000000) {
        throw new Error(`${vehicle}/${environment.id}: selected pair exceeds 5,000,000 bytes`);
      }
    }
  }
  return reports;
}

// Resolved like an import, so a git worktree without its own node_modules finds the parent's.
const requireFromHere = createRequire(import.meta.url);
// Resolved lazily: `check` runs without node_modules (CI asset-node-compatibility), so only the
// review commands that spawn these tools may require them.
const vitestCli = () => join(dirname(requireFromHere.resolve('vitest/package.json')), 'vitest.mjs');
const playwrightCli = () => requireFromHere.resolve('@playwright/test/cli');

function run(script, args, env = process.env) {
  const result = spawnSync(process.execPath, [script, ...args],
    { cwd: projectRoot, stdio: 'inherit', env });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${script} failed (exit ${result.status}, signal ${result.signal})`);
}

function assertReviewOutput(output) {
  const outputRelative = relative(projectRoot, output);
  const outputParent = outputRelative.split(/[\\/]/)[0];
  if (!isAbsolute(outputRelative) && outputParent !== '..' && outputParent !== 'test-results') {
    throw new Error('Review output must be outside the repository or inside test-results');
  }
}

export function reviewAssets({ vehicle, candidate = projectRoot, out, baseline }) {
  const output = resolve(out);
  assertReviewOutput(output);
  if (existsSync(output) && readdirSync(output).length > 0) {
    throw new Error('Review output must be empty; choose a fresh directory to avoid stale evidence');
  }
  mkdirSync(output, { recursive: true });
  const sourceFiles = ['src/vehicle/profiles.ts', 'src/vehicle/asset-contract.ts',
    'tools/asset-designs/vehicles.mjs', 'tools/asset-designs/palette.mjs',
    'tools/asset-geometry.mjs', 'tools/generate-assets.mjs', 'tools/asset-workflow.mjs',
    'src/world/assets.ts', 'src/views/cameras.ts', 'src/views/head-pose.ts', 'src/render/asset-scene.ts',
    'src/vehicle/shifter.ts',
    'src/vehicle/geometry.ts', 'src/vehicle/rig.ts', 'src/contracts.ts', 'tests/browser/fixtures/phase-8.ts',
    'tests/browser/asset-review.spec.ts', 'tests/browser/rain-review.spec.ts', 'src/render/car-rain.ts',
    'src/render/rain-scene.ts', 'src/render/bead-layout.ts', 'src/render/bead-mesh.ts',
    'src/render/windshield-drops.ts', 'playwright.config.ts', 'package-lock.json'];
  const report = { version: 1, vehicle, automated: 'running', visualApproval: 'pending',
    performance: 'unverified', opticalCalibration: 'unverified',
    sourceHashes: Object.fromEntries(sourceFiles.map((path) =>
      [path, sha256(readFileSync(join(projectRoot, ...path.split('/'))))])),
    assets: [], error: null };
  try {
    report.assets = checkAssets(resolve(candidate), [vehicle]);
    // An unapproved feature must stay an opt-in generator option, so the checked-in sync test
    // (public GLBs vs default generation) holds before and after promotion.
    run(vitestCli(), ['run', 'src/world/generate-assets',
      'src/world/assets.test.mjs', 'src/world/head-clearance.test.ts', 'src/vehicle/asset-contract.test.ts',
      'src/views/views.test.ts', 'src/render/parked-vehicle.test.ts']);
    run(playwrightCli(), ['test', 'asset-review.spec.ts', 'rain-review.spec.ts',
      '--output', join(output, 'browser')], {
      ...process.env, PARK_CORE_REVIEW_VEHICLE: vehicle,
      PARK_CORE_REVIEW_CANDIDATE: resolve(candidate), PARK_CORE_REVIEW_OUTPUT: output,
      ...(baseline ? { PARK_CORE_ASSET_BASELINES: resolve(baseline) } : {}),
    });
    for (const [path, expected] of Object.entries(report.sourceHashes)) {
      if (sha256(readFileSync(join(projectRoot, ...path.split('/')))) !== expected) {
        throw new Error(`Source changed during review: ${path}; rerun before approval`);
      }
    }
    if (checkAssets(resolve(candidate), [vehicle])[0].sha256 !== report.assets[0].sha256) {
      throw new Error('Candidate changed during review; rerun before approval');
    }
    report.automated = 'passed';
  } catch (error) {
    report.automated = 'failed';
    report.error = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    writeFileSync(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
    const text = JSON.stringify(report, null, 2).replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    writeFileSync(join(output, 'index.html'), `<!doctype html><meta charset="utf-8">
<title>${vehicle} asset review</title><h1>${vehicle} asset review</h1>
<p>Automated: ${report.automated}. Developer visual approval: pending. Hardware and optical validation: unverified.</p>
<ul>${['garage', 'roadside', 'view-limits', 'seat', 'lamps', 'shifter', 'cluster', 'rain'].map((view) =>
    `<li><a href="${vehicle}-${view}/review.html">${view}</a></li>`).join('')}</ul>
<p>Links may be unavailable when validation failed; see report.json and browser artifacts.</p><pre>${text}</pre>`);
  }
}

export const mapModules = { garage: 'basement', roadside: 'oneWay', alley: 'alley', 'two-way': 'twoWay', park: 'park', carpark: 'carpark' };
/** What the developer should check in each new map's review captures. */
export const environmentReviewNotes = {
  garage: 'The one-way loop and the two 1:8 ramps joined at street level; headroom under the 3 m ceiling and where it steps up over the ramps; the gateways and the street seen past them by day and at night; the motorbike area, lift lobby and stairs; and the open middle of the floor, where the lessons run.',
  roadside: 'Arrows, one-way and no-entry signs against the direction of travel (up the main street, then clockwise round the block); the shop signs (all invented); how full the middle of the street looks with the lesson-area bays; the plainer back street and schoolyard; the drooping cables.',
  alley: 'Corner set-back yards: the houses on the outside of both Z corners stand back 1.2-1.4 m so a car can turn in one go; check they read as small yards, with the tea stall and the shrine in them, plus the motorbike rows on lanes A and C, the parked car in the cross-lane bay, and that washing, cables and signs are readable but hang clear of the car and of lesson 5\'s spots seen from above.',
  'two-way': 'The parked row and the school: three cars at the +Z kerb with two 7 m gaps that stay clear of new furniture and of anything hanging over them seen from above, oncoming cars still in plain sight past the stalls, trees and bus stop, the zebra at x = 20 with the school gate, its banner and railings, both bends with no bare end or sky gap, and signs that read the right way.',
  park: 'The two gravel lay-bys (north at x = -10..4, south at x = 8..22), clear of new furniture and of branches seen from above; the lotus pond, whose stone edge stops a car; the pavilion, the juice cart under the banyan and the exercise corner; both bends between the bamboo and both hedge gaps, with no bare end, sky gap or car seen to appear; the temple gate and the trees past the hedges; and signs that read the right way.',
  carpark: 'The stacked 1:8 ramps, up in the walled west strip (lane 3.6 m) and down in the east one, and their joins at each deck; headroom under L1 and L2 on every deck and ramp; that signs, no-entry boards and arrows agree with the one-way circuit; the corner pillars and round mirrors at each 90-degree turn; the 60-degree bays with the parked cars and motorbikes, and the free bays between them; the street seen through both gateways and from the roof, with no end of it, gap or car seen to appear; the houses round the other three sides. In free drive the arm at the way in is raised (FreeDriveOnly); in lesson 7 it is down, a parapet closes the way to the east strip (LessonOnly), and nothing new stands or is painted in its area.',
};

const escapeHtml = (text) => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** Rewrites `<root>/index.html` from every map review (`<root>/<id>/report.json`) in the root. */
export function writeEnvironmentReviewIndex(root) {
  const rows = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory())
    .map((entry) => entry.name).filter((id) => existsSync(join(root, id, 'report.json')))
    .map((id) => {
      const report = JSON.parse(readFileSync(join(root, id, 'report.json'), 'utf8'));
      const metricsPath = join(root, id, 'metrics.json');
      const metrics = existsSync(metricsPath) ? JSON.parse(readFileSync(metricsPath, 'utf8')) : null;
      return { id, report, metrics };
    }).filter(({ report }) => report.environment);
  const calls = (metrics, vehicle) => metrics?.drawCalls?.[vehicle]?.maxMain ?? 'n/a';
  writeFileSync(join(root, 'index.html'), `<!doctype html><meta charset="utf-8">
<title>Environment candidate review</title>
<style>body{font:16px sans-serif;background:#19161d;color:#eee;margin:24px}table{border-collapse:collapse}td,th{border:1px solid #555;padding:6px 10px;vertical-align:top}code{font-size:13px;word-break:break-all}a{color:#c698d9}</style>
<h1>Environment candidate review</h1>
<p>Candidates are not in <code>public/assets</code>. Developer visual approval: pending for every map; approve each by its SHA-256 and captures. Main-pass draw calls are the worst sandbox main pass (driver view at rest and at the widest looks, and the chase view; gate &lt;= 100) with props and ambient actors in the scene.</p>
<table><tr><th>Map</th><th>Automated</th><th>SHA-256</th><th>Triangles</th><th>Bytes</th><th>Main-pass calls (sedan / CUV)</th><th>What to look at</th></tr>
${rows.map(({ id, report, metrics }) => {
    const asset = report.assets[0];
    return `<tr><td><a href="${id}/review.html">${escapeHtml(id)}</a></td><td>${escapeHtml(report.automated)}</td>` +
      `<td><code>${escapeHtml(asset?.sha256 ?? 'n/a')}</code></td><td>${asset?.triangles ?? 'n/a'}</td>` +
      `<td>${asset?.bytes ?? 'n/a'}</td><td>${calls(metrics, 'sedan')} / ${calls(metrics, 'cuv')}</td>` +
      `<td>${escapeHtml(environmentReviewNotes[id] ?? '')}</td></tr>`;
  }).join('\n')}
</table>
<p>Each map folder holds <code>report.json</code> (automated result, source hashes), <code>metrics.json</code> and the browser artifacts.</p>`);
}

/** Design files named after one map that another draws with too. */
const borrowed = { carpark: ['basement-hung.mjs', 'basement-paint.mjs', 'basement-rooms.mjs'] };

/** The source files whose hashes an environment's review records, and which must not change during it. */
export function environmentSourceFiles(environment) {
  const module = mapModules[environment];
  // A large map's design is split into files named after it (`basement-hung.mjs`).
  const mapFiles = module ? [`src/world/maps/${module}.ts`,
    ...readdirSync(join(projectRoot, 'tools', 'asset-designs'))
      .filter((file) => file === `${module}.mjs` || file.startsWith(`${module}-`) || borrowed[module]?.includes(file))
      .map((file) => `tools/asset-designs/${file}`)] : [];
  return ['src/world/environments.ts', 'src/world/props.ts', 'src/world/maps/layout.ts',
    'src/world/maps/index.ts', ...mapFiles, 'src/world/actor-schedules.ts', 'src/world/actors.ts',
    'src/world/floor-profile.ts', 'src/world/colliders.ts', 'src/world/assets.ts', 'src/world/lamps.ts',
    'tools/asset-designs/environments.mjs',
    'tools/asset-designs/layout-art.mjs', 'tools/asset-designs/lamp-art.mjs', 'tools/asset-designs/shop-houses.mjs',
    'tools/asset-designs/wall-art.mjs', 'tools/asset-designs/street-details.mjs',
    'tools/asset-designs/house-fronts.mjs', 'tools/asset-designs/hidden-faces.mjs',
    'tools/asset-designs/props.mjs',
    'tools/asset-designs/pedestrian.mjs',
    'tools/asset-designs/palette.mjs', 'tools/asset-geometry.mjs', 'tools/generate-assets.mjs',
    'tools/asset-workflow.mjs', 'src/render/asset-scene.ts', 'src/render/props-scene.ts',
    'src/render/actors-scene.ts', 'src/views/cameras.ts', 'tests/browser/fixtures/phase-8.ts',
    'tests/browser/environment-review.spec.ts', 'playwright.config.ts', 'package-lock.json'];
}

/**
 * Reviews one environment GLB from a candidate root into `<out>/<id>/` (which must be fresh), then
 * rewrites the combined `<out>/index.html`, so several maps can share one review root.
 */
export function reviewEnvironment({ environment, candidate, out }) {
  if (!CANDIDATE_ENVIRONMENT_IDS.includes(environment) && !PROMOTED_ENVIRONMENT_IDS.includes(environment)) {
    throw new RangeError(`Unknown environment: ${environment}`);
  }
  if (!candidate) throw new Error('Environment review requires --candidate <root>');
  const root = resolve(out);
  assertReviewOutput(root);
  const output = join(root, environment);
  if (existsSync(output) && readdirSync(output).length > 0) {
    throw new Error('Review output must be empty; choose a fresh directory to avoid stale evidence');
  }
  mkdirSync(output, { recursive: true });
  const sourceFiles = environmentSourceFiles(environment);
  const report = { version: 1, environment, automated: 'running', visualApproval: 'pending',
    performance: 'unverified',
    sourceHashes: Object.fromEntries(sourceFiles.map((path) =>
      [path, sha256(readFileSync(join(projectRoot, ...path.split('/'))))])),
    assets: [], error: null };
  try {
    report.assets = checkAssets(resolve(candidate), [environment]);
    run(vitestCli(), ['run', 'src/world/generate-assets',
      'src/world/assets.test.mjs', 'src/world/props.test.ts', 'src/world/actor-schedules.sweep.test.ts',
      'src/world/maps/']);
    run(playwrightCli(), ['test', 'environment-review.spec.ts',
      '--output', join(output, 'browser')], {
      ...process.env, PARK_CORE_REVIEW_ENVIRONMENT: environment,
      PARK_CORE_REVIEW_CANDIDATE: resolve(candidate), PARK_CORE_REVIEW_OUTPUT: root,
    });
    for (const [path, expected] of Object.entries(report.sourceHashes)) {
      if (sha256(readFileSync(join(projectRoot, ...path.split('/')))) !== expected) {
        throw new Error(`Source changed during review: ${path}; rerun before approval`);
      }
    }
    if (checkAssets(resolve(candidate), [environment])[0].sha256 !== report.assets[0].sha256) {
      throw new Error('Candidate changed during review; rerun before approval');
    }
    const metricsPath = join(output, 'metrics.json');
    const metrics = JSON.parse(readFileSync(metricsPath, 'utf8'));
    if (metrics.sha256 !== report.assets[0].sha256) {
      throw new Error('Browser review captured different bytes than the checked candidate');
    }
    writeFileSync(metricsPath, JSON.stringify({ ...metrics,
      triangles: report.assets[0].triangles, bytes: report.assets[0].bytes }, null, 2) + '\n');
    report.automated = 'passed';
  } catch (error) {
    report.automated = 'failed';
    report.error = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    writeFileSync(join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
    writeEnvironmentReviewIndex(root);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({ allowPositionals: true,
    options: { vehicle: { type: 'string' }, environment: { type: 'string' }, candidate: { type: 'string' },
      out: { type: 'string' }, baseline: { type: 'string' } } });
  const [command] = positionals;
  if (positionals.length !== 1 || !['check', 'review'].includes(command)) {
    throw new Error('Usage: asset-workflow.mjs check|review [--vehicle sedan|cuv | --environment id] [--candidate root] [--out directory]');
  }
  if (values.vehicle && !['sedan', 'cuv'].includes(values.vehicle)) {
    throw new RangeError('--vehicle must be sedan or cuv');
  }
  if (values.vehicle && values.environment) throw new Error('Use --vehicle or --environment, not both');
  const environments = [...PROMOTED_ENVIRONMENT_IDS, ...CANDIDATE_ENVIRONMENT_IDS];
  if (values.environment && !environments.includes(values.environment)) {
    throw new RangeError(`--environment must be one of ${environments.join(', ')}`);
  }
  if (CANDIDATE_ENVIRONMENT_IDS.includes(values.environment) && !values.candidate) {
    throw new Error(`${values.environment} is a candidate environment: pass --candidate <root>`);
  }
  if (command === 'check') {
    const selected = values.vehicle ?? values.environment;
    console.log(JSON.stringify(checkAssets(resolve(values.candidate ?? projectRoot),
      selected ? [selected] : ids), null, 2));
  } else if (values.environment) {
    if (!values.out) throw new Error('review requires --out');
    reviewEnvironment({ environment: values.environment, candidate: values.candidate, out: values.out });
  } else {
    if (!values.vehicle || !values.out) throw new Error('review requires --vehicle and --out');
    reviewAssets({ vehicle: values.vehicle, candidate: values.candidate, out: values.out,
      baseline: values.baseline });
  }
}
