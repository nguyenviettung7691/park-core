import { InstancedMesh, Matrix4, Mesh, Object3D, PerspectiveCamera, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadVehicleGlb } from '../test/vehicle-glb';
import { readGlassPanes, windscreenPane, type GlassPane } from './cabin-glass';
import { emptyDrops, type DropsState } from './windscreen';
import { createWindscreenScene } from './windscreen-scene';

let pane: GlassPane;
beforeAll(async () => { pane = windscreenPane(readGlassPanes(await loadVehicleGlb('sedan')))!; });

function camera(name: string) {
  const value = new PerspectiveCamera();
  value.name = name;
  return value;
}

function setup() {
  const vehicle = new Object3D();
  const glass = createWindscreenScene(vehicle, pane);
  const group = vehicle.getObjectByName('windscreen')!;
  return { vehicle, glass, group,
    drops: group.getObjectByName('windscreen-drops') as InstancedMesh,
    blades: group.getObjectByName('windscreen-blades') as Mesh };
}

/** Distance behind the glass (towards the driver) and position across it, for a point. */
function onPane(point: Vector3) {
  const [bottomLeft, bottomRight, , topLeft] = pane;
  const up = topLeft.clone().sub(bottomLeft).setX(0).normalize();
  const inward = bottomRight.clone().sub(bottomLeft).normalize().cross(up);
  const from = point.clone().sub(bottomLeft);
  return { depth: from.dot(inward), up: from.dot(up), height: topLeft.clone().sub(bottomLeft).setX(0).length() };
}

const corners: DropsState = {
  ...emptyDrops(),
  drops: [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]].map(([x, y]) => ({ x: x!, y: y!, radiusPx: 3 })),
};

describe('createWindscreenScene', () => {
  it('lays every drop on the driver side of the glass, within its edges', () => {
    const { glass, drops } = setup();
    glass.update(corners);
    expect(drops.count).toBe(5);
    const matrix = new Matrix4();
    const points = corners.drops.map((_, index) => {
      drops.getMatrixAt(index, matrix);
      return new Vector3().setFromMatrixPosition(matrix);
    });
    for (const point of points) {
      const { depth, up, height } = onPane(point);
      expect(depth).toBeCloseTo(0.004, 4);
      expect(up).toBeGreaterThan(-0.01);
      expect(up).toBeLessThan(height + 0.01);
    }
    // x runs left to right and y top to bottom, as the driver sees the glass.
    expect(points[0]!.x).toBeLessThan(points[1]!.x);
    expect(points[0]!.y).toBeGreaterThan(points[2]!.y);
  });

  it('keeps the blades on the glass mid-stroke and draws none while parked', () => {
    const { glass, blades } = setup();
    glass.update(emptyDrops());
    expect(blades.visible).toBe(false);
    for (const phase of [0.1, 0.25, 0.5, 0.75]) {
      glass.update({ ...emptyDrops(), wiper: { phase, on: true } });
      const { count } = blades.geometry.drawRange;
      const index = blades.geometry.getIndex()!;
      const position = blades.geometry.getAttribute('position');
      for (let i = 0; i < count; i++) {
        const { depth, up, height } = onPane(new Vector3().fromBufferAttribute(position, index.getX(i)));
        expect(Math.abs(depth - 0.004)).toBeLessThan(0.001);
        expect(up).toBeGreaterThan(-0.02);
        expect(up).toBeLessThan(height + 0.02);
      }
    }
    glass.update({ ...emptyDrops(), wiper: { phase: 0.25, on: true } });
    expect(blades.visible).toBe(true);
    expect(blades.geometry.drawRange.count).toBeGreaterThan(0);
  });

  it('shows only to the driver', () => {
    const { glass, group } = setup();
    glass.beforeView(camera('driver-camera'));
    expect(group.visible).toBe(true);
    for (const name of ['chase-camera', 'mirror-rear-camera', 'overhead-camera']) {
      glass.beforeView(camera(name));
      expect(group.visible, name).toBe(false);
    }
  });

  it('leaves the vehicle as it was on dispose, and adds nothing without a windscreen', () => {
    const { vehicle, glass } = setup();
    glass.dispose();
    expect(vehicle.children).toHaveLength(0);
    const none = createWindscreenScene(vehicle, null);
    none.update(corners);
    none.beforeView(camera('driver-camera'));
    expect(vehicle.children).toHaveLength(0);
    none.dispose();
  });
});
