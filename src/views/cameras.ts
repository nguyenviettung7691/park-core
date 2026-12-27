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
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  Scene,
  Vector3,
  WebGLRenderTarget,
} from 'three';
import type { CameraMode, Vec3Data, VehicleProfile, VehicleTelemetry } from '../contracts';
import type { ColliderBox, RenderFrame, SceneAssets } from '../runtime-types';
import type { GraphicsSettings } from './graphics-settings';
import { MIRROR_EXCLUDED_LAYER, OVERHEAD_EXCLUDED_LAYER } from '../runtime-types';
import {
  bottomSurfaceY, ceilingAbove, rayOrientedBoxDistance, toBoxWorld,
} from '../world/oriented-box';
import { sampleTrajectory, trajectoryLines } from './trajectory';
import { vehicleFootprint } from '../vehicle/geometry';
import { renderAuxiliaryPass, type RendererPort } from './auxiliary';
import { getPictureLayout, type PictureRect } from './layout';
import { createLensPicture } from './lens-picture';
import type { PictureFrames } from './picture-frames';
import { pathGuides, placeReversingCamera, REVERSING_LENS } from './reversing-camera';
import { applyMirrorCamera, type MirrorGlass } from './mirror-optics';
import type { MirrorOffsets } from './mirror-adjust';
import { headEyeLocal, LOOK_LEFT_LIMIT_RAD, LOOK_RIGHT_LIMIT_RAD, ZERO_SEAT, type SeatOffset } from './head-pose';
import type { LookPose } from './look';

const MIRROR_INTERVAL_MS = 1000 / 15;
const OVERHEAD_INTERVAL_MS = 1000 / 30;
const REVERSING_INTERVAL_MS = 1000 / 30;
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

export interface ViewOptions {
  /** Called before each scene pass (mirrors, main view, reversing camera, overhead) with that pass's camera. */
  readonly beforeView?: (camera: Camera) => void;
  /** How much the reversing camera lifts the dark where it is now (1 for not at all). */
  readonly reversingGain?: (camera: Camera) => number;
  /** Draws the border, the name and the guide lines of the pictures over the main view. */
  readonly frames?: PictureFrames;
}

export interface ViewSystem {
  render(frame: RenderFrame, nowMs: number): void;
  /** Draws a frame with every picture in it, switched on or not, so that none has its first draw mid-drive (#171). */
  renderEverything(frame: RenderFrame, nowMs: number): void;
  /** Sets the glance/look pose; yaw is positive to the left and is clamped to the look limits. */
  setLookPose(pose: LookPose): void;
  /** Moves the driver's seat from its nominal position (clamped by the head clearance box). */
  setSeatOffset(seat: SeatOffset): void;
  /** Makes the next render capture the mirrors regardless of the 15 FPS mirror cap. */
  invalidateMirrors(): void;
  /** Current vehicle-local eye point after seat, head lean and clearance clamp. */
  driverEyeLocal(): Vec3Data;
  setCamera(mode: CameraMode): void;
  /** The main view camera for the current mode (driver or chase). */
  mainCamera(): Camera;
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

const OVERHEAD_HEIGHT_M = 20;
/** The overhead inset shows this far ahead, behind and to each side of the car, turned with it. */
export const OVERHEAD_REACH_M = 5;
const OVERHEAD_MIN_NEAR_M = 0.1;
/**
 * How far under the lowest ceiling the overhead inset cuts: past the art-only ceiling beams (at most
 * 0.3 m deep) and still above any car's roof (CUV 1.62 m under at least 2.55 m of headroom).
 */
const OVERHEAD_CEILING_MARGIN_M = 0.4;

/**
 * Near plane for the overhead camera `heightAboveM` over the car: the cut lies
 * OVERHEAD_CEILING_MARGIN_M under the lowest floor underside above the car's centre or any of its
 * `footprint` corners (a pitched ramp overhead dips lowest over one end), so no deck above fills
 * the inset. 0.1 when nothing is above.
 */
export function overheadNearM(
  boxes: readonly ColliderBox[], car: Vec3Data, footprint: readonly Vec3Data[] = [],
  heightAboveM = OVERHEAD_HEIGHT_M,
): number {
  let ceiling: number | null = null;
  for (const [x, y, z] of [car, ...footprint]) {
    const above = ceilingAbove(boxes, x, y, z);
    if (above !== null && (ceiling === null || above < ceiling)) ceiling = above;
  }
  if (ceiling === null) return OVERHEAD_MIN_NEAR_M;
  return Math.max(OVERHEAD_MIN_NEAR_M,
    heightAboveM - (ceiling - car[1]) + OVERHEAD_CEILING_MARGIN_M);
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
  driverCamera.name = 'driver-camera';
  driverCamera.layers.mask = VIEW_LAYERS;
  const chaseCamera = new PerspectiveCamera(60, 1, 0.1, 100);
  chaseCamera.name = 'chase-camera';
  chaseCamera.layers.mask = VIEW_LAYERS;
  const overheadCamera = new OrthographicCamera(
    -OVERHEAD_REACH_M, OVERHEAD_REACH_M, OVERHEAD_REACH_M, -OVERHEAD_REACH_M, 0.1, 100);
  overheadCamera.name = 'overhead-camera';
  overheadCamera.layers.mask = OVERHEAD_LAYERS;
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
    const target = new WebGLRenderTarget(width, height);
    target.texture.wrapS = RepeatWrapping;
    target.texture.repeat.x = -1;
    target.texture.offset.x = 1;
    target.texture.generateMipmaps = false;
    mirrorTargets[id] = target;

    // Projection is set per pass from the glass (applyMirrorCamera), never from fov.
    const camera = new PerspectiveCamera(50, width / height, 0.05, MIRROR_FAR_M);
    camera.name = `mirror-${id}-camera`;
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

  const overheadSize = quality.overheadQuality === 'high' ? 320 : 160;
  const overheadTarget = new WebGLRenderTarget(overheadSize, overheadSize);
  overheadTarget.texture.generateMipmaps = false;
  const overlayScene = new Scene();
  const overlayGeometry = new PlaneGeometry(2, 2);
  const overlayMaterial = new MeshBasicMaterial({
    map: overheadTarget.texture,
    depthTest: false,
    depthWrite: false,
  });
  const overlay = new Mesh(overlayGeometry, overlayMaterial);
  overlay.name = 'overhead-composite-surface';
  overlayScene.add(overlay);

  const reversingHigh = quality.overheadQuality === 'high';
  const reversing = createLensPicture(REVERSING_LENS, {
    // The flat picture is about twice as wide as the bent one cut out of it.
    widthPx: reversingHigh ? 1024 : 512, samples: reversingHigh ? 4 : 0, mirrored: true, nearM: 0.04, farM: 100,
  });
  reversing.camera.name = 'reversing-camera';
  reversing.camera.layers.mask = MIRROR_LAYERS;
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

  const target = new Vector3();
  const desired = new Vector3();
  const offset = new Vector3();
  const overheadOffset = new Vector3(0, OVERHEAD_HEIGHT_M, 0);
  const forward = new Vector3();
  const yawRotation = new Quaternion();
  const pitchRotation = new Quaternion();
  const upAxis = new Vector3(0, 1, 0);
  const rightAxis = new Vector3(1, 0, 0);
  const driverEye = new Vector3();
  let cameraMode: CameraMode = 'driver';
  let overheadEnabled = false;
  let trajectoryEnabled = false;
  let driverFov = 60;
  let yaw = 0;
  let pitch = 0;
  let seat: SeatOffset = ZERO_SEAT;
  let eyeLocal: Vec3Data = assets.anchors.driverEyeLocalM;
  let chaseArmM = CHASE_OFFSET_LOCAL.length();
  let lastChaseTime = Number.NaN;
  let lastMirrorTime = Number.NEGATIVE_INFINITY;
  let lastOverheadTime = Number.NEGATIVE_INFINITY;
  let reversingEnabled = false;
  /** Set while its picture is off, so that it never opens on an old one. */
  let lastReversingTime = Number.NEGATIVE_INFINITY;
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

  function updateOverheadCamera() {
    const car = assets.vehicle.position;
    const { x, y, z, w } = assets.vehicle.quaternion;
    const positionM: Vec3Data = [car.x, car.y, car.z];
    const footprint = vehicleFootprint({ positionM, rotation: [x, y, z, w] }, profile);
    const near = overheadNearM(boxes, positionM, footprint);
    if (overheadCamera.near !== near) {
      overheadCamera.near = near;
      overheadCamera.updateProjectionMatrix();
    }
    overheadCamera.position.copy(car).add(overheadOffset);
    forward.set(0, 0, -1).applyQuaternion(assets.vehicle.quaternion);
    forward.y = 0;
    if (forward.lengthSq() < 1e-8) forward.set(0, 0, -1);
    overheadCamera.up.copy(forward.normalize());
    overheadCamera.lookAt(assets.vehicle.position);
    overheadCamera.updateMatrixWorld(true);
  }

  function updateTrajectory(telemetry: VehicleTelemetry) {
    const samples = sampleTrajectory(telemetry, profile, boxes);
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

  function drawPicture(pictureScene: Scene, camera: Camera, viewport: Viewport | null) {
    if (!viewport) return;
    renderAuxiliaryPass(renderer, {
      scene: pictureScene, camera, target: null, viewport, scissor: viewport, scissorTest: true, layerMask: 1,
    });
  }

  function drawReversing(telemetry: VehicleTelemetry, nowMs: number) {
    if (nowMs - lastReversingTime >= REVERSING_INTERVAL_MS) {
      const { camera, target: picture } = reversing;
      placeReversingCamera(camera, assets.vehicle, profile);
      reversing.setGain(options.reversingGain?.(camera) ?? 1);
      beforeView(camera);
      // It has bending lines of its own.
      const pathShown = trajectoryGroup.visible;
      trajectoryGroup.visible = false;
      try {
        renderAuxiliaryPass(renderer, {
          scene, camera, target: picture, viewport: [0, 0, picture.width, picture.height],
          scissor: null, scissorTest: false, layerMask: MIRROR_LAYERS,
        });
      } finally {
        trajectoryGroup.visible = pathShown;
      }
      options.frames?.path(pathGuides(telemetry, profile, boxes));
      lastReversingTime = nowMs;
    }
    drawPicture(reversing.scene, reversingOverlayCamera, reversingViewport);
  }

  function drawOverhead(nowMs: number) {
    updateOverheadCamera();
    if (nowMs - lastOverheadTime >= OVERHEAD_INTERVAL_MS) {
      beforeView(overheadCamera);
      renderAuxiliaryPass(renderer, {
        scene,
        camera: overheadCamera,
        target: overheadTarget,
        viewport: [0, 0, overheadTarget.width, overheadTarget.height],
        scissor: null,
        scissorTest: false,
        layerMask: OVERHEAD_LAYERS,
      });
      lastOverheadTime = nowMs;
    }
    drawPicture(overlayScene, overlayCamera, overheadViewport);
  }

  function render(
    frame: RenderFrame, nowMs: number,
    pictures = { overhead: overheadEnabled, reversing: reversingEnabled && frame.current.telemetry.gear === 'R' },
  ) {
    if (disposed) return;
    assets.vehicle.updateMatrixWorld(true);
    updateDriverCamera();
    updateChaseCamera(nowMs);
    updateMirrorCameras();
    if (trajectoryEnabled) updateTrajectory(frame.current.telemetry);

    if (nowMs - lastMirrorTime >= MIRROR_INTERVAL_MS) {
      for (const id of MIRROR_IDS) {
        beforeView(mirrorCameras[id]);
        renderAuxiliaryPass(renderer, {
          scene,
          camera: mirrorCameras[id],
          target: mirrorTargets[id],
          viewport: [0, 0, mirrorTargets[id].width, mirrorTargets[id].height],
          scissor: null,
          scissorTest: false,
          layerMask: MIRROR_LAYERS,
        });
      }
      lastMirrorTime = nowMs;
    }

    const mainCamera = cameraMode === 'driver' ? driverCamera : chaseCamera;
    beforeView(mainCamera);
    renderer.render(scene, mainCamera);

    options.frames?.show(pictures);
    if (pictures.reversing) drawReversing(frame.current.telemetry, nowMs);
    else lastReversingTime = Number.NEGATIVE_INFINITY;
    if (pictures.overhead) drawOverhead(nowMs);
  }

  return {
    render: (frame, nowMs) => render(frame, nowMs),
    renderEverything(frame, nowMs) {
      const everything = { overhead: true, reversing: true };
      placePictures(everything);
      render(frame, nowMs, everything);
      placePictures();
      lastOverheadTime = Number.NEGATIVE_INFINITY;
      lastReversingTime = Number.NEGATIVE_INFINITY;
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
      lastMirrorTime = Number.NEGATIVE_INFINITY;
    },
    driverEyeLocal() {
      return eyeLocal;
    },
    mainCamera() {
      return cameraMode === 'driver' ? driverCamera : chaseCamera;
    },
    setCamera(mode) {
      cameraMode = mode;
    },
    setOverhead(enabled) {
      if (enabled && !overheadEnabled) lastOverheadTime = Number.NEGATIVE_INFINITY;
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
      overheadTarget.dispose();
      reversing.dispose();
      overlayGeometry.dispose();
      overlayMaterial.dispose();
      pathMaterial.dispose();
      envelopeMaterial.dispose();
      leftPath.line.geometry.dispose();
      rightPath.line.geometry.dispose();
      envelope.line.geometry.dispose();
      scene.remove(trajectoryGroup);
      overlayScene.clear();
    },
  };
}
