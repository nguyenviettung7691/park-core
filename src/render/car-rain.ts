import { Box3, Frustum, Matrix4, Quaternion, Vector3, type Object3D } from 'three';
import type { VehicleId } from '../contracts';
import { windshieldHalfWidthM, windshields } from '../vehicle/asset-contract';
import { profiles } from '../vehicle/profiles';
import { DRIVER_CAMERA, REAR_CAMERAS } from '../views/car-cameras';
import { LARGEST_BEAD_M, windshieldBead, type Bead } from './bead-layout';
import { createBeadMesh, type BeadMesh } from './bead-mesh';
import type { Picture } from './picture-fit';
import { emptyDrops, FILL_S, fullDrops, MAX_DROPS, stepDrops, wiperAngleRad } from './windshield-drops';

export interface CarRainOptions {
  /** The car's `Exterior` node; the beads are added to it. */
  readonly exterior: Object3D;
  readonly model: VehicleId;
  /** Bead spots off the windshield; empty = no beads at all on this car (a dry drive). */
  readonly layout: readonly Bead[];
  /** A parked car is switched off: one fixed mesh, wipers at rest. */
  readonly mode: 'learner' | 'npc' | 'parked';
  readonly startWet: boolean;
  readonly random: () => number;
  /** Wiper phase to start from (NPC cars). */
  readonly startPhase?: number;
  /** Everywhere the learner's eye can be, in the `Exterior` frame. Without it every bead counts as seen from there. */
  readonly eyes?: Box3;
}

export interface CarRain {
  step(dtS: number, rain: number, wipers: boolean): void;
  /** Shows or hides what is too small to see from afar: the beads and the wiper arms. */
  setDetailVisible(visible: boolean): void;
  /** Draws for the next picture only the beads that can show in it, as simply as their size in it allows (#229). */
  fit(picture: Picture): void;
  readonly state: { readonly windshieldDrops: number; readonly bodyBeads: number; readonly wiperPhase: number };
  dispose(): void;
}

const WIPER_NODES = ['WiperArmLeft', 'WiperArmRight'] as const;
const SWEEP_AXIS = new Vector3(0, 0, 1);
/** With the largest bead of a car narrower than this none can be made out. */
const LEAST_PX = 1;
/** Up to this width of the largest bead a simpler shape looks the same. */
const SMALL_PX = 6;
/** Against rounding, in what a camera on the car sees of it. */
const SLACK_M = 0.02;
/** A camera on the car that has moved by less than this, in units of its picture, still sees the same beads. */
const SAME_PLACE = 1e-4;

/** From where the bead's surface is seen by this eye: 1 for straight on, 0 for along it, less from behind. */
function seenFrom({ position: [x, y, z], normal }: Bead, eye: Vector3): number {
  const dx = eye.x - x, dy = eye.y - y, dz = eye.z - z;
  return (dx * normal[0] + dy * normal[1] + dz * normal[2]) / (Math.hypot(dx, dy, dz) || 1);
}
/** On paint it hides behind the surface from here on. Before that its top can show over an edge nearby. */
const HIDDEN = -0.1;

/** The beads that one camera of the learner's car sees of it. */
interface OwnBeads { readonly beads: BeadMesh; readonly from: Matrix4; usable: boolean }

/** Raindrops on one car and the wiper arms that clear its windshield. */
export function createCarRain(options: CarRainOptions): CarRain {
  const { exterior, model, mode, startWet, random, eyes } = options;
  const glass = windshields[model];
  const comHeightM = profiles[model].centerOfMassHeightM;
  const rainy = options.layout.length > 0;
  let drops = rainy && startWet ? fullDrops(glass, random, options.startPhase) : emptyDrops(options.startPhase);
  /** Fraction of the layout that is wet. */
  let wet = rainy && startWet ? 1 : 0;

  // From the seat a bead shows when it is on a window, or when the eye is in front of its paint.
  const at = new Vector3();
  const corners = eyes && [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(
    eyes[i & 1 ? 'max' : 'min'].x, eyes[i & 2 ? 'max' : 'min'].y, eyes[i & 4 ? 'max' : 'min'].z));
  const fromSeat = (bead: Bead) => !corners || bead.onGlass || corners.some((eye) => seenFrom(bead, eye) > HIDDEN);
  /** Once all are wet, those that show from the seat come first. Until then any first part covers the whole car. */
  const seen: Bead[] = [], unseen: Bead[] = [];
  if (mode === 'learner') for (const bead of options.layout) (fromSeat(bead) ? seen : unseen).push(bead);
  const arranged = mode === 'learner' ? [...seen, ...unseen] : options.layout;
  let layout = wet === 1 ? arranged : options.layout;

  const bodyBeads = () => Math.floor(layout.length * wet + 1e-6);
  const windshieldBeads = () => drops.drops.map((drop) => windshieldBead(drop, glass, comHeightM));
  const windshieldCorners = [0, glass.heightM].flatMap((yM) => [-1, 1].map((side) => windshieldBead(
    { xM: side * windshieldHalfWidthM(glass, yM), yM, radiusM: LARGEST_BEAD_M / 2 }, glass, comHeightM)));

  const meshes: BeadMesh[] = [];
  const add = (name: string, capacity: number): BeadMesh => {
    const added = createBeadMesh(name, capacity);
    meshes.push(added);
    exterior.add(added.mesh);
    return added;
  };
  /** One draw call: `MAX_DROPS` places for the windshield, the empty ones drawn as nothing, then the body. */
  let beads: BeadMesh | null = null;
  /** Round all beads that can ever show, in the `Exterior` frame. */
  const box = new Box3();
  const wetCount = () => bodyBeads() > 0 ? MAX_DROPS + bodyBeads() : drops.drops.length;
  const showWet = () => { if (mode !== 'parked') beads?.setCount(wetCount()); };
  /** Full once, with the glass filled from its corners, so the bounds hold for every later drop. */
  function placeAll(own: BeadMesh) {
    own.set([...Array.from({ length: MAX_DROPS }, (_, i) => windshieldCorners[i % windshieldCorners.length]!), ...layout]);
    own.setFirst(windshieldBeads(), MAX_DROPS);
  }
  if (mode === 'parked') {
    if (rainy && startWet) {
      beads = add('rain-parked', MAX_DROPS + layout.length);
      beads.set([...windshieldBeads(), ...layout]);
    }
  } else if (rainy) {
    beads = add('rain-beads', MAX_DROPS + layout.length);
    placeAll(beads);
    showWet();
  }
  for (const { position } of [...windshieldCorners, ...layout]) box.expandByPoint(at.set(...position));
  box.expandByScalar(LARGEST_BEAD_M);
  const ownBeads = new Map<string, OwnBeads>(mode === 'learner' && rainy ? REAR_CAMERAS.map((camera) => {
    const own = add(`rain-beads-${camera}`, layout.length);
    own.mesh.visible = false;
    // They are chosen for the picture already, and its bounds would be those of the first choice.
    own.mesh.frustumCulled = false;
    return [camera, { beads: own, from: new Matrix4().multiplyScalar(0), usable: false }];
  }) : []);

  // Optional nodes: a model without arms still has its windshield wiped.
  const arms = WIPER_NODES.flatMap((name) => {
    const node = exterior.getObjectByName(name);
    return node ? [{ node, rest: node.quaternion.clone() }] : [];
  });
  const sweep = new Quaternion();
  let detailVisible = true;
  /** Drops changed while the beads were hidden; they are placed when the car shows them again. */
  let stale = false;
  function placeWindshield() {
    stale = !detailVisible;
    if (detailVisible) beads?.setFirst(windshieldBeads(), MAX_DROPS);
  }
  function poseArms() {
    sweep.setFromAxisAngle(SWEEP_AXIS, wiperAngleRad(drops.wiper.phase, glass.sweepRad));
    for (const { node, rest } of arms) node.quaternion.copy(rest).multiply(sweep);
  }
  if (mode !== 'parked') poseArms();

  const toPicture = new Matrix4(), view = new Frustum(), eye = new Vector3();
  /**
   * The beads for a camera that sits on the car. It hardly ever moves against the car, so they are worked out once.
   * Null while it may see the windshield, whose drops change all the time.
   */
  function ownBeadsFor(camera: Picture['camera']): BeadMesh | null {
    const own = ownBeads.get(camera.name);
    if (!own || wet < 1) return null;
    toPicture.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(exterior.matrixWorld);
    if (toPicture.elements.some((value, i) => Math.abs(value - own.from.elements[i]!) > SAME_PLACE)) {
      own.from.copy(toPicture);
      view.setFromProjectionMatrix(toPicture);
      eye.setFromMatrixPosition(camera.matrixWorld);
      exterior.worldToLocal(eye);
      const shows = (bead: Bead) => (bead.onGlass || seenFrom(bead, eye) > HIDDEN) &&
        view.planes.every((plane) => plane.distanceToPoint(at.set(...bead.position)) > -SLACK_M);
      own.usable = !windshieldCorners.some(shows);
      if (own.usable) {
        const places = layout.flatMap((bead, i) => shows(bead) ? [i] : []);
        own.beads.take(beads!, places.map((i) => MAX_DROPS + i));
        own.beads.setShape(places.some((i) => seenFrom(layout[i]!, eye) < 0) ? 'whole' : 'outside');
      }
    }
    return own.usable ? own.beads : null;
  }

  return {
    step(dtS, rain, wipers) {
      if (mode === 'parked') return;
      const falling = rainy ? rain : 0;
      const before = drops.drops;
      drops = stepDrops(drops, dtS, falling, wipers, random, glass);
      if (drops.drops !== before) placeWindshield();
      if (falling > 0 && wet < 1) {
        wet = Math.min(1, wet + falling * dtS / FILL_S);
        if (wet === 1 && layout !== arranged) {
          layout = arranged;
          placeAll(beads!);
        }
      }
      showWet();
      poseArms();
    },
    setDetailVisible(visible) {
      detailVisible = visible;
      if (visible && stale) placeWindshield();
      if (beads) beads.mesh.visible = visible;
      for (const { node } of arms) node.visible = visible;
    },
    fit(picture) {
      if (!beads) return;
      const own = ownBeadsFor(picture.camera);
      for (const { beads: { mesh } } of ownBeads.values()) mesh.visible = mesh === own?.mesh && mesh.count > 0;
      const place = exterior.matrixWorld;
      const pxPerM = picture.pxPerM(box, place);
      const widthPx = LARGEST_BEAD_M * pxPerM;
      beads.mesh.visible = detailVisible && !own && widthPx >= LEAST_PX && picture.shows(box, place);
      // Only from inside or close by, over the learner's own windows, does the underside of a bead show.
      const inside = mode === 'learner' && pxPerM === Infinity;
      beads.setShape(inside ? 'whole' : widthPx < SMALL_PX ? 'small' : 'outside');
      if (mode === 'learner') {
        beads.setCount(wet === 1 && picture.camera.name === DRIVER_CAMERA ? MAX_DROPS + seen.length : wetCount());
      }
    },
    get state() {
      return { windshieldDrops: drops.drops.length, bodyBeads: bodyBeads(), wiperPhase: drops.wiper.phase };
    },
    dispose() {
      for (const owned of meshes) {
        owned.mesh.removeFromParent();
        owned.dispose();
      }
      for (const { node, rest } of arms) {
        node.quaternion.copy(rest);
        node.visible = true;
      }
    },
  };
}
