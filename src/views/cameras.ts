import {
  BufferAttribute,
  BufferGeometry,
  type Camera,
  DynamicDrawUsage,
  EdgesGeometry,
  Group,
  Line,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderTarget,
} from 'three';
import type { CameraMode, Vec3Data, VehicleProfile, VehicleTelemetry } from '../contracts';
import type { ColliderBox, RenderFrame, SceneAssets } from '../runtime-types';
import type { GraphicsQuality, GraphicsSettings } from './graphics-settings';
import { MAIN_VIEW_LAYER, MIRROR_EXCLUDED_LAYER, OVERHEAD_EXCLUDED_LAYER } from '../runtime-types';
import { bottomSurfaceY, rayOrientedBoxDistance, toBoxWorld } from '../world/oriented-box';
import { sampleTrajectory, trajectoryLines, type TrajectorySample } from './trajectory';
import { renderAuxiliaryPass, without, type RendererPort } from './auxiliary';
import { DRIVER_CAMERA, mirrorCamera, REVERSING_CAMERA } from './car-cameras';
import { createDashScreen, SCREEN_SHOWS, screenShows, type ShownPicture } from './dash-screen';
import { canShow, plainParts } from './in-picture';
import { CAMERA_SCREEN_PX, getPictureLayout, type PictureRect } from './layout';
import { createLensPicture } from './lens-picture';
import type { PictureFrames } from './picture-frames';
import { createPictureTimetable } from './picture-timetable';
import { pathGuides, placeReversingCamera, REVERSING_LENS, type PathGuides } from './reversing-camera';
import { applyMirrorCamera, type MirrorGlass } from './mirror-optics';
import type { MirrorOffsets } from './mirror-adjust';
import { headEyeLocal, LOOK_LEFT_LIMIT_RAD, LOOK_RIGHT_LIMIT_RAD, ZERO_SEAT, type SeatOffset } from './head-pose';
import type { LookPose } from './look';
import type { ScreenArt } from './screen-art';
import { createRoundMirrors } from './round-mirrors';
import type { RoundMirror } from '../world/maps/layout';
import { wheelGround } from './surround-camera';
import { createSurroundPicture } from './surround-picture';

/**
 * A mirror of the car. While it stands or creeps, most of what a mirror shows stands still or moves slowly too. From
 * outside a mirror is a few pixels wide (#228).
 */
const MIRROR_INTERVAL_MS = { driving: 1000 / 15, slow: 1000 / 10, outside: 1000 / 2 };
const SLOW_BELOW_MPS = 5 / 3.6;
const REVERSING_INTERVAL_MS = 1000 / 20;
/** A round mirror of the map: small on the screen, and only the traffic in it moves on between two drawings. */
const ROUND_INTERVAL_MS: Readonly<Record<GraphicsQuality, number>> = { high: 100, low: 200 };
/** Of the camera screen in the car where the pictures on it lift the dark, against 1 everywhere else. */
const SCREEN_NIGHT_LIGHT = 0.6;
export const CAMERA_COLLISION_MARGIN_M = 0.2;
const CHASE_RESTORE_SECONDS = 0.4;
const CHASE_OFFSET_LOCAL = new Vector3(0, 2.5, 5);
export const LOOK_DOWN_LIMIT_RAD = 45 * Math.PI / 180;
export const LOOK_UP_LIMIT_RAD = 35 * Math.PI / 180;
const VIEW_LAYERS = (1 << 0) | (1 << MIRROR_EXCLUDED_LAYER) | (1 << OVERHEAD_EXCLUDED_LAYER);
const MIRROR_LAYERS = VIEW_LAYERS & ~(1 << MIRROR_EXCLUDED_LAYER);
const OVERHEAD_LAYERS = VIEW_LAYERS & ~(1 << OVERHEAD_EXCLUDED_LAYER);
// Long side of each mirror target at high quality; the short side follows the glass aspect.
const MIRROR_TARGET_LONG_PX = { rear: 512, left: 256, right: 256 } as const;
const MIRROR_FAR_M = 100;
const MIRROR_HIGHLIGHT_MARGIN_M = 0.005;
const LOCAL_UP = new Vector3(0, 1, 0);
const LOCAL_RIGHT = new Vector3(1, 0, 0);
const MIRROR_IDS = ['rear', 'left', 'right'] as const;
type MirrorId = typeof MIRROR_IDS[number];
/** The small pictures, which take turns: `picture-timetable.ts` says which of them a frame draws. */
type PictureId = MirrorId | 'reversing' | 'overhead' | 'round';
/** The path estimate for the lines over the reversing picture takes as long as a small picture, so it has a turn too. */
type TurnId = PictureId | 'path';

export interface ViewOptions {
  /**
   * Called before each scene pass (mirrors, main view, reversing camera) with that pass's camera. The 360° camera
   * calls it once for the passes it draws in a row, with an orthographic camera in the middle of the car.
   */
  readonly beforeView?: (camera: Camera) => void;
  /** How much a camera picture lifts the dark where this camera is now (1 for not at all). */
  readonly nightGain?: (camera: Camera) => number;
  /** Draws the border, the name and the guide lines of the pictures over the main view, which show from outside. */
  readonly frames?: PictureFrames;
  /** The map's round mirrors, to show what they reflect, and what hides them. Without it they keep their painted glass. */
  readonly roundMirrors?: { readonly mirrors: readonly RoundMirror[]; readonly walls: readonly ColliderBox[] };
  /** The words on the camera screen in the car. */
  readonly screenArt?: ScreenArt;
  /**
   * What never moves, turns or changes its shape during the drive: the map, its props, the light under its lamps. The
   * 360° camera draws of it only what can show in a picture.
   */
  readonly still?: readonly Object3D[];
}

export interface ViewSystem {
  render(frame: RenderFrame, nowMs: number): void;
  /** Draws a frame with every picture in it, switched on or not, so that none has its first draw mid-drive (#171). */
  renderEverything(frame: RenderFrame, nowMs: number): void;
  /** Sets the glance/look pose; yaw is positive to the left and is clamped to the look limits. */
  setLookPose(pose: LookPose): void;
  /** Moves the driver's seat from its nominal position (clamped by the head clearance box). */
  setSeatOffset(seat: SeatOffset): void;
  /** Makes the next render capture all three mirrors, whichever is due. */
  invalidateMirrors(): void;
  /** Makes the next render draw every small picture anew and whole, for a car that was put somewhere else. */
  invalidatePictures(): void;
  /** Current vehicle-local eye point after seat, head lean and clearance clamp. */
  driverEyeLocal(): Vec3Data;
  setCamera(mode: CameraMode): void;
  /** The main view camera for the current mode (driver or chase). */
  mainCamera(): Camera;
  /** Every picture that a drive draws into once it has loaded, apart from the canvas. */
  pictureTargets(): readonly WebGLRenderTarget[];
  setOverhead(enabled: boolean): void;
  /** Lets the reversing camera come on; it shows only while the gear is in R. */
  setReversingCamera(enabled: boolean): void;
  setTrajectory(enabled: boolean): void;
  setFov(degrees: number): void;
  /** Tilts each mirror glass from its default aim (the reflection follows). */
  setMirrorOffsets(offsets: MirrorOffsets): void;
  /** Outlines the glass being adjusted, or none. */
  setMirrorHighlight(id: MirrorId | null): void;
  resize(widthCss: number, heightCss: number, pixelRatio: number): void;
  dispose(): void;
}

interface DynamicLine {
  readonly line: Line | LineSegments;
  update(points: readonly Vec3Data[]): void;
}

function createLine(
  name: string,
  material: LineBasicMaterial,
  segmented: boolean,
  maxVertices: number,
): DynamicLine {
  const geometry = new BufferGeometry();
  const positions = new Float32Array(maxVertices * 3);
  const attribute = new BufferAttribute(positions, 3);
  attribute.setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', attribute);
  const line = segmented ? new LineSegments(geometry, material) : new Line(geometry, material);
  line.name = name;
  line.frustumCulled = false;
  return {
    line,
    update(points) {
      const count = Math.min(points.length, maxVertices);
      for (let i = 0; i < count; i++) {
        const point = points[i];
        if (!point) continue;
        positions[i * 3] = point[0];
        positions[i * 3 + 1] = point[1];
        positions[i * 3 + 2] = point[2];
      }
      attribute.needsUpdate = true;
      geometry.setDrawRange(0, count);
    },
  };
}

function rayBoxDistance(
  origin: Vector3,
  direction: Vector3,
  maxDistance: number,
  box: ColliderBox,
): number | null {
  return rayOrientedBoxDistance(
    [origin.x, origin.y, origin.z], [direction.x, direction.y, direction.z], maxDistance, box);
}

/** Lowest and highest world y over the box's eight corners. */
function heightRangeY(box: ColliderBox): readonly [number, number] {
  const [hx, hy, hz] = box.halfExtentsM;
  let lowest = Infinity, highest = -Infinity;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const y = toBoxWorld(box, [sx * hx, sy * hy, sz * hz])[1];
    lowest = Math.min(lowest, y);
    highest = Math.max(highest, y);
  }
  return [lowest, highest];
}

/**
 * How far above the car's centre a ground box beside it (one not over or under the car) must be hit
 * to block the chase arm: a ramp climbing away over the car's level blocks it, a deck or ramp at the
 * car's own level never does.
 */
const CHASE_GROUND_CLEARANCE_M = 0.5;

/** A box the chase arm must not pass through, counted only where the arm meets it above `minHitY`. */
export interface ChaseOccluder {
  readonly box: ColliderBox;
  readonly minHitY: number;
}

/**
 * What the chase camera arm must not pass through: every solid, plus the floors above the car (a
 * slab overhead). Ground boxes under the car never occlude. A ground box that does not cover the
 * car's plan position occludes where the arm meets it more than CHASE_GROUND_CLEARANCE_M above the
 * car: all of it when it lies wholly above the car, only the part that climbs above it otherwise (a
 * ramp rising over the car past its foot), never when none of it reaches that high.
 */
export function chaseOccluders(
  boxes: readonly ColliderBox[], car: Vec3Data,
): readonly ChaseOccluder[] {
  const result: ChaseOccluder[] = [];
  for (const box of boxes) {
    if (box.kind !== 'ground') {
      result.push({ box, minHitY: -Infinity });
      continue;
    }
    const bottom = bottomSurfaceY(box, car[0], car[2]);
    if (bottom !== null) {
      if (bottom > car[1]) result.push({ box, minHitY: -Infinity });
      continue;
    }
    const [lowest, highest] = heightRangeY(box);
    if (lowest > car[1]) result.push({ box, minHitY: -Infinity });
    else if (highest > car[1] + CHASE_GROUND_CLEARANCE_M) {
      result.push({ box, minHitY: car[1] + CHASE_GROUND_CLEARANCE_M });
    }
  }
  return result;
}

const chaseLook = new Quaternion();

/** Writes to `out` the whole chase arm, from the car's centre to the camera, for a car and a look. */
export function chaseOffset(
  out: Vector3, vehicleRotation: Quaternion, lookYawRad: number, lookPitchRad: number,
): Vector3 {
  return out.copy(CHASE_OFFSET_LOCAL)
    .applyQuaternion(chaseLook.setFromAxisAngle(LOCAL_UP, lookYawRad))
    .applyQuaternion(chaseLook.setFromAxisAngle(LOCAL_RIGHT, lookPitchRad))
    .applyQuaternion(vehicleRotation);
}

/** Distance along the chase arm from `target` to `desired` to the first occluder, or null. */
export function chaseArmHitM(
  boxes: readonly ColliderBox[], target: Vec3Data, desired: Vec3Data,
): number | null {
  return closestChaseHit(new Vector3(...target), new Vector3(...desired), boxes);
}

function closestChaseHit(
  target: Vector3,
  desired: Vector3,
  boxes: readonly ColliderBox[],
): number | null {
  const arm = desired.clone().sub(target);
  const armLength = arm.length();
  if (armLength === 0) return null;
  const direction = arm.multiplyScalar(1 / armLength);
  const right = new Vector3(direction.z, 0, -direction.x);
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
  else right.normalize();
  const up = new Vector3().crossVectors(direction, right).normalize();
  const occluders = chaseOccluders(boxes, [target.x, target.y, target.z]);
  const offsets = [
    new Vector3(),
    right.clone().multiplyScalar(0.15),
    right.clone().multiplyScalar(-0.15),
    up.clone().multiplyScalar(0.15),
    up.clone().multiplyScalar(-0.15),
  ];
  let closest = Infinity;
  for (const offset of offsets) {
    const rayOrigin = target.clone().add(offset);
    for (const { box, minHitY } of occluders) {
      const hit = rayBoxDistance(rayOrigin, direction, armLength, box);
      if (hit !== null && rayOrigin.y + direction.y * hit > minHitY) closest = Math.min(closest, hit);
    }
  }
  return Number.isFinite(closest) ? closest : null;
}

export function createViews(
  renderer: RendererPort,
  scene: Scene,
  assets: SceneAssets,
  profile: VehicleProfile,
  boxes: readonly ColliderBox[],
  quality: Pick<GraphicsSettings, 'mirrorQuality' | 'overheadQuality'>,
  options: ViewOptions = {},
): ViewSystem {
  const beforeView = options.beforeView ?? (() => {});
  const driverCamera = new PerspectiveCamera(60, 1, 0.1, 100);
  driverCamera.name = DRIVER_CAMERA;
  driverCamera.layers.mask = VIEW_LAYERS | 1 << MAIN_VIEW_LAYER;
  const chaseCamera = new PerspectiveCamera(60, 1, 0.1, 100);
  chaseCamera.name = 'chase-camera';
  chaseCamera.layers.mask = VIEW_LAYERS | 1 << MAIN_VIEW_LAYER;
  const overlayCamera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  overlayCamera.name = 'overhead-composite';
  overlayCamera.position.z = 1;
  overlayCamera.layers.mask = 1;

  const mirrorTargets = {} as Record<MirrorId, WebGLRenderTarget>;
  const mirrorCameras = {} as Record<MirrorId, PerspectiveCamera>;
  const mirrorSurfaces = {} as Record<MirrorId, Mesh>;
  const defaultGlassRotations = {} as Record<MirrorId, Quaternion>;
  const mirrorScale = quality.mirrorQuality === 'high' ? 1 : 0.5;
  for (const id of MIRROR_IDS) {
    const [halfWidth, halfHeight] = assets.anchors.mirrors[id].halfSizeM;
    const width = Math.round(MIRROR_TARGET_LONG_PX[id] * mirrorScale);
    const height = Math.max(1, Math.round(width * halfHeight / halfWidth));
    // Without it the picture has very few dark shades: at night coloured rings under the lamps, navy blue walls (#226).
    const target = new WebGLRenderTarget(width, height, { colorSpace: SRGBColorSpace });
    target.texture.wrapS = RepeatWrapping;
    target.texture.repeat.x = -1;
    target.texture.offset.x = 1;
    target.texture.generateMipmaps = false;
    mirrorTargets[id] = target;

    // Projection is set per pass from the glass (applyMirrorCamera), never from fov.
    const camera = new PerspectiveCamera(50, width / height, 0.05, MIRROR_FAR_M);
    camera.name = mirrorCamera(id);
    camera.layers.mask = MIRROR_LAYERS;
    mirrorCameras[id] = camera;

    const authoredName = `MirrorSurface${id[0]!.toUpperCase()}${id.slice(1)}`;
    const surface = assets.vehicle.getObjectByName(authoredName) ??
      assets.vehicle.getObjectByName(`mirror-surface-${id}`);
    if (!(surface instanceof Mesh) || !(surface.material instanceof MeshBasicMaterial)) {
      throw new Error(`Missing prototype mirror surface: ${id}`);
    }
    surface.material.map = target.texture;
    surface.material.needsUpdate = true;
    mirrorSurfaces[id] = surface;
    defaultGlassRotations[id] = surface.quaternion.clone();
  }
  const highlightGeometries = {} as Record<MirrorId, EdgesGeometry>;
  const highlightMaterial = new LineBasicMaterial({ color: '#f5d76e', depthTest: false });
  const highlight = new LineSegments(undefined, highlightMaterial);
  highlight.name = 'mirror-highlight';
  highlight.layers.set(MIRROR_EXCLUDED_LAYER);
  highlight.renderOrder = 10;
  highlight.visible = false;
  for (const id of MIRROR_IDS) {
    const [halfWidth, halfHeight] = assets.anchors.mirrors[id].halfSizeM;
    const plane = new PlaneGeometry(
      2 * (halfWidth + MIRROR_HIGHLIGHT_MARGIN_M), 2 * (halfHeight + MIRROR_HIGHLIGHT_MARGIN_M));
    highlightGeometries[id] = new EdgesGeometry(plane);
    plane.dispose();
  }
  const glassCenter = new Vector3();
  const glassRotation = new Quaternion();
  const offsetYaw = new Quaternion();
  const offsetPitch = new Quaternion();

  const reversingHigh = quality.overheadQuality === 'high';
  const reversing = createLensPicture(REVERSING_LENS, {
    // The flat picture is about twice as wide as the bent one cut out of it.
    widthPx: reversingHigh ? 768 : 512, samples: reversingHigh ? 2 : 0, mirrored: true, nearM: 0.04, farM: 100,
  });
  reversing.camera.name = REVERSING_CAMERA;
  reversing.camera.layers.mask = MIRROR_LAYERS;
  // It sits right behind the car's own lamps, whose glow would cover the corners of its picture.
  const ownLamps = assets.vehicle.getObjectByName('CarLamps');
  const reversingOverlayCamera = overlayCamera.clone();
  reversingOverlayCamera.name = 'reversing-composite';

  const trajectoryGroup = new Group();
  trajectoryGroup.name = 'trajectory-estimate';
  const pathMaterial = new LineBasicMaterial({ color: '#9b59b6', depthWrite: false });
  const envelopeMaterial = new LineBasicMaterial({ color: '#d5b1e3', depthWrite: false });
  const leftPath = createLine('trajectory-left-rear-wheel', pathMaterial, false, 32);
  const rightPath = createLine('trajectory-right-rear-wheel', pathMaterial, false, 32);
  const envelope = createLine('trajectory-body-envelope', envelopeMaterial, true, 600);
  trajectoryGroup.add(leftPath.line, rightPath.line, envelope.line);
  scene.add(trajectoryGroup);
  trajectoryGroup.visible = false;

  const nightGain = options.nightGain ?? (() => 1);
  const surround = createSurroundPicture(renderer, scene, assets, profile, {
    quality: quality.overheadQuality, layerMask: OVERHEAD_LAYERS, path: trajectoryGroup, beforeView, nightGain,
    still: options.still ?? [],
  });
  const round = options.roundMirrors?.mirrors.length ? createRoundMirrors(renderer, scene, {
    ...options.roundMirrors, layerMask: VIEW_LAYERS, farM: MIRROR_FAR_M, hidden: [trajectoryGroup, highlight], beforeView,
  }) : null;
  const timetable = createPictureTimetable<TurnId>({
    rear: MIRROR_INTERVAL_MS.driving, left: MIRROR_INTERVAL_MS.driving, right: MIRROR_INTERVAL_MS.driving,
    path: REVERSING_INTERVAL_MS, reversing: REVERSING_INTERVAL_MS, overhead: surround.intervalMs,
    round: ROUND_INTERVAL_MS[quality.mirrorQuality],
  }, { id: 'round', from: MIRROR_IDS });
  const ground = new Matrix4();
  const ownParts = plainParts(assets.vehicle);

  // From outside each is a card over the main view; from the driver's seat they take turns on the camera screen.
  const reversingPicture: ShownPicture = { scene: reversing.scene, camera: reversingOverlayCamera };
  const overheadPicture: ShownPicture = { scene: surround.scene, camera: overlayCamera };
  const glass = assets.vehicle.getObjectByName('CameraScreen');
  if (!(glass instanceof Mesh)) throw new Error('Missing camera screen');
  const screen = createDashScreen(renderer, glass, profile, {
    reversing: reversingPicture, overhead: overheadPicture, art: options.screenArt,
  });

  const target = new Vector3();
  const desired = new Vector3();
  const offset = new Vector3();
  const yawRotation = new Quaternion();
  const pitchRotation = new Quaternion();
  const upAxis = new Vector3(0, 1, 0);
  const rightAxis = new Vector3(1, 0, 0);
  const driverEye = new Vector3();
  let cameraMode: CameraMode = 'driver';
  let overheadEnabled = false;
  /** The 360° picture showed in the frame before. */
  let overheadOpen = false;
  /** The bending lines over the reversing picture, as last worked out. */
  let guides: PathGuides | null = null;
  let trajectoryEnabled = false;
  let driverFov = 60;
  let yaw = 0;
  let pitch = 0;
  let seat: SeatOffset = ZERO_SEAT;
  let eyeLocal: Vec3Data = assets.anchors.driverEyeLocalM;
  let chaseArmM = CHASE_OFFSET_LOCAL.length();
  let lastChaseTime = Number.NaN;
  let reversingEnabled = false;
  type Viewport = readonly [number, number, number, number];
  let overheadViewport: Viewport | null = null;
  let reversingViewport: Viewport | null = null;
  let windowSize = { widthCss: 0, heightCss: 0, pixelRatio: 1 };
  let disposed = false;

  function setPose(yawRad: number, pitchRad: number) {
    yaw = Math.max(-LOOK_RIGHT_LIMIT_RAD, Math.min(LOOK_LEFT_LIMIT_RAD, yawRad));
    pitch = Math.max(-LOOK_DOWN_LIMIT_RAD, Math.min(LOOK_UP_LIMIT_RAD, pitchRad));
  }

  function updateDriverCamera() {
    eyeLocal = headEyeLocal(assets.anchors.driverEyeLocalM, seat, yaw, assets.anchors.headClearance);
    driverEye.set(...eyeLocal)
      .applyQuaternion(assets.vehicle.quaternion)
      .add(assets.vehicle.position);
    driverCamera.position.copy(driverEye);
    yawRotation.setFromAxisAngle(upAxis, yaw);
    pitchRotation.setFromAxisAngle(rightAxis, pitch);
    driverCamera.quaternion.copy(assets.vehicle.quaternion)
      .multiply(yawRotation)
      .multiply(pitchRotation);
    driverCamera.updateMatrixWorld(true);
  }

  function updateChaseCamera(nowMs: number) {
    target.copy(assets.vehicle.position);
    chaseOffset(offset, assets.vehicle.quaternion, yaw, pitch);
    desired.copy(target).add(offset);
    const hit = closestChaseHit(target, desired, boxes);
    const desiredArmM = hit === null
      ? offset.length()
      : Math.max(0, hit - CAMERA_COLLISION_MARGIN_M);
    const elapsedS = Number.isFinite(lastChaseTime)
      ? Math.min(0.1, Math.max(0, (nowMs - lastChaseTime) / 1000))
      : 0;
    lastChaseTime = nowMs;
    if (desiredArmM < chaseArmM) chaseArmM = desiredArmM;
    else if (elapsedS > 0) {
      const blend = 1 - Math.exp(-elapsedS / CHASE_RESTORE_SECONDS);
      chaseArmM += (desiredArmM - chaseArmM) * blend;
    }
    chaseCamera.position.copy(target).addScaledVector(offset.normalize(), chaseArmM);
    chaseCamera.lookAt(target);
    chaseCamera.updateMatrixWorld(true);
  }

  function updateMirrorCameras() {
    for (const id of MIRROR_IDS) {
      const surface = mirrorSurfaces[id];
      const spec = assets.anchors.mirrors[id];
      const glass: MirrorGlass = {
        center: surface.getWorldPosition(glassCenter),
        quaternion: surface.getWorldQuaternion(glassRotation),
        halfSizeM: spec.halfSizeM,
        convexity: spec.convexity,
      };
      applyMirrorCamera(mirrorCameras[id], driverEye, glass, MIRROR_FAR_M);
    }
  }

  function applyMirrorOffsets(offsets: MirrorOffsets) {
    for (const id of MIRROR_IDS) {
      const { yawRad, pitchRad } = offsets[id];
      if (!Number.isFinite(yawRad) || !Number.isFinite(pitchRad)) {
        throw new RangeError(`Mirror ${id} offsets must be finite`);
      }
      offsetYaw.setFromAxisAngle(LOCAL_UP, yawRad);
      offsetPitch.setFromAxisAngle(LOCAL_RIGHT, pitchRad);
      mirrorSurfaces[id].quaternion.copy(defaultGlassRotations[id]).multiply(offsetYaw).multiply(offsetPitch);
    }
  }

  function drawMirror(id: MirrorId) {
    const camera = mirrorCameras[id], picture = mirrorTargets[id];
    beforeView(camera);
    // The hood, the wheels, the dashboard and more of the learner's own car never show in a mirror.
    without(ownParts.filter((part) => !canShow(part, camera)), () => {
      renderAuxiliaryPass(renderer, {
        scene, camera, target: picture, viewport: [0, 0, picture.width, picture.height],
        scissor: null, scissorTest: false, layerMask: MIRROR_LAYERS,
      });
    });
  }

  function mirrorIntervalMs({ totalSpeedMps }: VehicleTelemetry): number {
    if (cameraMode !== 'driver') return MIRROR_INTERVAL_MS.outside;
    // Whoever tilts a glass follows the picture in it.
    return totalSpeedMps < SLOW_BELOW_MPS && !highlight.visible ? MIRROR_INTERVAL_MS.slow : MIRROR_INTERVAL_MS.driving;
  }

  function updateTrajectory(samples: readonly TrajectorySample[], telemetry: VehicleTelemetry) {
    const lines = trajectoryLines(samples, profile, boxes, telemetry.pose.positionM[1]);
    leftPath.update(lines.left);
    rightPath.update(lines.right);
    envelope.update(lines.envelope);
  }

  function placePictures(on = { overhead: overheadEnabled, reversing: reversingEnabled }) {
    const { widthCss, heightCss, pixelRatio } = windowSize;
    const layout = getPictureLayout(widthCss, heightCss, on);
    const viewport = (rect: PictureRect | null): Viewport | null => rect && [
      Math.round(rect.x * pixelRatio), Math.round((heightCss - rect.y - rect.height) * pixelRatio),
      Math.round(rect.width * pixelRatio), Math.round(rect.height * pixelRatio),
    ];
    overheadViewport = viewport(layout.overhead);
    reversingViewport = viewport(layout.reversing);
    options.frames?.place(layout);
  }

  function drawCard(picture: ShownPicture, viewport: Viewport | null) {
    if (!viewport) return;
    renderAuxiliaryPass(renderer, {
      ...picture, target: null, viewport, scissor: viewport, scissorTest: true, layerMask: 1,
    });
  }

  function drawReversing() {
    const { camera, target: picture } = reversing;
    placeReversingCamera(camera, assets.vehicle, profile);
    reversing.setGain(nightGain(camera));
    beforeView(camera);
    // It has bending lines of its own.
    const pathShown = trajectoryGroup.visible;
    trajectoryGroup.visible = false;
    if (ownLamps) ownLamps.visible = false;
    try {
      renderAuxiliaryPass(renderer, {
        scene, camera, target: picture, viewport: [0, 0, picture.width, picture.height],
        scissor: null, scissorTest: false, layerMask: MIRROR_LAYERS,
      });
    } finally {
      trajectoryGroup.visible = pathShown;
      if (ownLamps) ownLamps.visible = true;
    }
  }

  function drawOverhead(frame: RenderFrame, due: boolean) {
    if (!overheadOpen) surround.invalidate();
    surround.draw(wheelGround(ground, frame, profile), due);
  }

  function render(frame: RenderFrame, nowMs: number, everything = false) {
    if (disposed) return;
    // Nothing moves between the passes of a frame, so three.js need not work out for each where everything stands.
    scene.updateMatrixWorld();
    scene.matrixWorldAutoUpdate = false;
    try {
      drawFrame(frame, nowMs, everything);
    } finally {
      scene.matrixWorldAutoUpdate = true;
    }
  }

  /** With `everything`, each picture is drawn wherever it can show, switched on or not. */
  function drawFrame(frame: RenderFrame, nowMs: number, everything: boolean) {
    updateDriverCamera();
    updateChaseCamera(nowMs);
    updateMirrorCameras();
    const { telemetry } = frame.current;
    const inCar = cameraMode === 'driver';
    const on = { overhead: overheadEnabled, reversing: reversingEnabled };
    const cards = {
      overhead: everything || (!inCar && on.overhead),
      reversing: everything || (!inCar && on.reversing && telemetry.gear === 'R'),
    };
    // From outside nothing on it could be made out through the windows.
    const onScreen = inCar ? screenShows(telemetry, on) : 'off';
    const pictures = {
      overhead: cards.overhead || onScreen === 'overhead', reversing: cards.reversing || onScreen === 'reversing',
    };
    // The lines in the scene move with the car in every frame. The reversing camera takes its own from them.
    const path = trajectoryEnabled ? sampleTrajectory(telemetry, profile, boxes) : null;
    if (path) updateTrajectory(path, telemetry);

    const mainCamera = inCar ? driverCamera : chaseCamera;
    // One that comes into view is drawn in that frame.
    const shown = new Set<TurnId>(MIRROR_IDS.filter((id) => everything || canShow(mirrorSurfaces[id], mainCamera)));
    for (const id of MIRROR_IDS) timetable.pace(id, mirrorIntervalMs(telemetry));
    if (pictures.reversing) shown.add('reversing');
    if (pictures.reversing && !path) shown.add('path');
    if (pictures.overhead) shown.add('overhead');
    if (round?.look(mainCamera, nowMs, everything)) shown.add('round');
    const due = timetable.next(nowMs, shown);
    for (const id of MIRROR_IDS) if (due.has(id)) drawMirror(id);
    if (due.has('path')) guides = pathGuides(telemetry, profile, sampleTrajectory(telemetry, profile, boxes));
    if (due.has('reversing')) {
      if (path) guides = pathGuides(telemetry, profile, path);
      drawReversing();
      if (guides && (everything || !inCar)) options.frames?.path(guides);
      if (guides && (everything || inCar)) screen.path(guides);
    }
    if (due.has('round') || everything) round?.draw(nowMs, everything);
    if (pictures.overhead) drawOverhead(frame, due.has('overhead'));
    overheadOpen = pictures.overhead;
    if (inCar) screen.setLight(nightGain(driverCamera) > 1 ? SCREEN_NIGHT_LIGHT : 1);
    surround.showPath(trajectoryEnabled || everything, CAMERA_SCREEN_PX.height, true);
    for (const shows of everything ? SCREEN_SHOWS : [onScreen]) screen.draw(shows, due.has('reversing'));

    beforeView(mainCamera);
    renderer.render(scene, mainCamera);

    options.frames?.show(cards);
    if (cards.reversing) drawCard(reversingPicture, reversingViewport);
    if (cards.overhead) {
      surround.showPath(trajectoryEnabled || everything, overheadViewport?.[2] ?? 0);
      drawCard(overheadPicture, overheadViewport);
    }
  }

  return {
    render: (frame, nowMs) => render(frame, nowMs),
    renderEverything(frame, nowMs) {
      placePictures({ overhead: true, reversing: true });
      render(frame, nowMs, true);
      placePictures();
      overheadOpen = false;
      timetable.renew('path', 'reversing', 'overhead', 'round');
      round?.invalidate();
    },
    setLookPose(pose) {
      if (!Number.isFinite(pose.yawRad) || !Number.isFinite(pose.pitchRad)) {
        throw new RangeError('Look pose must be finite');
      }
      setPose(pose.yawRad, pose.pitchRad);
    },
    setSeatOffset(next) {
      if (!Number.isFinite(next.foreAftM) || !Number.isFinite(next.heightM)) {
        throw new RangeError('Seat offset must be finite');
      }
      seat = next;
    },
    invalidateMirrors() {
      timetable.renew(...MIRROR_IDS);
    },
    invalidatePictures() {
      timetable.renew(...MIRROR_IDS, 'path', 'reversing', 'overhead', 'round');
      round?.invalidate();
      overheadOpen = false;
    },
    driverEyeLocal() {
      return eyeLocal;
    },
    mainCamera() {
      return cameraMode === 'driver' ? driverCamera : chaseCamera;
    },
    pictureTargets: () => [
      ...MIRROR_IDS.map((id) => mirrorTargets[id]), reversing.target, ...surround.targets, screen.target,
      ...(round ? [round.target] : []),
    ],
    setCamera(mode) {
      // The pictures move between the cards and the screen in the car, and are new wherever they turn up.
      if (mode !== cameraMode) timetable.renew(...MIRROR_IDS, 'path', 'reversing', 'overhead', 'round');
      cameraMode = mode;
    },
    setOverhead(enabled) {
      if (!enabled) overheadOpen = false;
      overheadEnabled = enabled;
      placePictures();
    },
    setReversingCamera(enabled) {
      reversingEnabled = enabled;
      placePictures();
    },
    setTrajectory(enabled) {
      trajectoryEnabled = enabled;
      trajectoryGroup.visible = enabled;
    },
    setMirrorOffsets(offsets) {
      if (disposed) return;
      applyMirrorOffsets(offsets);
    },
    setMirrorHighlight(id) {
      if (disposed) return;
      highlight.removeFromParent();
      highlight.visible = id !== null;
      if (id === null) return;
      highlight.geometry = highlightGeometries[id];
      highlight.position.set(0, 0, 0.002);
      mirrorSurfaces[id].add(highlight);
    },
    setFov(degrees) {
      if (!Number.isFinite(degrees)) throw new RangeError('FOV must be finite');
      driverFov = Math.max(50, Math.min(80, degrees));
      driverCamera.fov = driverFov;
      driverCamera.updateProjectionMatrix();
    },
    resize(widthCss, heightCss, pixelRatio) {
      if (!Number.isFinite(widthCss) || !Number.isFinite(heightCss) ||
          !Number.isFinite(pixelRatio) || widthCss < 0 || heightCss < 0 || pixelRatio <= 0) {
        throw new RangeError('Invalid view dimensions or pixel ratio');
      }
      windowSize = { widthCss, heightCss, pixelRatio };
      placePictures();
      if (widthCss === 0 || heightCss === 0) return;
      driverCamera.aspect = widthCss / heightCss;
      chaseCamera.aspect = widthCss / heightCss;
      driverCamera.updateProjectionMatrix();
      chaseCamera.updateProjectionMatrix();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      highlight.removeFromParent();
      highlightMaterial.dispose();
      for (const id of MIRROR_IDS) {
        const surface = mirrorSurfaces[id];
        surface.quaternion.copy(defaultGlassRotations[id]);
        if (surface.material instanceof MeshBasicMaterial &&
            surface.material.map === mirrorTargets[id].texture) {
          surface.material.map = null;
          surface.material.needsUpdate = true;
        }
        mirrorTargets[id].dispose();
        highlightGeometries[id].dispose();
      }
      screen.dispose();
      round?.dispose();
      surround.dispose();
      reversing.dispose();
      pathMaterial.dispose();
      envelopeMaterial.dispose();
      leftPath.line.geometry.dispose();
      rightPath.line.geometry.dispose();
      envelope.line.geometry.dispose();
      scene.remove(trajectoryGroup);
    },
  };
}
