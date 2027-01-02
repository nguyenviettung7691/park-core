import {
  Box3, Euler, Group, InstancedMesh, Matrix4, Object3D, PerspectiveCamera, Quaternion, Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import { windshields } from '../vehicle/asset-contract';
import type { Bead } from './bead-layout';
import { createCarRain, type CarRainOptions } from './car-rain';
import { pictureOf } from './picture-fit';
import { MAX_DROPS, wiperAngleRad } from './windshield-drops';

const REST = new Quaternion().setFromEuler(new Euler(0.6, 0, 0.06));
const layout: readonly Bead[] = Array.from({ length: 40 }, (_, i) =>
  ({ position: [i / 40, 0, 0], normal: [0, 1, 0], radiusM: 0.003, onGlass: false }));

function exterior(arms = true): Group {
  const root = new Group();
  root.name = 'Exterior';
  if (arms) for (const name of ['WiperArmLeft', 'WiperArmRight']) {
    const arm = new Object3D();
    arm.name = name;
    arm.quaternion.copy(REST);
    root.add(arm);
  }
  return root;
}

const every = (root: Object3D) => root.children.filter((node) => node instanceof InstancedMesh) as InstancedMesh[];
/** Without those for the learner's mirrors, which are hidden until one of them is drawn. */
const meshes = (root: Object3D) => every(root).filter(({ name }) => !name.startsWith('rain-beads-'));
/** Where each bead that shows is, in order; an emptied slot has no size. */
function drawn(mesh: InstancedMesh): Vector3[] {
  const matrix = new Matrix4();
  return Array.from({ length: mesh.count }, (_, i) => {
    mesh.getMatrixAt(i, matrix);
    return matrix.determinant() === 0 ? [] : [new Vector3().setFromMatrixPosition(matrix)];
  }).flat();
}
function car(root: Object3D, options: Partial<CarRainOptions> = {}) {
  return createCarRain({ exterior: root, model: 'sedan', layout, mode: 'learner', startWet: false,
    random: Math.random, ...options });
}
function run(rain: ReturnType<typeof car>, seconds: number, strength: number, wipers: boolean) {
  for (let i = 0; i < Math.round(seconds * 60); i++) rain.step(1 / 60, strength, wipers);
}

describe('rain on one car', () => {
  it('fills the windshield and the body at the same pace', () => {
    const root = exterior(), rain = car(root);
    expect(meshes(root).map((mesh) => mesh.count)).toEqual([0]);
    run(rain, 6.25, 1, false);
    expect(rain.state).toMatchObject({ windshieldDrops: 75, bodyBeads: 20 });
    expect(drawn(meshes(root)[0]!)).toHaveLength(95);
    run(rain, 7, 1, false);
    expect(rain.state).toMatchObject({ windshieldDrops: 150, bodyBeads: 40 });
    expect(drawn(meshes(root)[0]!)).toHaveLength(190);
  });

  it.each(['learner', 'npc'] as const)('draws the windshield and body beads of a %s car in one call', (mode) => {
    const root = exterior(), rain = car(root, { mode, startWet: true });
    const [mesh, ...more] = meshes(root);
    expect(more).toHaveLength(0);
    const whole = drawn(mesh!);
    run(rain, 0.4, 0, true);
    const { windshieldDrops } = rain.state;
    expect(windshieldDrops).toBeLessThan(MAX_DROPS);
    const wiped = drawn(mesh!);
    expect(wiped).toHaveLength(windshieldDrops + 40);
    // The body beads stay where they were.
    expect(wiped.slice(windshieldDrops)).toEqual(whole.slice(MAX_DROPS));
  });

  it('shows no body bead before the body is wet', () => {
    const root = exterior(), rain = car(root);
    run(rain, 0.2, 1, false);
    expect(rain.state).toMatchObject({ windshieldDrops: 2, bodyBeads: 0 });
    expect(drawn(meshes(root)[0]!)).toHaveLength(2);
  });

  it('uploads only the windshield, and only when a drop lands or is wiped', () => {
    const root = exterior(), rain = car(root);
    const { instanceMatrix } = meshes(root)[0]!;
    let changes = 0;
    for (let i = 0; i < 300; i++) {
      const drops = rain.state.windshieldDrops, version = instanceMatrix.version;
      rain.step(1 / 60, 1, false);
      const changed = rain.state.windshieldDrops !== drops;
      if (changed) changes++;
      expect(instanceMatrix.version - version).toBe(changed ? 1 : 0);
    }
    expect(changes).toBe(60);
    expect(rain.state.bodyBeads).toBeGreaterThan(0);
    // One range however long the car goes undrawn.
    expect(instanceMatrix.updateRanges).toEqual([{ start: 0, count: MAX_DROPS * 16 }]);
    const { version } = instanceMatrix;
    run(rain, 1, 0, false);
    expect(instanceMatrix.version).toBe(version);
  });

  it('is not culled while any bead could show', () => {
    const root = exterior(), rain = car(root);
    const { boundingSphere } = meshes(root)[0]!;
    run(rain, 13, 1, false);
    const all = drawn(meshes(root)[0]!);
    expect(all).toHaveLength(190);
    for (const at of all) expect(boundingSphere!.containsPoint(at)).toBe(true);
    for (const at of all) expect(meshes(root)[0]!.boundingSphere!.containsPoint(at)).toBe(true);
  });

  it('keeps its drops when the rain stops', () => {
    const rain = car(exterior());
    run(rain, 5, 1, false);
    const before = { ...rain.state };
    run(rain, 5, 0, false);
    expect(rain.state).toEqual(before);
  });

  it('starts full when the car was already out in the rain', () => {
    const root = exterior(), rain = car(root, { mode: 'npc', startWet: true, startPhase: 0.25 });
    expect(rain.state).toEqual({ windshieldDrops: 150, bodyBeads: 40, wiperPhase: 0.25 });
    expect(drawn(meshes(root)[0]!)).toHaveLength(190);
  });

  it('turns both arms with the sweep that clears the drops', () => {
    const root = exterior(), rain = car(root);
    const { sweepRad } = windshields.sedan;
    for (let i = 0; i < 5; i++) {
      rain.step(0.13, 0, true);
      for (const name of ['WiperArmLeft', 'WiperArmRight']) {
        const turned = REST.angleTo(root.getObjectByName(name)!.quaternion);
        expect(turned).toBeCloseTo(wiperAngleRad(rain.state.wiperPhase, sweepRad), 5);
      }
    }
    expect(rain.state.wiperPhase).toBeCloseTo(0.65, 6);
  });

  it('wipes only the windshield', () => {
    const rain = car(exterior(), { startWet: true });
    run(rain, 1, 0, true);
    expect(rain.state.windshieldDrops).toBeLessThan(75);
    expect(rain.state.bodyBeads).toBe(40);
  });

  it('sweeps on a dry drive without drawing any beads', () => {
    const root = exterior(), rain = car(root, { layout: [] });
    run(rain, 0.5, 0, true);
    expect(meshes(root)).toHaveLength(0);
    expect(REST.angleTo(root.getObjectByName('WiperArmLeft')!.quaternion)).toBeGreaterThan(1);
    rain.setDetailVisible(false);
    rain.dispose();
  });

  it('still clears drops on a model without wiper arms', () => {
    const rain = car(exterior(false), { startWet: true });
    run(rain, 1, 0, true);
    expect(rain.state.windshieldDrops).toBeLessThan(75);
  });

  it('draws a parked car once and never updates it', () => {
    const root = exterior(), rain = car(root, { mode: 'parked', startWet: true });
    expect(meshes(root)).toHaveLength(1);
    expect(meshes(root)[0]!.count).toBe(190);
    run(rain, 1, 1, true);
    expect(rain.state).toEqual({ windshieldDrops: 150, bodyBeads: 40, wiperPhase: 0 });
    expect(root.getObjectByName('WiperArmLeft')!.quaternion.angleTo(REST)).toBeCloseTo(0, 6);
    const dry = exterior();
    car(dry, { mode: 'parked' });
    expect(meshes(dry)).toHaveLength(0);
  });

  it('hides and shows its beads and wiper arms', () => {
    const root = exterior(), rain = car(root, { startWet: true });
    rain.setDetailVisible(false);
    expect(meshes(root).every((mesh) => !mesh.visible)).toBe(true);
    expect(root.getObjectByName('WiperArmLeft')!.visible).toBe(false);
    rain.setDetailVisible(true);
    expect(meshes(root).every((mesh) => mesh.visible)).toBe(true);
    expect(root.getObjectByName('WiperArmLeft')!.visible).toBe(true);
    rain.setDetailVisible(false);
    rain.dispose();
    expect(root.getObjectByName('WiperArmLeft')!.visible).toBe(true);
  });

  it('leaves hidden drops alone and shows them as a car in view would when it comes near', () => {
    /** The same drops every time. */
    const seeded = () => { let i = 0; return () => (++i * 0.618034) % 1; };
    const root = exterior(), nearRoot = exterior();
    const far = car(root, { mode: 'npc', startWet: true, random: seeded() });
    const near = car(nearRoot, { mode: 'npc', startWet: true, random: seeded() });
    const { instanceMatrix } = meshes(root)[0]!;
    far.setDetailVisible(false);
    const { version } = instanceMatrix;
    run(far, 2, 1, true);
    run(near, 2, 1, true);
    expect(far.state).toEqual(near.state);
    expect(instanceMatrix.version).toBe(version);

    far.setDetailVisible(true);
    expect(instanceMatrix.version).toBe(version + 1);
    expect(meshes(root)[0]!.count).toBe(meshes(nearRoot)[0]!.count);
    expect(drawn(meshes(root)[0]!)).toEqual(drawn(meshes(nearRoot)[0]!));
    // Nothing landed or was wiped since: shown again, nothing to do.
    far.setDetailVisible(true);
    expect(instanceMatrix.version).toBe(version + 1);
  });

  it('leaves the car as it found it', () => {
    const root = exterior(), rain = car(root, { startWet: true });
    run(rain, 0.4, 1, true);
    rain.dispose();
    expect(every(root)).toHaveLength(0);
    for (const name of ['WiperArmLeft', 'WiperArmRight']) {
      expect(root.getObjectByName(name)!.quaternion.toArray()).toEqual(REST.toArray());
    }
  });
});

describe('rain in one picture (#229)', () => {
  /** A car's worth of paint and windows: beads all over a box, a third of them on glass. */
  const box: readonly Bead[] = Array.from({ length: 600 }, (_, i) => {
    const [u, v] = [(i * 0.618034) % 1 * 2 - 1, (i * 0.381) % 1 * 2 - 1], side = i % 2 ? 1 : -1;
    const faces: readonly Pick<Bead, 'position' | 'normal'>[] = [
      { position: [side * 0.9, v * 0.5, u * 2], normal: [side, 0, 0] },
      { position: [v * 0.9, 0.5, u * 2], normal: [0, 1, 0] },
      { position: [u * 0.9, v * 0.5, side * 2], normal: [0, 0, side] },
    ];
    return { ...faces[i % 3]!, radiusM: 0.003 + (i % 4) * 0.001, onGlass: i % 9 < 3 };
  });
  const eyes = new Box3(new Vector3(-0.5, 0.1, -0.2), new Vector3(0, 0.3, 0.3));
  const heightPx = 1080;
  function camera(name: string, at: [number, number, number], to: [number, number, number], fov = 60) {
    const made = new PerspectiveCamera(fov, 16 / 9, 0.05, 100);
    made.name = name;
    made.position.set(...at);
    made.lookAt(...to);
    made.updateMatrixWorld();
    return made;
  }
  const visible = (root: Object3D) => every(root).filter((mesh) => mesh.visible && mesh.count > 0);
  /** Each bead that this camera can make out: in its picture, and on glass or on paint that faces it. */
  const inSight = (from: PerspectiveCamera) => box.filter(({ position, normal, onGlass }) => {
    const at = new Vector3(...position), ndc = at.clone().project(from);
    return Math.abs(ndc.x) < 1 && Math.abs(ndc.y) < 1 && Math.abs(ndc.z) < 1 &&
      (onGlass || from.position.clone().sub(at).dot(new Vector3(...normal)) > 0);
  });
  const leftOut = (root: Object3D, from: PerspectiveCamera) => {
    const places = visible(root).flatMap(drawn);
    // The beads stand half a millimetre off the surface.
    return inSight(from).filter(({ position }) =>
      !places.some((place) => place.distanceTo(new Vector3(...position)) < 0.001));
  };

  const ownCameras = [
    camera('driver-camera', [-0.4, 0.2, 0], [-0.4, 0, -5]), camera('driver-camera', [-0.1, 0.25, 0.2], [3, -0.5, 2], 80),
    camera('mirror-left-camera', [-1, 0.1, -0.7], [-1.4, 0, 5], 30), camera('mirror-right-camera', [1, 0.1, -0.7], [1.4, 0, 5], 30),
    camera('mirror-rear-camera', [0, 0.4, -0.3], [0, 0.2, 5], 25), camera('reversing-camera', [0, 0, 2.1], [0, -1, 4], 100),
  ];

  it.each(ownCameras.map((from) => [from.name, from] as const))(
    'draws from the %s every drop of the learner\'s car that can show, in one call, and fewer than all', (_, from) => {
      const root = exterior(), rain = car(root, { layout: box, startWet: true, eyes });
      rain.fit(pictureOf(from, heightPx));
      expect(visible(root).length).toBeLessThanOrEqual(1);
      expect(leftOut(root, from)).toEqual([]);
      expect(visible(root).reduce((sum, mesh) => sum + mesh.count, 0)).toBeLessThan(box.length + MAX_DROPS);
    });

  it('draws every drop from outside, also while the car is still getting wet', () => {
    const root = exterior(), rain = car(root, { layout: box, eyes });
    const from = camera('chase-camera', [0, 2, 6], [0, 0, 0]);
    run(rain, 6, 1, false);
    rain.fit(pictureOf(from, heightPx));
    const some = visible(root).flatMap(drawn).length;
    expect(some).toBe(rain.state.windshieldDrops + rain.state.bodyBeads);
    expect(some).toBeLessThan(box.length);
    run(rain, 8, 1, false);
    rain.fit(pictureOf(ownCameras[2]!, heightPx));
    rain.fit(pictureOf(from, heightPx));
    expect(visible(root)).toHaveLength(1);
    expect(visible(root).flatMap(drawn)).toHaveLength(box.length + MAX_DROPS);
  });

  it('keeps every drop where it landed when the last one has fallen', () => {
    const root = exterior(), rain = car(root, { layout: box, eyes });
    run(rain, 20, 1, false);
    const sorted = (owner: Object3D) => drawn(meshes(owner)[0]!).slice(MAX_DROPS)
      .sort((one, other) => one.x - other.x || one.y - other.y || one.z - other.z);
    const startedWet = exterior();
    car(startedWet, { layout: box, startWet: true });
    expect(sorted(root)).toEqual(sorted(startedWet));
  });

  it('works out a mirror again only when it has moved against the car', () => {
    const root = exterior(), rain = car(root, { layout: box, startWet: true, eyes });
    const from = camera('mirror-left-camera', [-1, 0.1, -0.7], [-1.4, 0, 5], 30);
    rain.fit(pictureOf(from, heightPx));
    const [mesh] = visible(root), { version } = mesh!.instanceMatrix;
    expect(mesh!.name).toBe('rain-beads-mirror-left-camera');
    rain.fit(pictureOf(ownCameras[0]!, heightPx));
    expect(mesh!.visible).toBe(false);
    // The car drives on and takes its mirror along.
    for (const node of [root, from]) {
      node.position.z -= 7;
      node.updateMatrixWorld();
    }
    rain.fit(pictureOf(from, heightPx));
    expect(mesh!.visible).toBe(true);
    expect(mesh!.instanceMatrix.version).toBe(version);
    from.rotateY(-0.1);
    from.updateMatrixWorld();
    rain.fit(pictureOf(from, heightPx));
    expect(mesh!.instanceMatrix.version).toBe(version + 1);
  });

  it.each([['npc', 1.5, 54], ['npc', 8, 18], ['parked', 1.5, 54], ['parked', 8, 18]] as const)(
    'draws the drops of a %s car %s m away with %s corners each', (mode, distanceM, corners) => {
      const root = exterior(), rain = car(root, { mode, layout: box, startWet: true });
      rain.fit(pictureOf(camera('driver-camera', [0, 0, 2 + distanceM], [0, 0, 0]), heightPx));
      expect(visible(root)).toHaveLength(1);
      expect(visible(root)[0]!.geometry.drawRange.count).toBe(corners);
    });

  it('draws none that are out of the picture, or too small in it', () => {
    const root = exterior(), rain = car(root, { mode: 'npc', layout: box, startWet: true });
    const shownFrom = (from: PerspectiveCamera, px = heightPx) => {
      rain.fit(pictureOf(from, px));
      return visible(root).length;
    };
    expect(shownFrom(camera('driver-camera', [0, 0, 8], [0, 0, 0]))).toBe(1);
    expect(shownFrom(camera('driver-camera', [0, 0, 8], [0, 0, 20]))).toBe(0);
    expect(shownFrom(camera('mirror-left-camera', [0, 0, 8], [0, 0, 0]), 60)).toBe(0);
    rain.setDetailVisible(false);
    expect(shownFrom(camera('driver-camera', [0, 0, 8], [0, 0, 0]))).toBe(0);
  });
});
