import {
  BufferAttribute, BufferGeometry, Color, Frustum, LOD, Matrix4, Mesh, MeshBasicMaterial, Plane, Sphere, Triangle, Vector3,
  type Camera, type Object3D,
} from 'three';
import type { VehicleId } from '../contracts';
import { profiles } from '../vehicle/profiles';

/** The lit lamps of a car model, in the order they are drawn: dim rear lights under the brake lights. */
export const CAR_LAMPS = [
  'RearLampsLit', 'BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalLeftLit', 'TurnSignalRightLit',
] as const;
/** The lit headlamps, which `addHeadlamps` adds to a car: the models have only the dark ones. */
export const HEADLAMPS = 'HeadlampsLit';

const HEADLAMP_COLOR = '#fff4d6';
/** The halo adds this much light in its middle, so there it is nearly white. */
const HALO_COLOR = [1, 0.957, 0.839] as const;
const HALO_RADIUS_M = 0.45;
/** Ahead of the lamp, so that the panel does not cut the halo's bright middle. */
const HALO_PROUD_M = 0.04;

/** An upright face of a lamp: where its two sides are, seen from above, as [x, z], and from which to which height. */
interface LampFace {
  readonly inner: readonly [number, number];
  readonly outer: readonly [number, number];
  readonly heightM: readonly [number, number];
}

/**
 * Just over the headlamps of the models on the car's right side (tools/asset-designs/vehicles.mjs), from the car's middle
 * and the ground. The first face carries the halo. The CUV's lamps go round its corners.
 */
const HEADLAMP_FACES: Readonly<Record<VehicleId, readonly LampFace[]>> = {
  sedan: [{ inner: [0.39, -2.331], outer: [0.73, -2.331], heightM: [0.56, 0.68] }],
  cuv: [
    { inner: [0.43, -2.206], outer: [0.67, -2.206], heightM: [0.72, 0.84] },
    { inner: [0.75, -2.186], outer: [0.821, -1.999], heightM: [0.72, 0.84] },
  ],
};

/**
 * Adds the lit headlamps of a model, switched off, to `parent`, whose origin is the car's centre of mass. Give it the
 * lamps before `joinLamps`.
 */
export function addHeadlamps(parent: Object3D, model: VehicleId): Object3D {
  const { centerOfMassHeightM } = profiles[model];
  const positions: number[] = [];
  const colors: number[] = [];
  const halo: number[] = [];
  const indices: number[] = [];
  const quad = (corners: readonly (readonly number[])[], color: readonly number[], reach: 0 | 1) => {
    const first = positions.length / 3;
    corners.forEach((corner, i) => {
      positions.push(...corner);
      colors.push(...color);
      halo.push(reach * (i === 1 || i === 2 ? 1 : -1), reach * (i > 1 ? 1 : -1));
    });
    indices.push(...[0, 1, 2, 0, 2, 3].map((i) => first + i));
  };
  const lit = new Color(HEADLAMP_COLOR).toArray();
  for (const side of [-1, 1]) {
    const faces = HEADLAMP_FACES[model];
    for (const { inner, outer, heightM } of faces) {
      const [low, high] = heightM.map((y) => y - centerOfMassHeightM) as [number, number];
      // From its right as seen from ahead, so that it shows from there.
      const [[x0, z0], [x1, z1]] = side > 0 ? [outer, inner] : [inner, outer];
      quad([[side * x0, low, z0], [side * x1, low, z1], [side * x1, high, z1], [side * x0, high, z0]], lit, 0);
    }
    const { inner, outer, heightM } = faces[0]!;
    const middle = [side * (inner[0] + outer[0]) / 2, (heightM[0] + heightM[1]) / 2 - centerOfMassHeightM,
      Math.min(inner[1], outer[1]) - HALO_PROUD_M];
    quad([middle, middle, middle, middle], HALO_COLOR, 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.setAttribute('halo', new BufferAttribute(new Float32Array(halo), 2));
  geometry.setIndex(indices);
  const lamps = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true }));
  lamps.name = HEADLAMPS;
  lamps.visible = false;
  parent.add(lamps);
  return lamps;
}

/** A lamp shines through fog better than the car round it, or braking would not show in thick fog. */
const LAMP_FOG_SHARE = 0.5;

/*
 * A corner of a halo is given as the halo's middle and, in `halo`, which corner it is. It turns to every camera by itself,
 * bright from straight ahead of the car and gone from the side, and adds its light to what is behind it. It is as deep as
 * the plane across the car's nose that it stands in: at its own depth the car would cut it, and any nearer it would shine
 * through a wall.
 */
const HALO_VERTEX_HEAD = `
attribute vec2 halo;
varying vec2 vHalo;
varying float vHaloShare;
varying float vIsHalo;`;
const HALO_VERTEX = `
vIsHalo = dot(halo, halo) > 0.0 ? 1.0 : 0.0;
vHalo = halo;
vHaloShare = 0.0;
if (vIsHalo > 0.5) {
  vec3 ahead = normalize((modelViewMatrix * vec4(0.0, 0.0, -1.0, 0.0)).xyz);
  float aheadM = -dot(ahead, mvPosition.xyz);
  vHaloShare = max(0.0, aheadM / length(mvPosition.xyz));
  vHaloShare *= vHaloShare;
  // From behind it stays a point: nothing to fill where it would add nothing.
  if (vHaloShare > 0.0) {
    mvPosition.xy += halo * ${HALO_RADIUS_M.toFixed(2)};
    gl_Position = projectionMatrix * mvPosition;
    float cornerM = -dot(ahead, mvPosition.xyz);
    float farthest = mvPosition.z - ${(2 * HALO_RADIUS_M).toFixed(2)};
    float z = cornerM > 0.0 ? mvPosition.z * aheadM / cornerM : farthest;
    z = clamp(z, farthest, min(mvPosition.z + ${(2 * HALO_RADIUS_M).toFixed(2)}, mvPosition.z * 0.3));
    vec4 onPlane = projectionMatrix * vec4(0.0, 0.0, z, 1.0);
    if (!isOrthographic) gl_Position.z = onPlane.z / onPlane.w * gl_Position.w;
  }
}`;
const HALO_FRAGMENT_HEAD = `
varying vec2 vHalo;
varying float vHaloShare;
varying float vIsHalo;`;
const HALO_FRAGMENT = `
if (vIsHalo > 0.5) {
  float inside = max(0.0, 1.0 - length(vHalo));
  diffuseColor.a = inside * inside * vHaloShare;
}`;

function lampMaterial(): MeshBasicMaterial {
  // No depth: later lamps go over earlier ones, and a glow must not hide what is behind it.
  // The colours are multiplied by their alpha here, so that a halo can add its light in the same draw call.
  const material = new MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, premultipliedAlpha: true,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${HALO_VERTEX_HEAD}`)
      .replace('#include <project_vertex>', `#include <project_vertex>${HALO_VERTEX}`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
#ifdef USE_FOG
  vFogDepth *= vIsHalo > 0.5 ? 1.0 : ${LAMP_FOG_SHARE.toFixed(1)};
#endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${HALO_FRAGMENT_HEAD}`)
      .replace('#include <color_fragment>', `#include <color_fragment>${HALO_FRAGMENT}`)
      .replace('#include <premultiplied_alpha_fragment>', `#include <premultiplied_alpha_fragment>
if (vIsHalo > 0.5) gl_FragColor.a = 0.0;`);
  };
  material.customProgramCacheKey = () => 'car-lamps';
  return material;
}

interface Lamp {
  /** Its `visible` switches the lamp. */
  readonly node: Object3D;
  readonly indices: readonly number[];
  /** One round its panels on each side of the car, and one round each halo. */
  readonly bounds: readonly Sphere[];
  /** The planes of its panels, which show only from in front. */
  readonly fronts: readonly Plane[];
}

const isHalo = (halo: BufferGeometry['attributes'][string] | undefined, i: number): boolean =>
  halo !== undefined && halo.getX(i) !== 0;

/** The planes that triangles lie in, each once. */
function planesOf(points: readonly Vector3[], indices: readonly number[]): Plane[] {
  const planes = new Map<string, Plane>();
  const triangle = new Triangle();
  for (let i = 0; i < indices.length; i += 3) {
    triangle.setFromPointsAndIndices(points as Vector3[], indices[i]!, indices[i + 1]!, indices[i + 2]!);
    if (triangle.getArea() < 1e-9) continue;
    const plane = triangle.getPlane(new Plane());
    planes.set([...plane.normal.toArray(), plane.constant].map((value) => value.toFixed(3)).join(), plane);
  }
  return [...planes.values()];
}

/**
 * Every lamp of a car as one mesh that holds the triangles of the lit ones only. Its one level of detail is
 * there because the renderer asks for it per camera: a view that sees no lit lamp from in front, such as the
 * driver's look back over the rear lights, then costs no draw call. Nor does a side mirror, whose edge lies between
 * the headlamps.
 */
class CarLamps extends LOD {
  readonly #mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  readonly #lamps: readonly Lamp[];
  readonly #eye = new Vector3();
  readonly #view = new Frustum();
  readonly #toView = new Matrix4();
  readonly #sphere = new Sphere();
  #lit: readonly Lamp[] = [];
  #drawn = '';

  constructor(geometry: BufferGeometry, lamps: readonly Lamp[]) {
    super();
    this.name = 'CarLamps';
    this.#lamps = lamps;
    this.#mesh = new Mesh(geometry, lampMaterial());
    this.#mesh.name = 'CarLampsLit';
    this.add(this.#mesh);
    this.#follow();
  }

  /** Runs before every render, whoever switched the lamps since the last one. */
  override updateMatrixWorld(force?: boolean) {
    this.#follow();
    super.updateMatrixWorld(force);
  }

  #follow() {
    const { geometry } = this.#mesh;
    this.#lit = this.#lamps.filter(({ node }) => node.visible);
    this.#mesh.visible = this.#lit.length > 0;
    this.#fit(this.#lit);
    const names = this.#lit.map(({ node }) => node.name).join();
    if (!this.#mesh.visible || names === this.#drawn) return;
    this.#drawn = names;
    const index = geometry.getIndex()!;
    let count = 0;
    for (const { indices } of this.#lit) {
      (index.array as Uint16Array).set(indices, count);
      count += indices.length;
    }
    index.needsUpdate = true;
    geometry.setDrawRange(0, count);
  }

  /** Bounds round these lamps only: a view ahead then leaves out the rear lights. */
  #fit(lamps: readonly Lamp[]) {
    const sphere = (this.#mesh.geometry.boundingSphere ??= new Sphere());
    lamps.flatMap(({ bounds }) => bounds).forEach((side, i) => { if (i === 0) sphere.copy(side); else sphere.union(side); });
  }

  override update(camera: Camera) {
    // The step that draws everything once wants the lamps wherever its camera is.
    if (!this.#mesh.frustumCulled) return;
    this.worldToLocal(this.#eye.setFromMatrixPosition(camera.matrixWorld));
    this.#view.setFromProjectionMatrix(
      this.#toView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    const seen = this.#lit.filter(({ fronts, bounds }) => fronts.some((plane) => plane.distanceToPoint(this.#eye) > 0) &&
      bounds.some((side) => this.#view.intersectsSphere(this.#sphere.copy(side).applyMatrix4(this.matrixWorld))));
    this.#mesh.visible = seen.length > 0;
    this.#fit(seen);
  }
}

/**
 * Draws all the lamps of the car under `root` in one call, as a mesh `CarLampsLit`. Each lamp's own
 * mesh stays in its place as the switch: set its `visible`. It draws nothing itself, but a copy of the car
 * has the lamps to join again. The lamps must not move under `root`.
 */
export function joinLamps(root: Object3D): void {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const positions: number[] = [];
  const colors: number[] = [];
  const halos: number[] = [];
  const lamps: Lamp[] = [];
  const at = new Vector3();
  // The headlamps first: the turn signals shine beside them, and must show over their light.
  for (const name of [HEADLAMPS, ...CAR_LAMPS]) {
    const node = root.getObjectByName(name);
    if (!(node instanceof Mesh)) continue;
    const { attributes, index } = node.geometry as BufferGeometry;
    const { position, color, halo } = attributes;
    const { color: tint } = node.material as MeshBasicMaterial;
    const matrix = toRoot.clone().multiply(node.matrixWorld);
    const first = positions.length / 3;
    const points: Vector3[] = [];
    for (let i = 0; i < position!.count; i++) {
      points.push(at.fromBufferAttribute(position!, i).applyMatrix4(matrix).clone());
      positions.push(...at.toArray());
      colors.push(...(color ? [color.getX(i) * tint.r, color.getY(i) * tint.g, color.getZ(i) * tint.b] : tint.toArray()),
        color?.itemSize === 4 ? color.getW(i) : 1);
      halos.push(halo?.getX(i) ?? 0, halo?.getY(i) ?? 0);
    }
    const own = index ? Array.from(index.array) : points.map((_, i) => i);
    const panels = points.filter((_, i) => !isHalo(halo, i));
    const bounds = [panels.filter(({ x }) => x < 0), panels.filter(({ x }) => x >= 0)]
      .filter((side) => side.length > 0).map((side) => new Sphere().setFromPoints(side));
    // The first of the four corners of each: they all stand in its middle.
    points.forEach((middle, i) => { if (isHalo(halo, i) && i % 4 === 0) bounds.push(new Sphere(middle, HALO_RADIUS_M)); });
    lamps.push({ node, indices: own.map((i) => first + i), bounds, fronts: planesOf(points, own) });
    node.layers.disableAll();
  }
  if (lamps.length === 0) return;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 4));
  geometry.setAttribute('halo', new BufferAttribute(new Float32Array(halos), 2));
  geometry.setIndex(new BufferAttribute(new Uint16Array(lamps.reduce((sum, { indices }) => sum + indices.length, 0)), 1));
  root.add(new CarLamps(geometry, lamps));
}
