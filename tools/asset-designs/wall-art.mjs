// SPDX-License-Identifier: CC-BY-NC-4.0

// Flat drawing on upright walls (issue #117). A frame is a wall seen from outside: `at(s, y, w)`
// is the world point `s` metres to the viewer's right of the wall's middle, `y` up and `w` out of
// the wall. Everything returns `{ points, color }` faces for `facesGeometry`, wound so that they
// face the viewer; sides nobody can see are left out, which is what lets a long street fit its
// triangle budget.

/** Frame of one side of an unrotated solid: `axis` 0 is x, 2 is z; `sign` the outward side. */
export function frameOf(solid, axis, sign) {
  const [cx, , cz] = solid.centerM, [hx, , hz] = solid.halfExtentsM;
  return axis === 0
    ? { half: hz, at: (s, y, w) => [cx + sign * (hx + w), y, cz - sign * s] }
    : { half: hx, at: (s, y, w) => [cx + sign * s, y, cz + sign * (hz + w)] };
}

/** Frame of a free-standing board whose middle is above ground point (x, z). */
export const boardFrame = (x, z, axis, sign) =>
  frameOf({ centerM: [x, 0, z], halfExtentsM: [0, 0, 0] }, axis, sign);

/** An upright rectangle facing out of the wall. */
export const rect = ({ at }, [s0, s1], [y0, y1], w, color) =>
  ({ color, points: [at(s0, y0, w), at(s1, y0, w), at(s1, y1, w), at(s0, y1, w)] });

/** A box standing on the wall from depth w0 out to w1, without the side against the wall. */
export function block({ at }, [s0, s1], [y0, y1], [w0, w1], color) {
  return [
    [at(s0, y0, w1), at(s1, y0, w1), at(s1, y1, w1), at(s0, y1, w1)],
    [at(s0, y1, w1), at(s1, y1, w1), at(s1, y1, w0), at(s0, y1, w0)],
    [at(s0, y0, w0), at(s1, y0, w0), at(s1, y0, w1), at(s0, y0, w1)],
    [at(s1, y0, w1), at(s1, y0, w0), at(s1, y1, w0), at(s1, y1, w1)],
    [at(s0, y0, w0), at(s0, y0, w1), at(s0, y1, w1), at(s0, y1, w0)],
  ].map((points) => ({ color, points }));
}

/** A flat patch on the ground over x0..x1, z0..z1. */
export const ground = ([x0, x1], [z0, z1], y, color) =>
  ({ color, points: [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]] });

/** The top and all four sides of a box over x0..x1, z0..z1. */
export const boxFaces = ([x0, x1], [y0, y1], [z0, z1], color, topColor = color) => [
  ...block(boardFrame((x0 + x1) / 2, z0, 2, 1), [(x0 - x1) / 2, (x1 - x0) / 2], [y0, y1], [0, z1 - z0], color)
    .map((face, i) => (i === 1 ? { ...face, color: topColor } : face)),
  rect(boardFrame((x0 + x1) / 2, z0, 2, -1), [(x0 - x1) / 2, (x1 - x0) / 2], [y0, y1], 0, color),
];

/** A solid's x, y and z ranges. */
export const rangesOf = ({ centerM, halfExtentsM }) =>
  centerM.map((center, axis) => [center - halfExtentsM[axis], center + halfExtentsM[axis]]);
export const solidFaces = (solid, color, topColor) => boxFaces(...rangesOf(solid), color, topColor);

/** A disc facing out of a board. */
export const disc = ({ at }, y, r, w, color, points = 16) => ({ color, points: Array.from({ length: points }, (_, i) =>
  at(Math.cos(i * 2 * Math.PI / points) * r, y + Math.sin(i * 2 * Math.PI / points) * r, w)) });

/**
 * A wall `[s0, s1]` x `[y0, y1]` with rectangular openings, one above another (`openings` from the
 * bottom up, none overlapping in height).
 */
export function wallAround(frame, [s0, s1], [y0, y1], openings, color) {
  const faces = [];
  let y = y0;
  for (const { s, y: [from, to] } of openings) {
    if (from > y) faces.push(rect(frame, [s0, s1], [y, from], 0, color));
    faces.push(rect(frame, [s0, s[0]], [from, to], 0, color), rect(frame, [s[1], s1], [from, to], 0, color));
    y = to;
  }
  if (y1 > y) faces.push(rect(frame, [s0, s1], [y, y1], 0, color));
  return faces;
}

/** The inside of an opening `depthM` deep: back, sides, floor and ceiling. */
export function recess({ at }, { s: [s0, s1], y: [y0, y1] }, depthM, wall, floor = wall) {
  const d = -depthM;
  return [
    { color: wall, points: [at(s0, y0, d), at(s1, y0, d), at(s1, y1, d), at(s0, y1, d)] },
    { color: wall, points: [at(s0, y0, 0), at(s0, y0, d), at(s0, y1, d), at(s0, y1, 0)] },
    { color: wall, points: [at(s1, y0, d), at(s1, y0, 0), at(s1, y1, 0), at(s1, y1, d)] },
    { color: floor, points: [at(s0, y0, 0), at(s1, y0, 0), at(s1, y0, d), at(s0, y0, d)] },
    { color: wall, points: [at(s0, y1, d), at(s1, y1, d), at(s1, y1, 0), at(s0, y1, 0)] },
  ];
}

// Capital letters, digits and the metre sign as pen strokes on a 1 x 1 box (x right, y up), each a flat list of points.
const GLYPHS = {
  A: [[0, 0, 0.5, 1, 1, 0], [0.2, 0.33, 0.8, 0.33]],
  B: [[0, 0, 0, 1, 0.85, 1, 0.85, 0.54, 0, 0.54], [0.85, 0.54, 1, 0.4, 1, 0, 0, 0]],
  C: [[1, 1, 0, 1, 0, 0, 1, 0]],
  D: [[0, 0, 0, 1, 0.7, 1, 1, 0.7, 1, 0.3, 0.7, 0, 0, 0]],
  E: [[1, 1, 0, 1, 0, 0, 1, 0], [0, 0.52, 0.8, 0.52]],
  G: [[1, 1, 0, 1, 0, 0, 1, 0, 1, 0.48, 0.55, 0.48]],
  H: [[0, 0, 0, 1], [1, 0, 1, 1], [0, 0.5, 1, 0.5]],
  I: [[0, 0, 0, 1]],
  K: [[0, 0, 0, 1], [1, 1, 0, 0.42], [0.35, 0.62, 1, 0]],
  L: [[0, 1, 0, 0, 1, 0]],
  M: [[0, 0, 0, 1, 0.5, 0.35, 1, 1, 1, 0]],
  N: [[0, 0, 0, 1, 1, 0, 1, 1]],
  O: [[0.25, 0, 0, 0.25, 0, 0.75, 0.25, 1, 0.75, 1, 1, 0.75, 1, 0.25, 0.75, 0, 0.25, 0]],
  P: [[0, 0, 0, 1, 1, 1, 1, 0.45, 0, 0.45]],
  Q: [[0, 0, 0, 1, 1, 1, 1, 0, 0, 0], [0.6, 0.35, 1.1, -0.15]],
  R: [[0, 0, 0, 1, 1, 1, 1, 0.48, 0, 0.48], [0.5, 0.48, 1, 0]],
  S: [[1, 1, 0, 1, 0, 0.52, 1, 0.52, 1, 0, 0, 0]],
  T: [[0, 1, 1, 1], [0.5, 1, 0.5, 0]],
  U: [[0, 1, 0, 0, 1, 0, 1, 1]],
  V: [[0, 1, 0.5, 0, 1, 1]],
  X: [[0, 0, 1, 1], [0, 1, 1, 0]],
  Y: [[0, 1, 0.5, 0.5, 1, 1], [0.5, 0.5, 0.5, 0]],
  0: [[0, 0, 0, 1, 1, 1, 1, 0, 0, 0]],
  1: [[0, 0.75, 1, 1, 1, 0]],
  2: [[0, 1, 1, 1, 1, 0.52, 0, 0.52, 0, 0, 1, 0]],
  3: [[0, 1, 1, 1, 1, 0, 0, 0], [0.2, 0.52, 1, 0.52]],
  4: [[0, 1, 0, 0.4, 1, 0.4], [1, 1, 1, 0]],
  5: [[1, 1, 0, 1, 0, 0.52, 1, 0.52, 1, 0, 0, 0]],
  6: [[1, 1, 0, 1, 0, 0, 1, 0, 1, 0.52, 0, 0.52]],
  7: [[0, 1, 1, 1, 0.35, 0]],
  8: [[0, 0, 0, 1, 1, 1, 1, 0, 0, 0], [0, 0.52, 1, 0.52]],
  9: [[0, 0, 1, 0, 1, 1, 0, 1, 0, 0.48, 1, 0.48]],
  ',': [[1, 0.06, 0, -0.2]],
  m: [[0, 0, 0, 0.66, 1, 0.66, 1, 0], [0.5, 0.66, 0.5, 0]],
  Đ: [[0, 0, 0, 1, 0.7, 1, 1, 0.7, 1, 0.3, 0.7, 0, 0, 0], [-0.25, 0.5, 0.4, 0.5]],
};
const WIDTH = { I: 0, M: 0.8, 1: 0.25, ',': 0.1, m: 0.8, default: 0.6 };
const GAP = 0.34, SPACE = 0.45;

// Vietnamese marks by their combining character: hat, breve and horn, then the five tones.
const HAT = '\u0302', BREVE = '\u0306';
const MARKS = {
  [HAT]: [0.15, 1.17, 0.5, 1.4, 0.85, 1.17],
  [BREVE]: [0.15, 1.4, 0.5, 1.2, 0.85, 1.4],
  '\u031b': [1, 1, 1.25, 1.25],
  '\u0301': [0.35, 1.2, 0.75, 1.48],
  '\u0300': [0.25, 1.48, 0.65, 1.2],
  '\u0309': [0.3, 1.46, 0.65, 1.46, 0.5, 1.2],
  '\u0303': [0.1, 1.22, 0.4, 1.4, 0.6, 1.24, 0.9, 1.42],
  '\u0323': [0.5, -0.27, 0.5, -0.26],
};

/** One pen stroke between two points of a wall, its square ends `t / 2` past them. */
function stroke({ at }, [ax, ay], [bx, by], t, w, color) {
  const length = Math.hypot(bx - ax, by - ay);
  const [dx, dy] = [(bx - ax) / length * t / 2, (by - ay) / length * t / 2];
  const [a, b] = [[ax - dx, ay - dy], [bx + dx, by + dy]];
  return { color, points: [
    at(a[0] + dy, a[1] - dx, w), at(b[0] + dy, b[1] - dx, w),
    at(b[0] - dy, b[1] + dx, w), at(a[0] - dy, a[1] + dx, w),
  ] };
}

const letters = (text) => [...text.normalize('NFC')].map((char) => {
  const [base, ...marks] = [...char.normalize('NFD')];
  if (char !== ' ' && !GLYPHS[base]) throw new RangeError(`No letter ${char} for the sign ${text}`);
  return { base, marks, width: char === ' ' ? 0 : WIDTH[base] ?? WIDTH.default };
});

/** Width of a line of text in cap heights. */
const lineWidth = (line) => line.reduce((sum, { base, width }, i) =>
  sum + (base === ' ' ? SPACE : width + (i < line.length - 1 ? GAP : 0)), 0);

/** Width of a line of text written in letters 1 m tall. */
export const letteringWidth = (text) => lineWidth(letters(text));

/**
 * Vietnamese capitals on a wall, centred on `s`, standing on `y`, `capM` tall or less where the line
 * would be wider than `maxWidthM`. Reads left to right for whoever faces the wall.
 */
export function lettering(frame, text, [s, y], capM, maxWidthM, w, color) {
  const line = letters(text);
  const cap = Math.min(capM, maxWidthM / lineWidth(line));
  const faces = [];
  let x = s - lineWidth(line) * cap / 2;
  // Smaller text stays in the middle of the height it was given.
  const base = y + (capM - cap) / 2;
  const draw = (points, x0, y0, sx, t) => {
    for (let i = 0; i + 3 < points.length; i += 2) {
      faces.push(stroke(frame, [x0 + points[i] * sx, y0 + points[i + 1] * cap],
        [x0 + points[i + 2] * sx, y0 + points[i + 3] * cap], t, w, color));
    }
  };
  for (const { base: letter, marks, width } of line) {
    if (letter === ' ') {
      x += SPACE * cap;
      continue;
    }
    for (const points of GLYPHS[letter]) draw(points, x, base, width * cap, 0.17 * cap);
    const wide = WIDTH.default * cap, left = x + (width * cap - wide) / 2;
    const stacked = marks.some((mark) => mark === HAT || mark === BREVE);
    for (const mark of marks) {
      // A tone over a hat or breve sits up and to its right; the dot stays below the letter.
      const up = stacked && mark !== HAT && mark !== BREVE && mark !== '\u0323';
      draw(MARKS[mark], left + (up ? 0.42 * wide : 0), base + (up ? 0.12 * cap : 0), wide, 0.13 * cap);
    }
    x += (width + GAP) * cap;
  }
  return faces;
}

/** Letters one under another from `topY` down, `stepM` apart: the text of a projecting sign. */
export function stackedLettering(frame, text, s, topY, stepM, capM, w, color) {
  return [...text.normalize('NFC')].flatMap((letter, i) =>
    lettering(frame, letter, [s, topY - (i + 1) * stepM], capM, capM, w, color));
}
