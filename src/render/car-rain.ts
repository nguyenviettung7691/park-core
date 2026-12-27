import { Quaternion, Vector3, type Object3D } from 'three';
import type { VehicleId } from '../contracts';
import { windshieldHalfWidthM, windshields } from '../vehicle/asset-contract';
import { profiles } from '../vehicle/profiles';
import { windshieldBead, type Bead } from './bead-layout';
import { createBeadMesh, type BeadMesh } from './bead-mesh';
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
}

export interface CarRain {
  step(dtS: number, rain: number, wipers: boolean): void;
  /** Shows or hides what is too small to see from afar: the beads and the wiper arms. */
  setDetailVisible(visible: boolean): void;
  readonly state: { readonly windshieldDrops: number; readonly bodyBeads: number; readonly wiperPhase: number };
  dispose(): void;
}

const WIPER_NODES = ['WiperArmLeft', 'WiperArmRight'] as const;
const SWEEP_AXIS = new Vector3(0, 0, 1);

/** Raindrops on one car and the wiper arms that clear its windshield. */
export function createCarRain(options: CarRainOptions): CarRain {
  const { exterior, model, layout, mode, startWet, random } = options;
  const glass = windshields[model];
  const comHeightM = profiles[model].centerOfMassHeightM;
  const rainy = layout.length > 0;
  let drops = rainy && startWet ? fullDrops(glass, random, options.startPhase) : emptyDrops(options.startPhase);
  /** Fraction of the layout that is wet. */
  let wet = rainy && startWet ? 1 : 0;
  const bodyBeads = () => Math.floor(layout.length * wet + 1e-6);
  const windshieldBeads = () => drops.drops.map((drop) => windshieldBead(drop, glass, comHeightM));

  const meshes: BeadMesh[] = [];
  const add = (name: string, capacity: number): BeadMesh => {
    const added = createBeadMesh(name, capacity);
    meshes.push(added);
    exterior.add(added.mesh);
    return added;
  };
  /** One draw call: `MAX_DROPS` places for the windshield, the empty ones drawn as nothing, then the body. */
  let beads: BeadMesh | null = null;
  const showWet = () => beads?.setCount(bodyBeads() > 0 ? MAX_DROPS + bodyBeads() : drops.drops.length);
  if (mode === 'parked') {
    if (rainy && startWet) add('rain-parked', MAX_DROPS + layout.length).set([...windshieldBeads(), ...layout]);
  } else if (rainy) {
    beads = add('rain-beads', MAX_DROPS + layout.length);
    // Full once, with the glass filled from its corners, so the bounds hold for every later drop.
    const corners = [0, glass.heightM].flatMap((yM) => [-1, 1].map((side) => windshieldBead(
      { xM: side * windshieldHalfWidthM(glass, yM), yM, radiusM: 0.006 }, glass, comHeightM)));
    beads.set([...Array.from({ length: MAX_DROPS }, (_, i) => corners[i % corners.length]!), ...layout]);
    beads.setFirst(windshieldBeads(), MAX_DROPS);
    showWet();
  }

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

  return {
    step(dtS, rain, wipers) {
      if (mode === 'parked') return;
      const falling = rainy ? rain : 0;
      const before = drops.drops;
      drops = stepDrops(drops, dtS, falling, wipers, random, glass);
      if (drops.drops !== before) placeWindshield();
      if (falling > 0 && wet < 1) wet = Math.min(1, wet + falling * dtS / FILL_S);
      showWet();
      poseArms();
    },
    setDetailVisible(visible) {
      detailVisible = visible;
      if (visible && stale) placeWindshield();
      for (const { mesh } of meshes) mesh.visible = visible;
      for (const { node } of arms) node.visible = visible;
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
