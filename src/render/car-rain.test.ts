import { Euler, Group, InstancedMesh, Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { windshields } from '../vehicle/asset-contract';
import type { Bead } from './bead-layout';
import { createCarRain, type CarRainOptions } from './car-rain';
import { MAX_DROPS, wiperAngleRad } from './windshield-drops';

const REST = new Quaternion().setFromEuler(new Euler(0.6, 0, 0.06));
const layout: readonly Bead[] = Array.from({ length: 40 }, (_, i) =>
  ({ position: [i / 40, 0, 0], normal: [0, 1, 0], radiusM: 0.003 }));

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

const meshes = (root: Object3D) => root.children.filter((node) => node instanceof InstancedMesh) as InstancedMesh[];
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
    expect(meshes(root)[0]!.boundingSphere).toBe(boundingSphere);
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
    expect(meshes(root)).toHaveLength(0);
    for (const name of ['WiperArmLeft', 'WiperArmRight']) {
      expect(root.getObjectByName(name)!.quaternion.toArray()).toEqual(REST.toArray());
    }
  });
});
