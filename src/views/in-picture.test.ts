import { BoxGeometry, Group, InstancedMesh, LOD, Mesh, MeshBasicMaterial, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { canShow, plainParts } from './in-picture';

const material = new MeshBasicMaterial();
/** At the origin, looking along -Z, 45° to each side. */
const makeCamera = () => {
  const camera = new PerspectiveCamera(90, 1, 0.1, 100);
  camera.updateMatrixWorld();
  return camera;
};
const place = (size: readonly [number, number, number], at: readonly [number, number, number], turnRad = 0) => {
  const mesh = new Mesh(new BoxGeometry(...size), material);
  mesh.position.set(...at);
  mesh.rotation.y = turnRad;
  mesh.updateMatrixWorld();
  return mesh;
};

describe('canShow', () => {
  it.each([
    ['ahead', [1, 1, 1], [0, 0, -10], 0, true],
    ['behind the camera', [1, 1, 1], [0, 0, 10], 0, false],
    ['beside the picture', [1, 1, 1], [15, 0, -10], 0, false],
    ['with one corner in the picture', [1, 1, 1], [10.4, 0, -10], 0, true],
    ['past the far end', [1, 1, 1], [0, 0, -110], 0, false],
    ['round the camera', [4, 4, 4], [0, 0, 0], 0, true],
    // A ball round it would reach far into the picture.
    ['long and thin, along the edge of the picture', [0.1, 0.1, 20], [12, 0, -10], -Math.PI / 4, false],
    ['the same, across the edge', [0.1, 0.1, 20], [12, 0, -10], Math.PI / 4, true],
  ] as const)('knows a part %s', (_where, size, at, turnRad, shows) => {
    expect(canShow(place(size, at, turnRad), makeCamera())).toBe(shows);
  });

  it('goes by where the part and the camera stand now', () => {
    const car = new Group(), camera = makeCamera(), part = place([1, 1, 1], [0, 0, -10]);
    car.add(part);
    car.position.x = 30;
    car.updateMatrixWorld();
    expect(canShow(part, camera)).toBe(false);
    camera.position.x = 30;
    camera.updateMatrixWorld();
    expect(canShow(part, camera)).toBe(true);
  });
});

describe('plainParts', () => {
  it('lists the parts of a car, but not the lamps and the raindrops, which draw past their boxes', () => {
    const car = new Group(), inside = new Group(), lamps = new LOD();
    const body = place([1, 1, 1], [0, 0, 0]), wheel = place([1, 1, 1], [0, 0, 0]);
    lamps.add(place([1, 1, 1], [0, 0, 0]));
    inside.add(wheel);
    car.add(body, inside, lamps, new InstancedMesh(new BoxGeometry(), material, 3));
    expect(plainParts(car)).toEqual([body, wheel]);
  });
});
