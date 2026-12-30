import {
  Box3, Color, CustomBlending, Group, HemisphereLight, Light, Line, LineSegments, Matrix4, Mesh, MeshBasicMaterial,
  OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Quaternion, Scene,
  ShaderMaterial, SRGBColorSpace, Vector3, WebGLRenderTarget, type Camera, type Object3D,
} from 'three';
import type { VehicleProfile } from '../contracts';
import type { SceneAssets } from '../runtime-types';
import { renderAuxiliaryPass, type RendererPort } from './auxiliary';
import type { GraphicsQuality } from './graphics-settings';
import { createStillParts } from './still-parts';
import {
  GROUND_LAYER_M, SHARE_GLSL, SURROUND_REACH_M, SURROUND_SIDES, surroundArea, surroundJoins, surroundMounts, type GroundArea,
} from './surround-camera';

/*
 * Draws the 360° picture (#165) from five smaller ones and a picture of the learner's own car:
 * - the ground from straight above, up to GROUND_LAYER_M, so that every line on it is in its true place;
 * - what stands on it from four low cameras, which makes it lean away as on a real car. They look straight down
 *   through an off-centre frustum, so their pictures are laid out over the ground already.
 * Each is drawn less often than the picture is shown. It is put where the ground now lies under the moving car.
 */

export interface SurroundOptions {
  readonly quality: GraphicsQuality;
  readonly layerMask: number;
  /** Holds the lines of the path estimate in the scene. The picture lays them on the ground, over all but the car. */
  readonly path: Group;
  /** Called before the scene is drawn, with a camera in the middle of the car: all pictures get the light of that place. */
  readonly beforeView: (camera: Camera) => void;
  /** How much the dark is lifted there: 1 for not at all. */
  readonly nightGain: (camera: Camera) => number;
  /** What never moves during the drive (`ViewOptions.still`). */
  readonly still: readonly Object3D[];
}

export interface SurroundPicture {
  /** The whole picture: it fills any square viewport. */
  readonly scene: Scene;
  /** What a drive draws into. The picture of the car itself is not among them, as it is done when the drive starts. */
  readonly targets: readonly WebGLRenderTarget[];
  /** One of the groups is due to be drawn again this long after the one before. */
  readonly intervalMs: number;
  /** Lays the pictures under the car's ground frame (`wheelGround`), and draws the next group of them if it is due. */
  draw(ground: Matrix4, due: boolean): void;
  /** Makes the next `draw` draw all of them. */
  invalidate(): void;
  /** Shows the path estimate or not, for a picture this wide; in thick lines if it is wide, or will be made smaller. */
  showPath(shown: boolean, widthPx: number, thick?: boolean): void;
  dispose(): void;
}

/** One group is drawn at a time: the ground costs about as much as two cameras. */
const TURNS = [['ground'], ['front', 'rear'], ['left', 'right']] as const;
type Part = typeof TURNS[number][number];
const PARTS = ['ground', ...SURROUND_SIDES] as const satisfies readonly Part[];

const QUALITY = {
  /** 45 turns a second, so each part 15 times: three frames in four have one at 60 Hz (#217). */
  high: { pxPerM: 24, samples: 2, intervalMs: 1000 / 45 },
  /** Seldom enough to cost no more than the single picture of before. The ground still moves with every frame. */
  low: { pxPerM: 16, samples: 0, intervalMs: 1000 / 20 },
} as const;
/** Every picture shows this much more on each side, for the way the car goes until it is drawn again: at 25 km/h. */
const MARGIN_M = 0.6;
const NEAR_M = 0.01, BELOW_M = 6;
/** Up part of the car's own up direction on level ground: upright faces 6 m high show 3 cm of their sides at most. */
const LEVEL = 0.99999;
/** The picture of the car: half its size on the ground, and how sharp it is. */
const CAR_HALF_M = { x: 1.2, z: 2.6 }, CAR_PX_PER_M = 100;
const CAR_LIGHT = 3.6;
/** From this width on, the lines of the path are drawn thicker. */
const THICK_LINES_FROM_PX = 480;

const LOOK_DOWN = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
const ONE = new Vector3(1, 1, 1);

const VERTEX = `
uniform mat4 places[5];
varying vec2 vAt;
varying vec4 vSpots[5];
void main() {
  vAt = vec2(position.x, -position.y) * ${SURROUND_REACH_M.toFixed(1)};
  for (int i = 0; i < 5; i++) vSpots[i] = places[i] * vec4(vAt.x, ${GROUND_LAYER_M.toFixed(3)}, vAt.y, 1.0);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAGMENT = `
uniform sampler2D pictures[5];
uniform vec3 joins;
uniform float gain;
varying vec2 vAt;
varying vec4 vSpots[5];
${SHARE_GLSL}
#define SEEN(i) texture2D(pictures[i], vSpots[i].xy / vSpots[i].w * 0.5 + 0.5)
void main() {
  vec3 light = SEEN(0).rgb;
  float share = lengthwise(vAt, joins);
  vec4 upright = vec4(0.0);
  if (share > 0.0) upright += share * (vAt.y < 0.0 ? SEEN(1) : SEEN(2));
  if (share < 1.0) upright += (1.0 - share) * (vAt.x < 0.0 ? SEEN(3) : SEEN(4));
  light = light * (1.0 - upright.a) + upright.rgb;
  gl_FragColor = vec4(light * gain / (1.0 + light * (gain - 1.0)), 1.0);
  #include <colorspace_fragment>
}`;

interface Picture {
  readonly camera: PerspectiveCamera | OrthographicCamera;
  /** All that can show in it, in the ground frame. */
  readonly space: Box3;
  readonly target: WebGLRenderTarget;
  /** Where the camera sits in the ground frame. */
  readonly mount: Matrix4;
  /** From the world to the picture, as it was last drawn. */
  readonly fromWorld: Matrix4;
}

function withHidden(nodes: readonly Object3D[], draw: () => void): void {
  const hidden = nodes.filter((node) => node.visible);
  for (const node of hidden) node.visible = false;
  try {
    draw();
  } finally {
    for (const node of hidden) node.visible = true;
  }
}

/**
 * Without these meshes, but not without their children. `visible` would hide those too, and it is the switch of the
 * lamps besides.
 */
function without(meshes: readonly Mesh[], draw: () => void): void {
  const masks = meshes.map(({ layers }) => layers.mask);
  for (const { layers } of meshes) layers.mask = 0;
  try {
    draw();
  } finally {
    meshes.forEach(({ layers }, i) => { layers.mask = masks[i]!; });
  }
}

const holds = (node: Object3D, other: Object3D): boolean => {
  for (let n: Object3D | null = other; n; n = n.parent) if (n === node) return true;
  return false;
};

export function createSurroundPicture(
  renderer: RendererPort, scene: Scene, assets: SceneAssets, profile: VehicleProfile, options: SurroundOptions,
): SurroundPicture {
  const { pxPerM, samples, intervalMs } = QUALITY[options.quality];
  const joins = surroundJoins(profile);
  const mounts = surroundMounts(profile, assets.anchors.mirrors.right.positionM);
  const vehicle = assets.vehicle;

  function targetFor({ x, z }: GroundArea): WebGLRenderTarget {
    return new WebGLRenderTarget(Math.round((x[1] - x[0]) * pxPerM), Math.round((z[1] - z[0]) * pxPerM), {
      // Finer steps in the dark, for the night gain.
      samples, colorSpace: SRGBColorSpace, generateMipmaps: false,
    });
  }
  function picture(part: Part): Picture {
    const reach = [-SURROUND_REACH_M, SURROUND_REACH_M] as const;
    const area = part === 'ground' ? { x: reach, z: reach } : surroundArea(part, joins);
    const seen: GroundArea = {
      x: [area.x[0] - MARGIN_M, area.x[1] + MARGIN_M], z: [area.z[0] - MARGIN_M, area.z[1] + MARGIN_M],
    };
    const [x, y, z] = part === 'ground' ? [0, 1, 0] : mounts[part];
    const overLayer = y - GROUND_LAYER_M;
    // Up in the picture is ahead, and ahead is -z.
    const edges = [seen.x[0] - x, seen.x[1] - x, z - seen.z[0], z - seen.z[1]] as const;
    let camera: PerspectiveCamera | OrthographicCamera;
    if (part === 'ground') {
      camera = new OrthographicCamera(...edges, overLayer, overLayer + BELOW_M);
    } else {
      camera = new PerspectiveCamera();
      const k = NEAR_M / overLayer;
      // `updateProjectionMatrix` would undo this. Nothing calls it.
      camera.projectionMatrix.makePerspective(
        edges[0] * k, edges[1] * k, edges[2] * k, edges[3] * k, NEAR_M, overLayer, camera.coordinateSystem);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
    camera.name = `overhead-${part}-camera`;
    camera.matrixAutoUpdate = false;
    return {
      camera, target: targetFor(seen), fromWorld: new Matrix4(),
      space: new Box3(
        new Vector3(seen.x[0], part === 'ground' ? GROUND_LAYER_M - BELOW_M : GROUND_LAYER_M, seen.z[0]),
        new Vector3(seen.x[1], part === 'ground' ? GROUND_LAYER_M : y, seen.z[1]),
      ),
      mount: new Matrix4().compose(new Vector3(x, y, z), LOOK_DOWN, ONE),
    };
  }
  const pictures = Object.fromEntries(PARTS.map((part) => [part, picture(part)])) as Record<Part, Picture>;

  const material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: {
      pictures: { value: PARTS.map((part) => pictures[part].target.texture) },
      places: { value: PARTS.map(() => new Matrix4()) },
      joins: { value: new Vector3(joins.sideM, joins.frontM, joins.rearM) },
      gain: { value: 1 },
    },
    depthTest: false,
    depthWrite: false,
  });
  const face = new Mesh(new PlaneGeometry(2, 2), material);
  face.name = 'overhead-composite-surface';
  face.frustumCulled = false;

  const carTarget = new WebGLRenderTarget(2 * CAR_HALF_M.x * CAR_PX_PER_M, 2 * CAR_HALF_M.z * CAR_PX_PER_M, {
    samples: 4, colorSpace: SRGBColorSpace, generateMipmaps: false,
  });
  const carMaterial = new MeshBasicMaterial({
    map: carTarget.texture, transparent: true, depthTest: false, depthWrite: false,
    // Its colours are multiplied by its alpha already.
    blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
  });
  const car = new Mesh(new PlaneGeometry(2 * CAR_HALF_M.x / SURROUND_REACH_M, 2 * CAR_HALF_M.z / SURROUND_REACH_M), carMaterial);
  car.name = 'overhead-own-car';
  car.renderOrder = 2;

  // The same lines as in the scene, laid flat from the world onto the picture; three times, a pixel apart, for thick ones.
  const strokes = ([[0, 0], [1, 0], [0, 1]] as const).map(([right, up]) => {
    const group = new Group();
    group.matrixAutoUpdate = false;
    for (const drawn of options.path.children as (Line | LineSegments)[]) {
      const line = new (drawn instanceof LineSegments ? LineSegments : Line)(drawn.geometry, drawn.material);
      line.frustumCulled = false;
      line.renderOrder = 1;
      group.add(line);
    }
    group.visible = false;
    return { group, right, up };
  });

  const composite = new Scene();
  composite.add(face, car, ...strokes.map(({ group }) => group));

  let carDrawn = false;
  /** Once, while the drive loads: from above, in even light, all lamps and wipers at rest. */
  function drawCar() {
    const camera = new OrthographicCamera(-CAR_HALF_M.x, CAR_HALF_M.x, CAR_HALF_M.z, -CAR_HALF_M.z, 0, 8);
    camera.name = 'overhead-car-camera';
    camera.position.set(0, 4, 0).applyQuaternion(vehicle.quaternion).add(vehicle.position);
    camera.quaternion.copy(vehicle.quaternion).multiply(LOOK_DOWN);
    camera.updateMatrixWorld(true);
    options.beforeView(camera);
    const lights: Light[] = [];
    scene.traverse((node) => { if (node instanceof Light) lights.push(node); });
    const sky = lights.find((light): light is HemisphereLight => light instanceof HemisphereLight);
    const were = lights.map(({ intensity }) => intensity);
    const skyColor = sky?.color.clone(), groundColor = sky?.groundColor.clone();
    if (sky) {
      for (const light of lights) light.intensity = light === sky ? CAR_LIGHT : 0;
      sky.color.set(0xffffff);
      sky.groundColor.set(0x808080);
    }
    try {
      withHidden(scene.children.filter((node) => !(node instanceof Light) && !holds(node, vehicle)), () => {
        onNothing(() => {
          renderAuxiliaryPass(renderer, {
            scene, camera, target: carTarget, viewport: [0, 0, carTarget.width, carTarget.height],
            scissor: null, scissorTest: false, layerMask: options.layerMask,
          });
        });
      });
    } finally {
      lights.forEach((light, i) => { light.intensity = were[i]!; });
      if (sky) { sky.color.copy(skyColor!); sky.groundColor.copy(groundColor!); }
    }
    carDrawn = true;
  }

  const clear = new Color();
  /** Leaves what `draw` does not cover see-through. */
  function onNothing(draw: () => void) {
    const { background } = scene;
    const alpha = renderer.getClearAlpha();
    renderer.getClearColor(clear);
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    try {
      draw();
    } finally {
      scene.background = background;
      renderer.setClearColor(clear, alpha);
    }
  }

  // Made while the drive loads, not when the camera is first switched on.
  const still = createStillParts(options.still);
  const space = new Box3();
  function drawPart(part: Part, ground: Matrix4) {
    const { camera, target, mount, fromWorld } = pictures[part];
    camera.matrix.multiplyMatrices(ground, mount);
    camera.updateMatrixWorld(true);
    fromWorld.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    space.copy(pictures[part].space).applyMatrix4(ground);
    const straightDown = part === 'ground' && ground.elements[5]! > LEVEL;
    without(still.outside(space, straightDown), () => {
      renderAuxiliaryPass(renderer, {
        scene, camera, target, viewport: [0, 0, target.width, target.height],
        scissor: null, scissorTest: false, layerMask: options.layerMask,
      });
    });
  }

  /** Never drawn with: it says where the light is asked for. */
  const middle = new OrthographicCamera();
  middle.name = 'overhead-middle';
  let turn = 0;
  /** None of the pictures can be shown: they are old, or were never drawn. */
  let stale = true;
  const toPicture = new Matrix4().set(
    1 / SURROUND_REACH_M, 0, 0, 0, 0, 0, -1 / SURROUND_REACH_M, 0, 0, 0, 0, 0, 0, 0, 0, 1);
  const flat = new Matrix4(), shift = new Matrix4();
  let strokePx = 0;

  return {
    scene: composite,
    targets: PARTS.map((part) => pictures[part].target),
    intervalMs,
    draw(ground, due) {
      if (!carDrawn) drawCar();
      if (due || stale) {
        const parts = stale ? TURNS.flat() : TURNS[turn]!;
        turn = (turn + 1) % TURNS.length;
        stale = false;
        middle.position.copy(vehicle.position);
        middle.updateMatrixWorld(true);
        options.beforeView(middle);
        material.uniforms.gain!.value = options.nightGain(middle);
        // The car's lamps go on lighting the road.
        withHidden([...vehicle.children.filter((node) => !(node instanceof Light)), options.path], () => {
          for (const part of parts) {
            if (part === 'ground') drawPart(part, ground);
            else onNothing(() => { drawPart(part, ground); });
          }
        });
      }
      const places = material.uniforms.places!.value as Matrix4[];
      PARTS.forEach((part, i) => places[i]!.multiplyMatrices(pictures[part].fromWorld, ground));
      flat.copy(ground).invert().premultiply(toPicture);
      for (const { group, right, up } of strokes) {
        group.matrix.multiplyMatrices(shift.makeTranslation(right * strokePx, up * strokePx, 0), flat);
        group.matrixWorldNeedsUpdate = true;
      }
    },
    invalidate() { stale = true; },
    showPath(shown, widthPx, thick = widthPx >= THICK_LINES_FROM_PX) {
      strokePx = widthPx > 0 ? 2 / widthPx : 0;
      strokes.forEach(({ group }, i) => { group.visible = shown && (i === 0 || thick); });
    },
    dispose() {
      for (const part of PARTS) pictures[part].target.dispose();
      carTarget.dispose();
      material.dispose();
      carMaterial.dispose();
      face.geometry.dispose();
      car.geometry.dispose();
      composite.clear();
    },
  };
}
