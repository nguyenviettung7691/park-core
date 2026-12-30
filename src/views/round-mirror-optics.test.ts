import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Vec3Data } from '../contracts';
import { RIM_TURN_DEG, spotShowing } from '../test/round-mirror-spot';
import type { RoundMirror } from '../world/maps/layout';
import { aimRoundMirror, ballOf, bounce } from './round-mirror-optics';

/** At the origin, looking along +Z. */
const mirror: RoundMirror = { at: [0, 2.5, 0], look: [0, 1], glassM: 0.4 };
/** Whoever faces the mirror looks along -Z, with +X on their right. */
const right = ({ x }: Vector3) => x;
const eyes: readonly Vec3Data[] = [[0, 1.2, 10], [-6, 1.2, 6], [7, 1.4, 8], [1, 1.2, 4], [-3, 1.2, 24]];
const points: readonly Vec3Data[] = [
  [0, 0.7, 12], [5, 0.7, 9], [-5, 0.7, 9], [3, 0.3, 6], [-2, 0, 5], [-3, 0.7, 20], [6, 1, 15], [-10, 1, 12], [1, 0.5, 4.5],
];

describe('the worked-out spot itself', () => {
  it('shows a thing on its own side, as every mirror does', () => {
    const eye: Vec3Data = [0, 1.2, 10];
    expect(right(spotShowing(mirror, eye, [3, 0.7, 9])!)).toBeGreaterThan(0.05);
    expect(right(spotShowing(mirror, eye, [-3, 0.7, 9])!)).toBeLessThan(-0.05);
  });

  it('shows a car as small as the textbook says for a ball of that size', () => {
    const eyeM = 10, carM = 15, half = 0.9;
    const edge = (side: number) => spotShowing(mirror, [0, 2.5, eyeM], [side * half, 2.5, carM])!;
    const [a, b] = [edge(-1), edge(1)];
    // The image stands behind the glass, as wide as f / (d + f) of the thing, with f half the ball's radius.
    const focalM = 0.4 / Math.sin(RIM_TURN_DEG * Math.PI / 180) / 2;
    const widthM = 2 * half * focalM / (carM + focalM), behindM = carM * focalM / (carM + focalM);
    expect((b.x - a.x) / widthM).toBeCloseTo(eyeM / (eyeM + behindM), 2);
  });
});

describe('ballOf and bounce (#202)', () => {
  it('sends the look of every eye on from the glass as the law of reflection says', () => {
    let seen = 0;
    for (const eye of eyes) for (const point of points) {
      const spot = spotShowing(mirror, eye, point);
      if (!spot) continue;
      seen += 1;
      const { at, way } = bounce(ballOf(mirror), new Vector3(...eye), spot);
      expect(at.distanceTo(spot)).toBeLessThan(1e-4);
      expect(way.angleTo(new Vector3(...point).sub(spot))).toBeLessThan(1e-4);
    }
    expect(seen).toBeGreaterThan(15);
  });

  it('has the rim of the glass where the map has it, and its middle bulging towards the road', () => {
    const { center, radiusM, bulgeM } = ballOf(mirror);
    for (const [x, y] of [[0.4, 0], [-0.4, 0], [0, 0.4], [0.4 * Math.SQRT1_2, 0.4 * Math.SQRT1_2]] as const) {
      expect(new Vector3(x, 2.5 + y, 0).distanceTo(center)).toBeCloseTo(radiusM, 9);
    }
    expect(center.z + radiusM).toBeCloseTo(bulgeM, 9);
    expect(bulgeM).toBeGreaterThan(0.05);
    expect(bulgeM).toBeLessThan(0.1);
  });
});

describe('aimRoundMirror (#202)', () => {
  const aim = (eye: Vec3Data) => {
    const camera = new PerspectiveCamera();
    expect(aimRoundMirror(camera, mirror, new Vector3(...eye), 100)).toBe(true);
    camera.updateMatrixWorld(true);
    return camera;
  };

  it.each(eyes)('has all in its picture that an eye at %s, %s, %s sees in the glass, and little more', (...eye) => {
    const camera = aim(eye), ball = ballOf(mirror);
    /** How far out in the picture the rim looks, for an eye that has moved on towards the mirror: 1 is its edge. */
    const widest = (movedM: number) => {
      const from = new Vector3(...eye);
      from.addScaledVector(new Vector3(-from.x, 0, -from.z).normalize(), movedM);
      return Math.max(...Array.from({ length: 32 }, (_, i) => {
        const angle = i * Math.PI / 16;
        const { at, way } = bounce(ball, from, new Vector3(0.4 * Math.cos(angle), 2.5 + 0.4 * Math.sin(angle), 0));
        const { x, y } = at.addScaledVector(way, 9).project(camera);
        return Math.max(Math.abs(x), Math.abs(y));
      }));
    };
    expect(widest(0)).toBeGreaterThan(0.8);
    // A tenth of a second at 11 km/h, up to the next picture.
    expect(widest(0.3)).toBeLessThan(1);
  });

  it('has things in the picture where the glass looks for them, from 4 m away on', () => {
    let seen = 0;
    for (const eye of eyes) {
      const camera = aim(eye);
      for (const point of points) {
        const spot = spotShowing(mirror, eye, point), to = new Vector3(...point);
        if (!spot || to.distanceTo(new Vector3(...mirror.at)) < 4) continue;
        seen += 1;
        // The glass looks 9 m along the bounced look: right for things at that distance, nearly so for all others.
        const { at, way } = bounce(ballOf(mirror), new Vector3(...eye), spot);
        const looked = at.addScaledVector(way, 9).project(camera), drawn = to.project(camera);
        expect(Math.hypot(looked.x - drawn.x, looked.y - drawn.y), `${point} from ${eye}`).toBeLessThan(0.08);
      }
    }
    expect(seen).toBeGreaterThan(12);
  });

  it('keeps the picture upright', () => {
    const camera = aim([-6, 1.2, 6]);
    const [foot, head] = [new Vector3(4, 0, 9), new Vector3(4, 1.7, 9)].map((p) => p.project(camera)) as [Vector3, Vector3];
    expect(head.y).toBeGreaterThan(foot.y + 0.05);
    expect(Math.abs(head.x - foot.x)).toBeLessThan(0.05);
  });

  it('has nothing to show to an eye behind the glass or level with it', () => {
    const camera = new PerspectiveCamera();
    expect(aimRoundMirror(camera, mirror, new Vector3(0, 1.2, -3), 100)).toBe(false);
    expect(aimRoundMirror(camera, mirror, new Vector3(5, 2.5, 0), 100)).toBe(false);
  });
});
