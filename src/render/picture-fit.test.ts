import { Box3, Camera, Matrix4, OrthographicCamera, PerspectiveCamera, Scene, Vector3, type Vector4, type WebGLRenderer } from 'three';
import { expect, it } from 'vitest';
import { fitEveryPicture, pictureOf } from './picture-fit';

const box = new Box3(new Vector3(-1, 0, -2), new Vector3(1, 1.5, 2));

function camera(fov: number, z: number): PerspectiveCamera {
  const made = new PerspectiveCamera(fov, 16 / 9, 0.1, 100);
  made.position.set(0, 1, z);
  made.updateMatrixWorld();
  return made;
}

it('tells how long a metre is at the nearest point of a thing, at any viewing angle', () => {
  for (const fov of [50, 60, 80]) {
    for (const turn of [0, 0.7, Math.PI / 2]) {
      const from = camera(fov, 12), place = new Matrix4().makeRotationY(turn).setPosition(0.5, 0, -3);
      const nearest = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(box[i & 1 ? 'max' : 'min'].x,
        box[i & 2 ? 'max' : 'min'].y, box[i & 4 ? 'max' : 'min'].z).applyMatrix4(place)).sort((a, b) => b.z - a.z)[0]!;
      const above = nearest.clone().setY(nearest.y + 1).project(from).y - nearest.clone().project(from).y;
      expect(pictureOf(from, 1440).pxPerM(box, place)).toBeCloseTo(above * 1440 / 2, 6);
    }
  }
});

it('has no largest size for what reaches the camera, and one size at any distance when seen from above', () => {
  expect(pictureOf(camera(60, 1.5), 1080).pxPerM(box, new Matrix4())).toBe(Infinity);
  const above = new OrthographicCamera(-5, 5, 5, -5, 0, 50);
  above.position.set(0, 20, 0);
  above.lookAt(0, 0, 0);
  above.updateMatrixWorld();
  for (const y of [0, 5, -20]) {
    expect(pictureOf(above, 500).pxPerM(box, new Matrix4().makeTranslation(0, y, 0))).toBeCloseTo(50, 9);
  }
});

it('leaves out only what is beside the picture', () => {
  const picture = pictureOf(camera(60, 10), 1080);
  expect(picture.shows(box, new Matrix4())).toBe(true);
  expect(picture.shows(box, new Matrix4().makeTranslation(0, 0, 20))).toBe(false);
  expect(picture.shows(box, new Matrix4().makeTranslation(30, 0, 0))).toBe(false);
});

it('asks before every picture, with the height of that picture', () => {
  const scene = new Scene(), asked: (readonly [string, number])[] = [];
  fitEveryPicture(scene, [({ camera: { name }, pxPerM }) => {
    asked.push([name, Math.round(pxPerM(box, new Matrix4().makeTranslation(0, 0, -2)))]);
  }]);
  for (const [name, heightPx] of [['main', 1000], ['mirror', 100]] as const) {
    const from = camera(90, 10);
    from.name = name;
    const renderer = { getCurrentViewport: (target: Vector4) => target.set(0, 0, 1, heightPx) } as unknown as WebGLRenderer;
    (scene.onBeforeRender as (renderer: WebGLRenderer, scene: Scene, camera: Camera) => void)(renderer, scene, from);
  }
  expect(asked).toEqual([['main', 50], ['mirror', 5]]);
});
