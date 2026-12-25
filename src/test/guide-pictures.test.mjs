import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { sameLook } from '../../tools/guide/pictures.mjs';
import { SHOTS } from '../../tools/guide/shots.mjs';
import { around, markerBox, requireInside, withMargin } from '../../tests/guide/frame';
import { partBoxes } from '../../tests/guide/scene-boxes';
import { STAGE_IDS } from '../lessons/stage-ids';
import { ENVIRONMENT_IDS } from '../world/environments';
import { STATES } from '../../tests/guide/states';

function picture(width = 1280, height = 720, value = 100) {
  return { width, height, data: new Uint8ClampedArray(width * height * 4).fill(value) };
}

/** Raises red, green and blue by `by` in a rectangle. */
function raise(image, by, [left, top, width, height] = [0, 0, image.width, image.height]) {
  for (let y = top; y < top + height; y++) {
    for (let x = left; x < left + width; x++) {
      for (let channel = 0; channel < 3; channel++) image.data[(y * image.width + x) * 4 + channel] += by;
    }
  }
  return image;
}

describe('sameLook', () => {
  it('accepts identical pictures', () => {
    expect(sameLook(picture(), picture())).toBe(true);
  });

  it('accepts noise of 1 in every pixel', () => {
    expect(sameLook(picture(), raise(picture(), 1))).toBe(true);
  });

  it('rejects one changed 16×16 block in a large picture', () => {
    expect(sameLook(picture(), raise(picture(), 40, [640, 352, 16, 16]))).toBe(false);
  });

  it('allows a block mean of 4 and no more', () => {
    expect(sameLook(picture(), raise(picture(), 4, [0, 0, 16, 16]))).toBe(true);
    expect(sameLook(picture(), raise(picture(), 5, [0, 0, 16, 16]))).toBe(false);
  });

  // The dot under one letter of grey text: its block's mean moves by only 2 to 3.
  it('rejects a pixel that changed strongly, however small the block mean', () => {
    expect(sameLook(picture(), raise(picture(), 28, [643, 355, 1, 1]))).toBe(false);
    expect(sameLook(raise(picture(), 60, [643, 355, 2, 2]), picture())).toBe(false);
  });

  // Two captures of one state: the edges of a drawing, 9 pixels in a block by up to 23.
  it('accepts the noise measured at the edges of a drawing', () => {
    expect(sameLook(picture(), raise(raise(picture(), 1), 22, [640, 352, 3, 3]))).toBe(true);
  });

  it('judges the partial blocks at the right and bottom edges on their own pixels', () => {
    for (const corner of [[32, 0, 4, 16], [0, 32, 16, 4], [32, 32, 4, 4]]) {
      expect(sameLook(picture(36, 36), raise(picture(36, 36), 40, corner)), String(corner)).toBe(false);
    }
  });

  it('rejects different sizes', () => {
    expect(sameLook(picture(), picture(1280, 719))).toBe(false);
    expect(sameLook(picture(32, 16), picture(16, 32))).toBe(false);
  });
});

describe('around', () => {
  it('is the one box itself', () => {
    expect(around([{ x: 10, y: 20, width: 30, height: 40 }])).toEqual({ x: 10, y: 20, width: 30, height: 40 });
  });

  it('holds every box', () => {
    expect(around([{ x: 10, y: 50, width: 30, height: 40 }, { x: 20, y: 5, width: 100, height: 10 }]))
      .toEqual({ x: 10, y: 5, width: 110, height: 85 });
  });
});

describe('requireInside', () => {
  const frame = { x: 100, y: 100, width: 400, height: 300 };
  const at = (x, y, width = 10, height = 10) => () => requireInside('Picture "a": marker 1', { x, y, width, height }, frame);

  it('accepts a box inside the frame, edges included', () => {
    expect(at(100, 100, 400, 300)).not.toThrow();
    // Layout gives fractions of a pixel.
    expect(at(99.6, 100, 400.8, 300)).not.toThrow();
  });

  it.each([['left', 80, 200], ['right', 495, 200], ['above', 200, 80], ['below', 200, 395]])(
    'rejects a box that crosses the %s edge, naming it', (_, x, y) => {
      expect(at(x, y)).toThrow('Picture "a": marker 1 is outside the frame');
    });
});

describe('withMargin', () => {
  it('grows by the same on every side', () => {
    expect(withMargin({ x: 50, y: 30, width: 20, height: 10 }, 8)).toEqual({ x: 42, y: 22, width: 36, height: 26 });
  });
});

describe('markerBox', () => {
  const box = { x: 100, y: 50, width: 40, height: 20 };

  it('sits mostly outside the top-left corner by default', () => {
    const { x, y, width, height } = markerBox(box, 'corner', 10);
    expect([x, y, width, height]).toEqual([93, 43, 10, 10]);
  });

  it('sits clear of the element above or below its middle', () => {
    expect(markerBox(box, 'above', 10)).toEqual({ x: 115, y: 38, width: 10, height: 10 });
    expect(markerBox(box, 'below', 10)).toEqual({ x: 115, y: 72, width: 10, height: 10 });
  });
});

describe('partBoxes', () => {
  const screen = { width: 200, height: 100 };

  /** The learner's car with a lamp 10 m ahead of the camera, and another car with the same lamp. */
  function street() {
    const block = (name, size, position, material = {}) => {
      const mesh = new Mesh(new BoxGeometry(...size), new MeshBasicMaterial(material));
      mesh.name = name;
      mesh.position.set(...position);
      return mesh;
    };
    const scene = new Scene();
    const cockpit = new Group();
    cockpit.name = 'Cockpit';
    const lamp = block('SeatbeltLamp', [2, 1, 0.001], [0, 0, -10]);
    cockpit.add(lamp);
    const car = new Group().add(cockpit);
    scene.add(new Group().add(block('SeatbeltLamp', [1, 1, 1], [5, 0, -20])), car);
    const camera = new PerspectiveCamera(90, 2, 0.1, 100);
    camera.updateMatrixWorld();
    const boxes = (names = ['SeatbeltLamp']) => {
      // As drawing the scene does.
      scene.updateMatrixWorld();
      return partBoxes(scene, camera, names, screen);
    };
    return { scene, car, lamp, block, boxes };
  }

  it('finds the part on the screen, wherever the car is', () => {
    const { car, boxes } = street();
    const [box] = boxes();
    expect(box.x).toBeCloseTo(95, 1);
    expect(box.y).toBeCloseTo(47.5, 1);
    expect(box.width).toBeCloseTo(10, 1);
    expect(box.height).toBeCloseTo(5, 1);
    car.position.x = 2;
    expect(boxes()[0].x).toBeCloseTo(105, 1);
  });

  it('names a part that is missing, off or behind the camera', () => {
    const { car, lamp, boxes } = street();
    expect(() => boxes(['WiperLamp'])).toThrow('the car has no part "WiperLamp"');
    lamp.parent.visible = false;
    expect(() => boxes()).toThrow('"SeatbeltLamp" is not lit or not shown');
    lamp.parent.visible = true;
    car.position.z = 20;
    expect(() => boxes()).toThrow('"SeatbeltLamp" is behind the camera');
  });

  it('names a part with something in front of it, but looks through glass and hidden things', () => {
    const { scene, block, boxes } = street();
    const wheel = block('SteeringWheel', [1, 1, 1], [0, 0, -5], { transparent: true });
    scene.add(wheel);
    expect(boxes).not.toThrow();
    wheel.material.transparent = false;
    expect(() => boxes()).toThrow('"SeatbeltLamp" is hidden');
    wheel.visible = false;
    expect(boxes).not.toThrow();
  });
});

describe('SHOTS', () => {
  const selector = expect.stringMatching(/\S/);

  it('has unique ids that can name a picture file', () => {
    const ids = SHOTS.map((shot) => shot.id);
    expect(ids).toEqual([...new Set(ids)]);
    for (const id of ids) expect(id).toMatch(/^[\w-]+$/);
  });

  it.each(SHOTS)('$id is well formed', (shot) => {
    expect(['ui', 'drive', 'fixture']).toContain(shot.group);
    expect(Object.keys(STATES)).toContain(shot.state);
    // The maps are printed two in a row, so they need fewer pixels.
    expect(shot.id.startsWith('map-') ? [640] : [1280, 800]).toContain(shot.width);
    expect(shot.window).toEqual([expect.any(Number), expect.any(Number)]);
    if (shot.zoom !== undefined) expect(shot.zoom).toBe(2);
    if (shot.crop !== undefined) expect(shot.crop).toEqual(selector);
    if (shot.markers !== undefined) {
      expect(shot.markers.length).toBeGreaterThan(0);
      expect(shot.markers.map((marker) => marker.selector ?? marker)).toEqual(shot.markers.map(() => selector));
    }
  });

  it('has a picture of every lesson and every map', () => {
    const ids = SHOTS.map((shot) => shot.id);
    expect(ids).toEqual(expect.arrayContaining(STAGE_IDS.map((stage) => `lesson-${stage}`)));
    expect(ids).toEqual(expect.arrayContaining(ENVIRONMENT_IDS.map((map) => `map-${map}`)));
  });
});
