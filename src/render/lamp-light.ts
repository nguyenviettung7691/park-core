import {
  BufferGeometry, Color, CustomBlending, DoubleSide, DstColorFactor, Float32BufferAttribute, Mesh, OneFactor,
  ShaderMaterial, UniformsLib, UniformsUtils, ZeroFactor, type Object3D,
} from 'three';
import { MIRROR_EXCLUDED_LAYER, OVERHEAD_EXCLUDED_LAYER, type ColliderBox } from '../runtime-types';
import type { Lamp, LampKind, LampList } from '../world/lamps';
import type { DriveKind } from '../world/maps/layout';
import { outdoorLampsOn, type Conditions } from '../world/weather/conditions';

/*
 * The faint light of a map's own lamps (#200): a patch on the floor under each and a cone in the air between.
 * Both are drawn shapes and no lights: they brighten what is behind them on the picture and know nothing of
 * cars or walls. All of a map's are one mesh, first the patches and then the cones.
 */

/**
 * How strong the light is at night in the middle of a patch: a share of white, as the screen shows it. The developer
 * chose it from pictures of every map: headlights stay the main light.
 */
const STRENGTH = 0.2;

/** Over the highest paint on a floor, as the car shadows (3 cm in the park's lay-bys). */
const LIFT_M = 0.035;
/** Off the wall, over the 4.5 cm that its decoration may stick out. */
const WALL_LIFT_M = 0.05;
/** A floor counts as the one under a lamp when it is no further than this from the highest under it. */
const SAME_FLOOR_M = 0.7;
/** The cones shine by what is in the air. */
const CLEAR_AIR = 1, THICK_AIR = 1.7;

interface Shape {
  /** Half the patch, along `Lamp.dir` and across it. Below a wall: out from the wall and along it. */
  readonly patchM: readonly [along: number, across: number];
  /** How fast the patch fades to its edge: more is softer. */
  readonly soft: number;
  /** Half the cone at the lamp and at the floor, along and across. None: only a patch. */
  readonly coneM?: { readonly top: readonly [number, number]; readonly foot: readonly [number, number] };
  /** Half the width and the height of the light on the wall behind. */
  readonly wallM?: readonly [halfWidth: number, height: number];
  readonly color: number;
  /** Its share of the strength. */
  readonly share: number;
  /** In the open, and so switched with time and weather. */
  readonly outdoor: boolean;
}

const WARM = 0xffd494, WHITE = 0xf4f8ff;
const SHAPES: Readonly<Record<LampKind, Shape>> = {
  street: { patchM: [6.5, 3.9], soft: 1.5, coneM: { top: [0.16, 0.2], foot: [4.4, 2.6] }, color: WARM, share: 1, outdoor: true },
  roof: { patchM: [5.6, 5.6], soft: 1.5, coneM: { top: [0.3, 0.3], foot: [3.4, 3.4] }, color: 0xffeccc, share: 1, outdoor: true },
  globe: { patchM: [3.6, 3.6], soft: 1.7, coneM: { top: [0.24, 0.24], foot: [2.5, 2.5] }, color: 0xffe6bc, share: 0.9, outdoor: true },
  wall: { patchM: [2.4, 2.2], soft: 1.5, coneM: { top: [0.1, 0.14], foot: [1.3, 1.5] }, wallM: [1.3, 2.4], color: WARM, share: 0.85, outdoor: true },
  stall: { patchM: [1.9, 1.5], soft: 1.5, color: WARM, share: 0.8, outdoor: true },
  tube: { patchM: [2.7, 2.2], soft: 2, coneM: { top: [0.62, 0.08], foot: [1.9, 1.4] }, color: WHITE, share: 1, outdoor: false },
};

export interface LampLightOptions {
  /** The map's model, with its list of lamps. */
  readonly environment: Object3D;
  /** The drive's colliders: the patches lie on its floors, ramps and curbs. */
  readonly boxes: readonly ColliderBox[];
  readonly drive: DriveKind;
  readonly conditions: Conditions;
  /** Patches only. */
  readonly simple: boolean;
}

export interface LampLight {
  /** All cones and patches: one draw call. Null when no lamp is on. */
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial> | null;
  /** How much the light shows in the next picture: `LightingState.lampLight`. */
  setShare(share: number): void;
  dispose(): void;
}

type Plan = readonly [x: number, z: number];

/** The top of a floor or curb: a plane over a rectangle that is turned in plan. */
interface Floor { readonly corners: readonly Plan[]; heightAt(x: number, z: number): number }

function floorOf({ kind, centerM: [x, y, z], halfExtentsM: [hx, hy, hz], yawRad, pitchRad = 0 }: ColliderBox): Floor | null {
  if (kind !== 'ground' && kind !== 'curb') return null;
  const cos = Math.cos(yawRad), sin = Math.sin(yawRad);
  const middle = hy * Math.sin(pitchRad), half = hz * Math.cos(pitchRad), slope = Math.tan(pitchRad);
  const height = y + hy / Math.cos(pitchRad);
  return {
    corners: ([[-hx, middle - half], [hx, middle - half], [hx, middle + half], [-hx, middle + half]] as const)
      .map(([across, along]): Plan => [x + across * cos + along * sin, z - across * sin + along * cos]),
    heightAt: (px, pz) => height - ((px - x) * sin + (pz - z) * cos) * slope,
  };
}

const cross = ([ax, az]: Plan, [bx, bz]: Plan, [px, pz]: Plan) => (bx - ax) * (pz - az) - (bz - az) * (px - ax);

/** What is left of a convex shape inside a convex floor. */
function clip(shape: readonly Plan[], floor: readonly Plan[]): readonly Plan[] {
  const turn = Math.sign(cross(floor[0]!, floor[1]!, floor[2]!));
  let left = shape;
  for (let i = 0; i < floor.length && left.length > 0; i++) {
    const from = floor[i]!, to = floor[(i + 1) % floor.length]!, next: Plan[] = [];
    left.forEach((point, k) => {
      const before = left[(k + left.length - 1) % left.length]!;
      const a = cross(from, to, before) * turn, b = cross(from, to, point) * turn;
      if (a * b < 0) {
        const t = a / (a - b);
        next.push([before[0] + (point[0] - before[0]) * t, before[1] + (point[1] - before[1]) * t]);
      }
      if (b >= 0) next.push(point);
    });
    left = next;
  }
  return left.length < 3 ? [] : left;
}

/**
 * One corner is a place, what it is part of and a colour. `aShape` of a patch: how far it is from the middle in
 * half patches, twice, then how soft it is, then -1. Of a cone, whose place is on its axis: the side of the axis, half
 * the cone at this height along `aDir` and across it, then the height from 0 at the floor to 1 at the lamp.
 */
const VERTEX = /* glsl */`
attribute vec4 aShape;
attribute vec2 aDir;
varying vec3 vTint;
varying vec4 vShape;
#include <common>
#include <fog_pars_vertex>
void main() {
  vTint = color;
  vShape = aShape;
  vec3 place = position;
  if (aShape.w >= 0.0) {
    // The cone is a flat shape that turns to the camera about its axis, as wide as the cone looks from there.
    vec2 away = place.xz - cameraPosition.xz;
    float far = max(length(away), 1e-3);
    vec2 side = vec2(-away.y, away.x) / far;
    float halfWidth = length(vec2(aShape.y * dot(side, aDir), aShape.z * dot(side, vec2(-aDir.y, aDir.x))));
    place.xz += side * aShape.x * halfWidth;
    vShape = vec4(aShape.x * halfWidth, halfWidth, 0.0, aShape.w);
    // It fades before the camera comes into it.
    vTint *= smoothstep(1.0, 2.6, far / max(aShape.y, aShape.z));
  }
  vec4 mvPosition = viewMatrix * vec4(place, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */`
uniform float uStrength;
uniform float uAir;
uniform float uGrain;
varying vec3 vTint;
varying vec4 vShape;
#include <common>
#include <fog_pars_fragment>
void main() {
  float amount;
  // -1 on a patch. On the foot of a cone it is 0, or just below where a pixel only touches it.
  if (vShape.w < -0.5) amount = pow(max(0.0, 1.0 - dot(vShape.xy, vShape.xy)), vShape.z);
  else {
    float up = clamp(vShape.w, 0.0, 1.0);
    float side = vShape.x / max(vShape.y, 1e-4);
    float inside = max(0.0, 1.0 - side * side);
    amount = uAir * inside * inside * up * (0.35 + 0.65 * up);
  }
  #ifdef USE_FOG
    // The lamp's light comes through fog better than what stands in it.
    amount *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth * 0.7);
  #endif
  vec3 light = vTint * (uStrength * amount);
  // Mirror pictures have few dark shades: without grain the light would end in coloured rings.
  if (uGrain > 0.0) light += uGrain * smoothstep(0.0, 0.15, amount) * (rand(gl_FragCoord.xy) - 0.5);
  gl_FragColor = vec4(light, 1.0);
}`;

/** How strong a cone is next to a patch. */
const CONE_SHARE = 0.8;
/**
 * On the screen the light is added: numbers there are as the eye sees them, so a line stays as much brighter
 * than the road as it was. Mirror and camera pictures hold amounts of light, where the same would drown the
 * line. There the light multiplies the ground, which one layer can at most double: so the patches lie twice.
 */
const LAYERS = 2;
/**
 * By how much of itself the ground gets brighter in those pictures, in the middle of a patch at night. It falls
 * faster than the light on the screen: a bright floor needs less of itself to look as much brighter.
 */
const PICTURE_GAIN = 3;
const MIRROR_GRAIN = 0.4;

export function createLampLight(options: LampLightOptions): LampLight {
  const { environment, boxes, drive, conditions, simple } = options;
  const all = (environment.getObjectByName('Lamps')?.userData as LampList | undefined)?.lamps ?? [];
  const outdoorsOn = outdoorLampsOn(conditions);
  const lamps = all.filter(({ kind, only }) =>
    (outdoorsOn || !SHAPES[kind].outdoor) && (only === undefined || only === drive));
  if (lamps.length === 0) return { mesh: null, setShare() {}, dispose() {} };

  const floors = boxes.map(floorOf).filter((floor) => floor !== null);
  const positions: number[] = [], shapes: number[] = [], dirs: number[] = [], colors: number[] = [], index: number[] = [];
  const tint = new Color();
  function corner(x: number, y: number, z: number, shape: readonly [number, number, number, number], [dx, dz]: Plan) {
    positions.push(x, y, z); shapes.push(...shape); dirs.push(dx, dz); colors.push(tint.r, tint.g, tint.b);
    return positions.length / 3 - 1;
  }
  const quad = ([a, b, c, d]: readonly number[]) => index.push(a!, b!, c!, a!, c!, d!);
  // The tint is meant as the screen shows it, so its numbers are used as they are.
  const colorOf = ({ color, share }: Shape, part: number) =>
    tint.setRGB((color >> 16) / 255, (color >> 8 & 255) / 255, (color & 255) / 255).multiplyScalar(share * part);

  const floorUnder = ({ at: [x, y, z] }: Lamp) => {
    let best = -Infinity;
    for (const { corners, heightAt } of floors) {
      const height = heightAt(x, z);
      const over = corners.every((from, i) => cross(from, corners[(i + 1) % 4]!, [x, z]) >= 0)
        || corners.every((from, i) => cross(from, corners[(i + 1) % 4]!, [x, z]) <= 0);
      if (over && height < y - 0.5 && height > best) best = height;
    }
    return best;
  };
  const under = lamps.map(floorUnder);

  lamps.forEach((lamp, i) => {
    const { at: [x, y, z], dir: [dx, dz], outM = 0, kind } = lamp, shape = SHAPES[kind], floorY = under[i]!;
    if (floorY === -Infinity) return;
    const [along, across] = shape.patchM;
    // A wall lamp's patch is the half in front of the wall.
    const mx = x - dx * outM, mz = z - dz * outM, back = shape.wallM ? 0 : -1;
    const at = (u: number, v: number): Plan => [mx + dx * along * u - dz * across * v, mz + dz * along * u + dx * across * v];
    const patch = [at(back, -1), at(1, -1), at(1, 1), at(back, 1)];
    colorOf(shape, 1);
    for (const { corners, heightAt } of floors) {
      const left = clip(patch, corners);
      if (left.length === 0) continue;
      const near = left.reduce((best, p) => (Math.hypot(p[0] - x, p[1] - z) < Math.hypot(best[0] - x, best[1] - z) ? p : best));
      if (Math.abs(heightAt(...near) - floorY) > SAME_FLOOR_M) continue;
      const first = left.map(([px, pz]) => {
        const rx = px - mx, rz = pz - mz;
        return corner(px, heightAt(px, pz) + LIFT_M, pz,
          [(rx * dx + rz * dz) / along, (-rx * dz + rz * dx) / across, shape.soft, -1], [dx, dz]);
      })[0]!;
      for (let k = 1; k + 1 < left.length; k++) index.push(first, first + k, first + k + 1);
    }
    if (shape.wallM) {
      const [half, height] = shape.wallM, foot = Math.max(floorY, y - height);
      quad(([[-1, 0], [1, 0], [1, 1], [-1, 1]] as const).map(([s, down]) => corner(
        mx + dx * WALL_LIFT_M - dz * half * s, y + (foot - y) * down, mz + dz * WALL_LIFT_M + dx * half * s,
        [s, (y - foot) / height * down, shape.soft, -1], [dx, dz])));
    }
  });
  const patches = index.length;
  for (let layer = 1; layer < LAYERS; layer++) for (let i = 0; i < patches; i++) index.push(index[i]!);
  if (!simple) lamps.forEach((lamp, i) => {
    const { at: [x, y, z], dir, kind } = lamp, { coneM } = SHAPES[kind], floorY = under[i]!;
    if (!coneM || floorY === -Infinity) return;
    colorOf(SHAPES[kind], CONE_SHARE);
    quad(([[-1, 1], [1, 1], [1, 0], [-1, 0]] as const).map(([side, up]) => {
      const [along, across] = up === 1 ? coneM.top : coneM.foot;
      return corner(x, floorY + (y - floorY) * up, z, [side, along, across, up], dir);
    }));
  });

  const geometry = new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(positions, 3))
    .setAttribute('aShape', new Float32BufferAttribute(shapes, 4))
    .setAttribute('aDir', new Float32BufferAttribute(dirs, 2))
    .setAttribute('color', new Float32BufferAttribute(colors, 3))
    .setIndex(index);
  const material = new ShaderMaterial({
    name: 'LampLight', vertexShader: VERTEX, fragmentShader: FRAGMENT, vertexColors: true, fog: true,
    transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true, toneMapped: false,
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
    uniforms: UniformsUtils.merge([UniformsLib.fog, {
      uStrength: { value: STRENGTH },
      uGrain: { value: 0 },
      uAir: { value: conditions.weather === 'clear' || conditions.weather === 'cloudy' ? CLEAR_AIR : THICK_AIR },
    }]),
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'lamp-light';
  // The cones turn to each camera, and the patches are all over the map.
  mesh.frustumCulled = false;
  // Before the car shadows, which then darken this light too, and all else that is see-through.
  mesh.renderOrder = -2;
  let share = 1;
  // Every picture of a frame is drawn with this one mesh, so it changes for each camera.
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    const onScreen = camera.layers.isEnabled(MIRROR_EXCLUDED_LAYER) && camera.layers.isEnabled(OVERHEAD_EXCLUDED_LAYER);
    const { uStrength, uGrain } = material.uniforms;
    material.blendSrc = onScreen ? OneFactor : DstColorFactor;
    uStrength!.value = onScreen ? STRENGTH * share : Math.min(1, (1 + PICTURE_GAIN * share ** 2.5) ** (1 / LAYERS) - 1);
    uGrain!.value = camera.name.startsWith('mirror-') ? MIRROR_GRAIN : 0;
    // The cones only show on the screen: from above they would lie over the car and the lines.
    if (onScreen) geometry.setDrawRange((LAYERS - 1) * patches, Infinity);
    else geometry.setDrawRange(0, LAYERS * patches);
  };
  return {
    mesh,
    setShare(next) { share = next; },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
