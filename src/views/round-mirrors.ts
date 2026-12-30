import {
  BufferGeometry, Float32BufferAttribute, Frustum, LinearMipmapLinearFilter, Matrix4, Mesh, PerspectiveCamera,
  ShaderMaterial, Sphere, SRGBColorSpace, UniformsLib, UniformsUtils, Vector3, WebGLRenderTarget, type Camera,
  type Object3D, type Scene,
} from 'three';
import { MAIN_VIEW_LAYER, type ColliderBox } from '../runtime-types';
import type { RoundMirror } from '../world/maps/layout';
import { facesEye, isOpen } from '../world/round-mirror-sight';
import { renderAuxiliaryPass, type RendererPort } from './auxiliary';
import { aimRoundMirror, ballOf, normalOf, USUAL_DISTANCE_M, type Ball } from './round-mirror-optics';

/*
 * The live pictures in the round mirrors of a map (#202). Each mirror has a tile of one texture, drawn from its glass
 * towards what the eye sees in it, and all are shown by one mesh over the painted glass of the map's model. That mesh
 * works out for every pixel where the look of the eye bounces to, so the picture is right for an eye that has moved
 * on since it was drawn: only what moves by itself is a little late.
 */

const TILE_PX = 256;
/** The mirrors in view are looked for this often. */
const CHOOSE_MS = 50;
/** A mirror counts as in view this far beside its glass, so that its picture is ready when it comes out. */
const LEAD_M = 0.8;
/** The same at the edge of the view, as a share of the distance. */
const LEAD_VIEW = 0.12;
/** The live picture takes this long to cover the painted one. */
const FADE_MS = 300;
/** A picture that has not been in view for this long is not shown again. */
const KEEP_MS = 1000;
/** Before the painted glass, which is 24 mm before the mirror's plane. */
const BEFORE_PAINT_M = 0.03;
/** So that nothing of the painted glass, which has fewer corners, shows round it. */
const OVER_PAINT = 1.02;
const CORNERS = 40;

const VERTEX = /* glsl */`
attribute vec2 spot;
attribute vec4 ball;
attribute float mirror;
varying vec3 vPlace;
varying vec2 vSpot;
flat varying vec4 vBall;
flat varying int vMirror;
#include <common>
#include <fog_pars_vertex>
void main() {
  vPlace = position;
  vSpot = spot;
  vBall = ball;
  vMirror = int(mirror + 0.5);
  vec4 mvPosition = viewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */`
uniform sampler2D uPictures;
uniform mat4 uToPicture[COUNT];
uniform float uShown[COUNT];
varying vec3 vPlace;
varying vec2 vSpot;
flat varying vec4 vBall;
flat varying int vMirror;
#include <common>
#include <fog_pars_fragment>
void main() {
  vec3 way = normalize(vPlace - cameraPosition);
  vec3 from = cameraPosition - vBall.xyz;
  float b = dot(from, way);
  vec3 hit = cameraPosition + way * (-b - sqrt(max(0.0, b * b - dot(from, from) + vBall.w * vBall.w)));
  vec3 seen = hit + reflect(way, (hit - vBall.xyz) / vBall.w) * float(${USUAL_DISTANCE_M});
  vec4 place = uToPicture[vMirror] * vec4(seen, 1.0);
  const float EDGE = 0.5 / float(${TILE_PX});
  vec2 uv = clamp(place.xy / max(place.w, 1e-3) * 0.5 + 0.5, EDGE, 1.0 - EDGE);
  vec3 light = texture2D(uPictures, vec2((uv.x + float(vMirror)) / float(COUNT), uv.y)).rgb;
  // A little of the light is lost in the glass, and more where it bends into its rim.
  light *= 0.94 - 0.3 * smoothstep(0.86, 1.0, length(vSpot));
  gl_FragColor = vec4(light, uShown[vMirror]);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export interface RoundMirrorsOptions {
  readonly mirrors: readonly RoundMirror[];
  /** What hides a mirror from the eye. */
  readonly walls: readonly ColliderBox[];
  /** The layers that the pictures show. */
  readonly layerMask: number;
  readonly farM: number;
  /** What the pictures do not show. */
  readonly hidden: readonly Object3D[];
  beforeView(camera: Camera): void;
}

export interface RoundMirrors {
  readonly target: WebGLRenderTarget;
  /**
   * Call once a frame, before `draw`: finds the mirrors that this camera sees. True when there is one, so that a picture
   * is wanted. With `everything` all count as seen, wherever they are.
   */
  look(camera: Camera, nowMs: number, everything: boolean): boolean;
  /** Draws the picture of one of them: the one that is most out of date for its size on the screen. */
  draw(nowMs: number, everything: boolean): void;
  /** Forgets all pictures, for an eye that is somewhere else now. */
  invalidate(): void;
  dispose(): void;
}

interface Glass {
  readonly mirror: RoundMirror;
  readonly at: Vector3;
  readonly normal: Vector3;
  readonly side: Vector3;
  readonly ball: Ball;
  inView: boolean;
  /** How large it looks, by its distance. */
  size: number;
  /** Null while it has no picture that can be shown. */
  drawnAtMs: number | null;
  shownFromMs: number;
}

/** One disc for each mirror, in the places of the world where they hang. */
function discs(glasses: readonly Glass[]): BufferGeometry {
  const position: number[] = [], spot: number[] = [], ball: number[] = [], mirror: number[] = [], index: number[] = [];
  glasses.forEach((glass, i) => {
    const middle = position.length / 3;
    const corner = (across: number, up: number) => {
      const place = glass.at.clone().addScaledVector(glass.normal, BEFORE_PAINT_M)
        .addScaledVector(glass.side, across * glass.mirror.glassM * OVER_PAINT);
      position.push(place.x, place.y + up * glass.mirror.glassM * OVER_PAINT, place.z);
      spot.push(across, up);
      ball.push(...glass.ball.center.toArray(), glass.ball.radiusM);
      mirror.push(i);
    };
    corner(0, 0);
    for (let c = 0; c < CORNERS; c++) {
      corner(Math.cos(c * 2 * Math.PI / CORNERS), Math.sin(c * 2 * Math.PI / CORNERS));
      index.push(middle, middle + 1 + c, middle + 1 + (c + 1) % CORNERS);
    }
  });
  return new BufferGeometry().setIndex(index)
    .setAttribute('position', new Float32BufferAttribute(position, 3))
    .setAttribute('spot', new Float32BufferAttribute(spot, 2))
    .setAttribute('ball', new Float32BufferAttribute(ball, 4))
    .setAttribute('mirror', new Float32BufferAttribute(mirror, 1));
}

export function createRoundMirrors(renderer: RendererPort, scene: Scene, options: RoundMirrorsOptions): RoundMirrors {
  const { mirrors, walls } = options;
  const glasses = mirrors.map((mirror): Glass => {
    const normal = normalOf(mirror);
    return {
      mirror, normal, at: new Vector3(...mirror.at), side: new Vector3(normal.z, 0, -normal.x), ball: ballOf(mirror),
      inView: false, size: 0, drawnAtMs: null, shownFromMs: 0,
    };
  });
  // The finer steps of sRGB in the dark are for the nights.
  const target = new WebGLRenderTarget(TILE_PX * mirrors.length, TILE_PX, {
    colorSpace: SRGBColorSpace, generateMipmaps: true, minFilter: LinearMipmapLinearFilter,
  });
  const camera = new PerspectiveCamera();
  camera.name = 'round-mirror-camera';
  camera.layers.mask = options.layerMask;

  const toPicture = mirrors.map(() => new Matrix4()), shown = mirrors.map(() => 0);
  const material = new ShaderMaterial({
    name: 'RoundMirrors', vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: { COUNT: mirrors.length },
    fog: true, transparent: true, depthWrite: false, uniforms: UniformsUtils.clone(UniformsLib.fog),
  });
  Object.assign(material.uniforms, {
    uPictures: { value: target.texture }, uToPicture: { value: toPicture }, uShown: { value: shown },
  });
  const mesh = new Mesh(discs(glasses), material);
  mesh.name = 'round-mirrors';
  // `look` does it, for each mirror.
  mesh.frustumCulled = false;
  // Before the light under the lamps, which lies over it as over everything else.
  mesh.renderOrder = -3;
  mesh.layers.set(MAIN_VIEW_LAYER);
  mesh.visible = false;
  scene.add(mesh);

  const eye = new Vector3(), frustum = new Frustum(), matrix = new Matrix4(), sphere = new Sphere();
  let chosenAtMs = Number.NEGATIVE_INFINITY;

  /** Whether the glass, or a place just beside it, can be seen past the walls. */
  function comesOut({ at, side, mirror: { glassM } }: Glass): boolean {
    return [0, -0.8 * glassM, 0.8 * glassM, -glassM - LEAD_M, glassM + LEAD_M]
      .some((across) => isOpen(walls, eye.toArray(), at.clone().addScaledVector(side, across).toArray()));
  }

  function isInView(glass: Glass): boolean {
    const away = eye.clone().sub(glass.at), farM = away.length();
    glass.size = glass.mirror.glassM / farM;
    if (!facesEye(glass.mirror, eye.toArray()) || away.dot(glass.normal) < 2 * glass.ball.bulgeM) return false;
    return frustum.intersectsSphere(sphere.set(glass.at, glass.mirror.glassM + LEAD_VIEW * farM)) && comesOut(glass);
  }

  return {
    target,
    look(main, nowMs, everything) {
      eye.setFromMatrixPosition(main.matrixWorld);
      frustum.setFromProjectionMatrix(matrix.copy(main.matrixWorld).invert().premultiply(main.projectionMatrix));
      if (everything || nowMs < chosenAtMs || nowMs - chosenAtMs >= CHOOSE_MS) {
        chosenAtMs = nowMs;
        for (const glass of glasses) glass.inView = everything || isInView(glass);
      }
      mesh.visible = everything;
      glasses.forEach((glass, i) => {
        if (!glass.inView && glass.drawnAtMs !== null && nowMs - glass.drawnAtMs > KEEP_MS) glass.drawnAtMs = null;
        shown[i] = glass.drawnAtMs === null ? 0 : Math.max(0, Math.min(1, (nowMs - glass.shownFromMs) / FADE_MS));
        if (shown[i]! > 0 && frustum.intersectsSphere(sphere.set(glass.at, glass.mirror.glassM))) mesh.visible = true;
      });
      return glasses.some(({ inView }) => inView);
    },
    draw(nowMs, everything) {
      let next: Glass | null = null, most = -1;
      for (const glass of glasses) {
        if (!glass.inView) continue;
        const urgency = glass.size * (glass.drawnAtMs === null ? 1e6 : nowMs - glass.drawnAtMs);
        if (urgency > most) { most = urgency; next = glass; }
      }
      if (!next) return;
      const { mirror, at, normal } = next, tile = glasses.indexOf(next);
      const from = everything ? at.clone().addScaledVector(normal, USUAL_DISTANCE_M) : eye;
      if (!aimRoundMirror(camera, mirror, from, options.farM)) return;
      const wasVisible = options.hidden.map((object) => object.visible);
      for (const object of options.hidden) object.visible = false;
      try {
        options.beforeView(camera);
        const part = [tile * TILE_PX, 0, TILE_PX, TILE_PX] as const;
        renderAuxiliaryPass(renderer, {
          scene, camera, target, viewport: part, scissor: part, scissorTest: true, layerMask: options.layerMask,
        });
      } finally {
        options.hidden.forEach((object, i) => { object.visible = wasVisible[i]!; });
      }
      toPicture[tile]!.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      if (next.drawnAtMs === null) next.shownFromMs = nowMs;
      next.drawnAtMs = nowMs;
    },
    invalidate() {
      for (const glass of glasses) { glass.inView = false; glass.drawnAtMs = null; }
      chosenAtMs = Number.NEGATIVE_INFINITY;
    },
    dispose() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      material.dispose();
      target.dispose();
    },
  };
}
