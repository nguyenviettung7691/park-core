// SPDX-License-Identifier: CC-BY-NC-4.0
// Which faces of something drawn nobody can ever see, as the rest of it closes round them (issue #117).

/**
 * Directions to look from, evenly spread over the sphere, in rings: neighbours follow each other, as the same
 * face mostly hides both.
 */
const LOOKS = Array.from({ length: 24 }, (_, ring) => {
  const up = Math.PI * (ring + 0.5) / 24, r = Math.sin(up), count = Math.max(4, Math.round(38 * r));
  return Array.from({ length: count }, (_look, i) => {
    const angle = 2 * Math.PI * (i + 0.5) / count;
    return [r * Math.cos(angle), Math.cos(up), r * Math.sin(angle)];
  });
}).flat();
/** A few of them from all round, to find most of what is seen at once. */
const GLANCES = LOOKS.filter((_, i) => i % 23 === 0);
/**
 * Under this height a face is not looked at from below. The chase camera can sink lower while the learner
 * looks up, and may then see into something whose underside is left out.
 */
const LOW_M = 0.6;

/** A triangle of a face as its first corner and the ways from there to the other two, in plain numbers for speed. */
const triangle = (face, [ax, ay, az], b, c) => ({ face, ax, ay, az, bx: b[0] - ax, by: b[1] - ay, bz: b[2] - az,
  cx: c[0] - ax, cy: c[1] - ay, cz: c[2] - az });

/** Whether the ray from `from` along `look` meets the triangle, more than 0.1 mm away. */
function meets({ ax, ay, az, bx, by, bz, cx, cy, cz }, from, look) {
  const lx = look[0], ly = look[1], lz = look[2];
  const px = ly * cz - lz * cy, py = lz * cx - lx * cz, pz = lx * cy - ly * cx, size = bx * px + by * py + bz * pz;
  if (size < 1e-10 && size > -1e-10) return false;
  const sx = from[0] - ax, sy = from[1] - ay, sz = from[2] - az, u = (sx * px + sy * py + sz * pz) / size;
  if (u < 0 || u > 1) return false;
  const qx = sy * bz - sz * by, qy = sz * bx - sx * bz, qz = sx * by - sy * bx, v = (lx * qx + ly * qy + lz * qz) / size;
  return v >= 0 && u + v <= 1 && (cx * qx + cy * qy + cz * qz) / size > 1e-4;
}

/** Points all over a face, right up to its edges and corners. */
function pointsOver({ points }) {
  const middle = [0, 1, 2].map((k) => points.reduce((sum, point) => sum + point[k], 0) / points.length);
  const towards = (point, part) => point.map((value, k) => middle[k] + (value - middle[k]) * part);
  return [middle, ...points.flatMap((point, i) => {
    const next = points[(i + 1) % points.length];
    return [towards(point, 0.98), towards(point, 0.7), towards(point, 0.35),
      towards(point.map((value, k) => (value + next[k]) / 2), 0.98)];
  })];
}

const hiddenOf = new WeakMap();

/** The faces drawn for a solid without those that its other faces hide from every side. */
export function withoutHidden(solid, faces) {
  if (!hiddenOf.has(solid)) {
    const triangles = faces.flatMap((face) => face.points.slice(2).map((point, i) =>
      triangle(face, face.points[0], face.points[i + 1], point)));
    // What hid the last look mostly hides the next one too: it is asked first.
    let last = triangles[0];
    const hides = (face, point, look) => {
      if (last.face !== face && meets(last, point, look)) return true;
      const hider = triangles.find((one) => one.face !== face && meets(one, point, look));
      last = hider ?? last;
      return hider !== undefined;
    };
    const seenAt = (face, looks) => pointsOver(face).some((point) =>
      looks.some((look) => (look[1] > 0 || point[1] > LOW_M) && !hides(face, point, look)));
    const seen = (face) => seenAt(face, GLANCES) || seenAt(face, LOOKS);
    hiddenOf.set(solid, new Set(faces.flatMap((face, i) => (seen(face) ? [] : [i]))));
  }
  const hidden = hiddenOf.get(solid);
  return faces.filter((_, i) => !hidden.has(i));
}
