import {
  Mesh, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, SRGBColorSpace, Vector2, WebGLRenderTarget,
} from 'three';
import { bentHalfSize, flatHalfSize, type Lens } from './lens';

/** A picture through a wide lens: draw the scene with `camera` into `target`, then `scene` onto the screen. */
export interface LensPicture {
  readonly camera: PerspectiveCamera;
  readonly target: WebGLRenderTarget;
  /** One flat face with the bent picture, which fills any viewport. */
  readonly scene: Scene;
  /** 1 leaves the light as it is; more lifts what is dark and keeps white white. */
  setGain(gain: number): void;
  dispose(): void;
}

export interface LensPictureOptions {
  /** Width of the flat picture. */
  readonly widthPx: number;
  /** Samples per pixel for smooth edges; 0 for none. */
  readonly samples: number;
  /** Left and right swapped, as in a mirror. */
  readonly mirrored: boolean;
  readonly nearM: number;
  readonly farM: number;
}

const VERTEX = `
varying vec2 vSpot;
void main() {
  vSpot = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// The inverse of `bentSpot`: from a spot in the picture to the ray, and to where the flat picture has it.
const FRAGMENT = `
uniform sampler2D flatPicture;
uniform vec2 bentHalf;
uniform vec2 flatHalf;
uniform float straightness;
uniform float gain;
varying vec2 vSpot;
void main() {
  vec2 spot = vSpot * bentHalf;
  float radius = max(length(spot), 1e-5);
  vec2 ray = spot * (tan(atan(straightness * radius) / straightness) / radius);
  vec3 light = texture2D(flatPicture, 0.5 + 0.5 * ray / flatHalf).rgb;
  gl_FragColor = vec4(light * gain / (1.0 + light * (gain - 1.0)), 1.0);
  #include <colorspace_fragment>
}`;

export function createLensPicture(lens: Lens, options: LensPictureOptions): LensPicture {
  const flat = flatHalfSize(lens);
  const bent = bentHalfSize(lens);
  const target = new WebGLRenderTarget(options.widthPx, Math.round(options.widthPx / lens.aspect), {
    samples: options.samples,
    // Finer steps in the dark, for `gain`.
    colorSpace: SRGBColorSpace,
    generateMipmaps: false,
  });
  const camera = new PerspectiveCamera(
    2 * Math.atan(flat[1]) * 180 / Math.PI, flat[0] / flat[1], options.nearM, options.farM);
  const material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      flatPicture: { value: target.texture },
      bentHalf: { value: new Vector2(options.mirrored ? -bent[0] : bent[0], bent[1]) },
      flatHalf: { value: new Vector2(...flat) },
      straightness: { value: lens.straightness },
      gain: { value: 1 },
    },
    depthTest: false,
    depthWrite: false,
  });
  const face = new Mesh(new PlaneGeometry(2, 2), material);
  face.frustumCulled = false;
  const scene = new Scene();
  scene.add(face);
  return {
    camera, target, scene,
    setGain(gain) { material.uniforms.gain!.value = gain; },
    dispose() {
      target.dispose();
      material.dispose();
      face.geometry.dispose();
    },
  };
}
