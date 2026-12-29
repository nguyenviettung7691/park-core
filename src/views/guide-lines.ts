import { BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Mesh, ShaderMaterial } from 'three';
import type { VehicleProfile } from '../contracts';
import { distanceGuides, type PathGuides, type Spot } from './reversing-camera';

/**
 * The lines over the reversing camera's picture on the camera screen (#201): the same as `picture-frames.ts` draws
 * over the card, but in the scene, where the page cannot draw. All of them are one ribbon, so one draw call.
 */
export interface GuideLines {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  /** Puts the two bending lines where the car will go. */
  path(guides: PathGuides): void;
  dispose(): void;
}

const ZONE_COLORS = { red: '#ff4d4d', yellow: '#ffd23f', green: '#4be07b' } as const;
/** The places in one line, at most: the path estimate has fewer. */
const MOST_SPOTS = 64;

const VERTEX = `
attribute vec3 tint;
attribute vec2 place;
varying vec3 vTint;
varying vec2 vPlace;
void main() {
  vTint = tint;
  vPlace = place;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// `vPlace` is where on the line: across from -1 to 1, and along in half widths, or below 0 for a line without gaps.
// A dark edge makes it stand out from a bright and from a dark ground.
const FRAGMENT = `
varying vec3 vTint;
varying vec2 vPlace;
void main() {
  if (vPlace.y >= 0.0 && fract(vPlace.y / 5.0) > 0.6) discard;
  float core = 1.0 - smoothstep(0.52, 0.66, abs(vPlace.x));
  float inside = 1.0 - smoothstep(0.84, 1.0, abs(vPlace.x));
  gl_FragColor = vec4(vTint * core, mix(0.65, 1.0, core) * inside);
  #include <colorspace_fragment>
}`;

export function createGuideLines(
  profile: VehicleProfile, picture: { readonly width: number; readonly height: number; readonly widthPx: number },
): GuideLines {
  const guides = distanceGuides(profile);
  // Two places more for each line: see `add`.
  const most = guides.reduce((sum, { line }) => sum + line.length + 2, 0) + 2 * (MOST_SPOTS + 2);
  const attribute = (size: number) => new BufferAttribute(new Float32Array(2 * most * size), size).setUsage(DynamicDrawUsage);
  const position = attribute(3), tint = attribute(3), place = attribute(2);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', position).setAttribute('tint', tint).setAttribute('place', place);
  geometry.setIndex(Array.from({ length: most - 1 }, (_, i) => 2 * i)
    .flatMap((i) => [i, i + 1, i + 2, i + 1, i + 3, i + 2]));
  const half = picture.widthPx / 2;
  /** Places along the ribbon so far, with a corner on either side of each. */
  let used = 0;

  /** Its ends come twice, the outer ones without any width, so that nothing shows between two lines. */
  function add(line: readonly Spot[], color: Color, dashed: boolean) {
    const at = line.slice(0, MOST_SPOTS).map(([x, y]) => [x * picture.width, y * picture.height] as const);
    if (at.length < 2) return;
    let along = 0;
    const put = ([x, y]: readonly [number, number], [outX, outY]: readonly [number, number]) => {
      for (const side of [-1, 1]) {
        const corner = 2 * used + (side + 1) / 2;
        position.setXYZ(corner,
          2 * (x + side * outX) / picture.width - 1, 1 - 2 * (y + side * outY) / picture.height, 0);
        tint.setXYZ(corner, color.r, color.g, color.b);
        place.setXY(corner, side, dashed ? along / half : -1);
      }
      used++;
    };
    const across = (a: readonly [number, number], b: readonly [number, number]) => {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(a[1] - b[1]) / length, (b[0] - a[0]) / length] as const;
    };
    at.forEach((spot, i) => {
      const before = at[i - 1], after = at[i + 1];
      const [ax, ay] = before ? across(before, spot) : across(spot, after!);
      const [bx, by] = after ? across(spot, after) : [ax, ay];
      if (before) along += Math.hypot(spot[0] - before[0], spot[1] - before[1]);
      // The corner of a bend reaches further out than its two sides, but not without end.
      const length = Math.hypot(ax + bx, ay + by) || 1;
      const x = (ax + bx) / length, y = (ay + by) / length;
      const reach = half / Math.max(0.5, x * ax + y * ay);
      if (!before) put(spot, [0, 0]);
      put(spot, [x * reach, y * reach]);
      if (!after) put(spot, [0, 0]);
    });
  }
  const finish = () => { geometry.setDrawRange(0, 6 * (used - 1)); };

  for (const { zone, line } of guides) add(line, new Color(ZONE_COLORS[zone]), false);
  const fixed = used, white = new Color('#fff');
  finish();
  const material = new ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthTest: false, depthWrite: false, side: DoubleSide,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return {
    mesh,
    path({ left, right }) {
      used = fixed;
      add(left, white, true);
      add(right, white, true);
      finish();
      for (const changed of [position, tint, place]) changed.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
