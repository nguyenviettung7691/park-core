// SPDX-License-Identifier: CC-BY-NC-4.0
import { DECOR_MAX_M } from './layout-art.mjs';
import { palette } from './palette.mjs';
import { block, boxFaces, lettering, rect } from './wall-art.mjs';

// Things found on and between the houses of a Vietnamese street (issue #117), shared by the street
// maps. Everything returns `{ points, color }` faces for `facesGeometry`; `frame` is a wall of
// `wall-art.mjs`. What reaches further out of a wall than DECOR_MAX_M belongs over head height.

const W = DECOR_MAX_M;
/** Colours of what shops sell. */
const GOODS = [palette.signRed, palette.signYellow, palette.can, palette.leaf, palette.paper,
  palette.awningOrange, palette.flowerPink];

// --- House fronts ------------------------------------------------------------------------------

/** A window with a sill: dark panes, or lit ones when `lit` is there to collect them. */
export function windowAt(frame, s, [y0, y1], widthM, solidParts, lit) {
  const h = widthM / 2;
  solidParts.push(rect(frame, [s - h, s + h], [y0, y1], 0.015, palette.windowFrame));
  for (const side of [-1, 1]) {
    const pane = [s + side * (h / 2) - h / 2 + 0.05, s + side * (h / 2) + h / 2 - 0.05];
    (lit ?? solidParts).push(rect(frame, pane, [y0 + 0.07, y1 - 0.07], 0.03,
      lit ? palette.windowWarm : palette.glass));
  }
  solidParts.push(...block(frame, [s - h - 0.06, s + h + 0.06], [y0 - 0.08, y0], [0, W], palette.coping));
}

/** A block that stands on another, whose underside nobody sees. */
export const standing = (...args) => block(...args).filter((_, i) => i !== 2);

/** `count` places spread evenly over s0..s1. */
const spread = ([s0, s1], count) => Array.from({ length: count }, (_, i) => s0 + (i + 0.5) * (s1 - s0) / count);

/** Shallow displays behind glass, each for one trade: (frame, [s0, s1], back, variant) => faces. */
const DISPLAYS = {
  /** A dentist's: a tooth on the wall, the chair under its lamp, and the desk. */
  clinic: (frame, [s0, s1], back) => {
    const wall = back + 0.02, tooth = s0 + 0.85, chair = (s0 + s1) / 2 + 0.25, part = (points) => ({ color: palette.trafficWhite,
      points: points.map(([s, y]) => frame.at(tooth + s, y, wall + 0.01)) });
    return [rect(frame, [tooth - 0.55, tooth + 0.55], [1.15, 2.35], wall, palette.trafficBlue),
      part([[-0.32, 1.72], [0.32, 1.72], [0.36, 2.02], [0.22, 2.18], [-0.22, 2.18], [-0.36, 2.02]]),
      part([[-0.2, 1.32], [-0.06, 1.72], [-0.32, 1.72]]), part([[0.2, 1.32], [0.32, 1.72], [0.06, 1.72]]),
      ...standing(frame, [s0 + 0.15, s0 + 1.35], [0.13, 0.95], [-0.5, -0.2], palette.signWhite),
      ...standing(frame, [chair - 0.3, chair + 0.45], [0.5, 0.64], [-0.62, -0.22], palette.canopyBright),
      { color: palette.canopyBright, points: [frame.at(chair + 0.33, 0.64, -0.42), frame.at(chair + 0.47, 0.64, -0.42),
        frame.at(chair + 0.8, 1.38, -0.42), frame.at(chair + 0.66, 1.38, -0.42)] },
      rect(frame, [chair, chair + 0.14], [0.13, 0.5], -0.42, palette.metal),
      rect(frame, [chair - 0.32, chair - 0.28], [0.64, 1.7], -0.45, palette.metal),
      ...standing(frame, [chair - 0.36, chair + 0.02], [1.7, 1.78], [-0.55, -0.35], palette.flagYellow)];
  },
  /** Telephones in rows on the wall and on the counter. */
  phones: (frame, [s0, s1], back, variant) => {
    const screens = [palette.canopyBright, palette.flagYellow, palette.trafficWhite, palette.flowerPink, palette.awningOrange];
    const phone = (s, y, w, i) => [rect(frame, [s - 0.1, s + 0.1], [y, y + 0.36], w, palette.trim),
      rect(frame, [s - 0.08, s + 0.08], [y + 0.04, y + 0.32], w + 0.006, screens[(variant + i) % screens.length])];
    return [rect(frame, [s0 + 0.12, s1 - 0.12], [1.12, 2.3], back + 0.02, palette.trafficBlue),
      ...[1.2, 1.76].flatMap((y, row) => spread([s0 + 0.2, s1 - 0.2], 8).flatMap((s, i) => phone(s, y, back + 0.03, i + row * 2))),
      ...standing(frame, [s0 + 0.12, s1 - 0.12], [0.13, 0.62], [-0.55, -0.15], palette.signWhite),
      ...spread([s0 + 0.3, s1 - 0.3], 5).flatMap((s, i) => phone(s, 0.62, -0.3, i + 3))];
  },
  /** Chairs in front of the mirrors of a hairdresser's. */
  salon: (frame, [s0, s1], back) => spread([s0, s1], Math.round((s1 - s0) / 1.07)).flatMap((s) => [
    rect(frame, [s - 0.36, s + 0.36], [0.98, 2.2], back + 0.02, palette.signText),
    rect(frame, [s - 0.3, s + 0.3], [1.04, 2.14], back + 0.03, palette.mirrorGlass),
    ...standing(frame, [s - 0.4, s + 0.4], [0.84, 0.9], [back, back + 0.2], palette.woodRail),
    rect(frame, [s + 0.14, s + 0.22], [0.9, 1.12], back + 0.12, palette.flowerPink),
    rect(frame, [s + 0.24, s + 0.31], [0.9, 1.07], back + 0.12, palette.trafficBlue),
    ...standing(frame, [s - 0.25, s + 0.25], [0.48, 0.6], [-0.5, -0.14], palette.signRed),
    rect(frame, [s - 0.22, s + 0.22], [0.68, 1.2], -0.16, palette.signRed),
    rect(frame, [s - 0.05, s + 0.05], [0.13, 0.48], -0.32, palette.metal)]),
  /** Pairs of glasses in rows on a white wall, over a drawer cabinet. */
  glasses: (frame, [s0, s1], back, variant) => {
    const rims = [palette.trim, palette.signRed, palette.trafficBlue, palette.woodPost];
    return [rect(frame, [s0 + 0.12, s1 - 0.12], [1, 2.35], back + 0.02, palette.trafficWhite),
      ...[1.12, 1.54, 1.96].flatMap((y, row) => spread([s0 + 0.15, s1 - 0.15], 5).flatMap((s, i) => {
        const rim = rims[(variant + i + row) % rims.length];
        return [...[-0.125, 0.125].map((ds) => rect(frame, [s + ds - 0.095, s + ds + 0.095], [y, y + 0.16], back + 0.03, rim)),
          rect(frame, [s - 0.03, s + 0.03], [y + 0.09, y + 0.12], back + 0.03, rim)];
      })),
      ...standing(frame, [s0 + 0.12, s1 - 0.12], [0.13, 0.8], [-0.6, -0.2], palette.woodRail)];
  },
  /** Cakes in tiers on a counter, buns on the shelves behind. */
  cakes: (frame, [s0, s1], back, variant) => {
    const icing = [palette.lotusPale, palette.flowerPink, palette.trafficWhite, palette.woodPost];
    return [...[1.62, 2.06].flatMap((y) => [rect(frame, [s0 + 0.1, s1 - 0.1], [y - 0.05, y], back + 0.12, palette.woodRail),
      ...spread([s0 + 0.2, s1 - 0.2], 8).map((s, i) => rect(frame, [s - 0.15, s + 0.15], [y, y + 0.17], back + 0.1,
        i % 3 === 2 ? palette.flagYellow : palette.awningOrange))]),
    ...standing(frame, [s0 + 0.1, s1 - 0.1], [0.13, 0.72], [-0.65, -0.12], palette.signWhite),
    ...spread([s0 + 0.15, s1 - 0.15], 4).flatMap((s, i) => {
      const [low, high] = [icing[(variant + i) % 4], icing[(variant + i + 1) % 4]];
      return [...standing(frame, [s - 0.29, s + 0.29], [0.72, 0.96], [-0.6, -0.2], low),
        ...standing(frame, [s - 0.18, s + 0.18], [0.96, 1.18], [-0.52, -0.28], high),
        rect(frame, [s - 0.04, s + 0.04], [1.18, 1.27], -0.4, palette.signRed)];
    })];
  },
};
/** Whether a shop shows this behind glass, and not on open shelves. */
export const behindGlass = (kind) => kind === 'window' || kind in DISPLAYS;

/** What stands in an open shop: shelves of goods, a food counter and tables, a trade's display or a dressed window. */
export function shopInside(frame, kind, [s0, s1], depthM, variant) {
  const faces = [];
  const width = s1 - s0, mid = (s0 + s1) / 2, back = -depthM;
  const pick = (i) => GOODS[(variant + i * 3 + (i >> 2)) % GOODS.length];
  // A tube lamp under the ceiling.
  faces.push(...block(frame, [mid - width * 0.3, mid + width * 0.3], [2.5, 2.6], [back + 0.45, back + 0.6],
    palette.trafficWhite));
  if (kind === 'goods') {
    const items = Math.max(4, Math.round(width / 0.62));
    for (const [row, y] of [0.45, 1.05, 1.65].entries()) {
      faces.push(rect(frame, [s0 + 0.08, s1 - 0.08], [y - 0.06, y], back + 0.32, palette.shelf));
      for (let i = 0; i < items; i++) {
        const step = (width - 0.2) / items, s = s0 + 0.1 + i * step;
        const tall = 0.24 + ((variant + i * 5 + row * 3) % 4) * 0.06;
        faces.push(rect(frame, [s + 0.03, s + step - 0.03], [y, y + tall], back + 0.3, pick(i + row * 5)));
      }
    }
    // Crates by the door.
    for (const [i, side] of [-1, 1].entries()) {
      const at = mid + side * (width / 2 - 0.5);
      faces.push(...block(frame, [at - 0.4, at + 0.4], [0.13, 0.62], [-0.6, -0.08], palette.goods),
        rect(frame, [at - 0.33, at + 0.33], [0.4, 0.74], -0.3, pick(i + 11)));
    }
  } else if (kind === 'food') {
    faces.push(
      ...block(frame, [s0 + 0.15, mid + 0.1], [0.13, 1.05], [-0.75, -0.2], palette.signRed),
      ...block(frame, [s0 + 0.2, mid], [1.05, 1.5], [-0.7, -0.3], palette.glass),
      rect(frame, [s0 + 0.28, mid - 0.08], [1.1, 1.3], -0.29, palette.awningOrange),
      rect(frame, [mid + 0.2, s1 - 0.2], [1.45, 2.15], back + 0.03, palette.gateMetal),
    );
    for (const y of [1.6, 1.78, 1.96]) {
      faces.push(rect(frame, [mid + 0.32, s1 - 0.45], [y, y + 0.06], back + 0.05, palette.signText));
    }
    const table = (mid + 0.2 + s1) / 2;
    faces.push(...block(frame, [table - 0.35, table + 0.35], [0.66, 0.74], [-1, -0.4], palette.metal));
    for (const side of [-1, 1]) {
      faces.push(...block(frame, [table + side * 0.5 - 0.13, table + side * 0.5 + 0.13], [0.13, 0.45],
        [-0.85, -0.6], palette.stoolBlue));
    }
  } else if (kind in DISPLAYS) {
    faces.push(...DISPLAYS[kind](frame, [s0, s1], back, variant));
  } else {
    // Clothes on stands behind the glazing bars, on a plinth.
    faces.push(...block(frame, [s0, s1], [0.13, 0.5], [back, -0.12], palette.shelf));
    const shown = 4;
    for (let i = 0; i < shown; i++) {
      const s = s0 + (i + 0.5) * width / shown, w = -0.3, color = pick(i * 2);
      const at = (r, y) => frame.at(s + r, y, w);
      faces.push({ color, points: [at(-0.26, 0.65), at(0.26, 0.65), at(0.14, 1.3), at(-0.14, 1.3)] },
        { color, points: [at(-0.14, 1.3), at(0.14, 1.3), at(0.2, 1.75), at(-0.2, 1.75)] },
        rect(frame, [s - 0.07, s + 0.07], [1.79, 1.99], w, palette.plasterOchre));
    }
  }
  return faces;
}

/** A sloped striped awning over a shop, from the wall out to `out` metres. */
export function awning(frame, [s0, s1], color, out = 1.1) {
  const { at } = frame;
  const stripes = Math.max(4, Math.round((s1 - s0) / 0.55)), step = (s1 - s0) / stripes;
  const faces = [];
  for (let i = 0; i < stripes; i++) {
    const [a, b] = [s0 + i * step, s0 + (i + 1) * step];
    const stripe = i % 2 === 0 ? color : palette.awningWhite;
    faces.push({ color: stripe, points: [at(a, 2.52, out), at(b, 2.52, out), at(b, 2.98, 0), at(a, 2.98, 0)] },
      rect(frame, [a, b], [2.34, 2.52], out, stripe));
  }
  for (const s of [s0, s1]) {
    const points = [at(s, 2.52, 0), at(s, 2.52, out), at(s, 2.98, 0)];
    faces.push({ color, points: s === s0 ? points : points.reverse() });
  }
  return faces;
}

/** A balcony `out` metres over the pavement with a barred railing and pot plants. */
export function hangingBalcony(frame, [s0, s1], variant, out = 0.8) {
  const floor = 3.98, top = floor + 0.95;
  const color = [palette.gateMetal, palette.metal, palette.trafficWhite][variant % 3];
  const faces = block(frame, [s0, s1], [floor - 0.14, floor], [0, out], palette.coping);
  for (const y of [top, floor + 0.12]) {
    faces.push(rect(frame, [s0, s1], [y - 0.05, y], out - 0.03, color));
    for (const [s, sign] of [[s0, -1], [s1, 1]]) faces.push(sideRect(frame, s, sign, [0, out - 0.03], [y - 0.05, y], color));
  }
  const bars = Math.round((s1 - s0) / 0.32);
  for (let i = 0; i <= bars; i++) {
    const s = s0 + 0.015 + i * (s1 - s0 - 0.03) / bars;
    faces.push(rect(frame, [s - 0.015, s + 0.015], [floor, top], out - 0.035, color));
  }
  for (const [s, sign] of [[s0, -1], [s1, 1]]) {
    for (const w of [0.2, 0.42]) faces.push(sideRect(frame, s, sign, [w - 0.015, w + 0.015], [floor, top], color));
  }
  for (const t of variant % 2 ? [0.2, 0.36] : [0.72]) {
    const s = s0 + t * (s1 - s0);
    faces.push(...block(frame, [s - 0.13, s + 0.13], [floor, floor + 0.28], [out - 0.4, out - 0.14], palette.pot),
      ...block(frame, [s - 0.24, s + 0.24], [floor + 0.28, floor + 0.75], [out - 0.5, out - 0.06], palette.leaf));
  }
  return faces;
}

/** An upright rectangle square to the wall at `s`, facing along it (`sign` +1: to the right). */
export function sideRect({ at }, s, sign, [w0, w1], [y0, y1], color) {
  const points = [at(s, y0, w1), at(s, y0, w0), at(s, y1, w0), at(s, y1, w1)];
  return { color, points: sign > 0 ? points : points.reverse() };
}

/** The national flag on a short pole over a shop front. */
export function flag(frame, s) {
  const y = 3.9, faces = [];
  const [x, , z] = frame.at(s, 0, 0);
  const [ox, , oz] = frame.at(s, 0, 1);
  const [dx, dz] = [ox - x, oz - z];
  const tip = [x + dx * 0.95, y + 1.0, z + dz * 0.95];
  faces.push(...ribbon([x, y, z], tip, 0.035, palette.polePale));
  // The cloth hangs from the pole, square to the street, so that drivers see it.
  const at = (u, v) => [x + dx * (0.35 + 0.6 * u), y + 0.33 + 0.66 * u - 0.75 * v, z + dz * (0.35 + 0.6 * u)];
  faces.push({ color: palette.flagRed, points: [at(0, 1), at(1, 1), at(1, 0), at(0, 0)] });
  const acrossX = Math.abs(dz) > 0.5;
  for (const side of [-0.012, 0.012]) {
    const star = Array.from({ length: 10 }, (_, i) => {
      const angle = Math.PI * i / 5, r = i % 2 === 0 ? 0.17 : 0.07;
      const [px, py, pz] = at(0.5, 0.5);
      return [px + dx * Math.sin(angle) * r + (acrossX ? side : 0), py + Math.cos(angle) * r,
        pz + dz * Math.sin(angle) * r + (acrossX ? 0 : side)];
    });
    const center = at(0.5, 0.5).map((value, axis) => value + (axis === (acrossX ? 0 : 2) ? side : 0));
    for (let i = 0; i < 10; i += 2) {
      faces.push({ color: palette.flagYellow, points: [center, star[(i + 9) % 10], star[i], star[i + 1]] });
    }
  }
  return faces;
}

/** A small tin roof over a door, a sloped slab 0.08 m thick. */
export function doorCanopy({ at }, s, color, out = 0.7) {
  const [s0, s1] = [s - 0.85, s + 0.85];
  const edge = (side) => ({ low: at(side, 2.34, out), front: at(side, 2.42, out), top: at(side, 2.7, 0),
    foot: at(side, 2.62, 0) });
  const [left, right] = [edge(s0), edge(s1)];
  return [
    [left.front, right.front, right.top, left.top],
    [left.low, right.low, right.front, left.front],
    [left.foot, right.foot, right.low, left.low],
    [left.foot, left.low, left.front, left.top],
    [right.low, right.foot, right.top, right.front],
  ].map((points) => ({ color, points }));
}

export const airConditioner = (frame, s, y) => [
  ...block(frame, [s - 0.4, s + 0.4], [y, y + 0.52], [0.04, 0.36], palette.windowFrame),
  rect(frame, [s - 0.3, s + 0.12], [y + 0.07, y + 0.45], 0.365, palette.shutterSlat),
];

/** A thin strip between two points, as an upright and a level ribbon crossing. */
export function ribbon(a, b, thickM, color) {
  const h = thickM / 2, length = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
  const [nx, nz] = [-(b[2] - a[2]) / length * h, (b[0] - a[0]) / length * h];
  return [
    { color, points: [[a[0], a[1] - h, a[2]], [b[0], b[1] - h, b[2]], [b[0], b[1] + h, b[2]], [a[0], a[1] + h, a[2]]] },
    { color, points: [[a[0] - nx, a[1], a[2] - nz], [a[0] + nx, a[1], a[2] + nz], [b[0] + nx, b[1], b[2] + nz],
      [b[0] - nx, b[1], b[2] - nz]] },
  ];
}

/** A cable drooping between two points in three straight pieces. */
export function cable(a, b, droopM, thickM) {
  const at = (t, drop) => a.map((value, axis) => value + (b[axis] - value) * t - (axis === 1 ? drop : 0));
  const points = [a, at(0.3, droopM), at(0.7, droopM), b];
  return points.slice(1).flatMap((to, i) => ribbon(points[i], to, thickM, palette.cable));
}

// --- On the walls ------------------------------------------------------------------------------

/** The front and both sides of a strip standing on a wall, open at the ends. */
const strip = ({ at }, [s0, s1], [y0, y1], w, color) => [
  { color, points: [at(s0, y0, w), at(s1, y0, w), at(s1, y1, w), at(s0, y1, w)] },
  { color, points: [at(s0, y0, 0), at(s0, y0, w), at(s0, y1, w), at(s0, y1, 0)] },
  { color, points: [at(s1, y0, w), at(s1, y0, 0), at(s1, y1, 0), at(s1, y1, w)] },
];

/** A closed roller shutter `widthM` wide under its box, with a tiled step. */
export function rollerShutter(frame, s, widthM, color = palette.shutter) {
  const [s0, s1] = [s - widthM / 2, s + widthM / 2];
  const faces = [
    rect(frame, [s0, s1], [0.12, 2.5], 0.014, color),
    ...block(frame, [s0 - 0.05, s1 + 0.05], [2.5, 2.76], [0, W], palette.shutterSlat),
    ...block(frame, [s0 - 0.1, s1 + 0.1], [0, 0.12], [0, W], palette.tile),
  ];
  for (let y = 0.4; y < 2.45; y += 0.3) faces.push(rect(frame, [s0, s1], [y, y + 0.03], 0.02, palette.shutterSlat));
  for (const side of [s0, s1]) faces.push(rect(frame, [side - 0.04, side + 0.04], [0.12, 2.5], 0.028, palette.metal));
  return faces;
}

/** A folding iron gate, drawn shut over a dark hallway. */
export function foldingGate(frame, s, widthM, color = palette.gateMetal) {
  const [s0, s1] = [s - widthM / 2, s + widthM / 2];
  const faces = [
    rect(frame, [s0 - 0.08, s1 + 0.08], [0, 2.62], 0.008, palette.windowFrame),
    rect(frame, [s0, s1], [0.1, 2.54], 0.015, palette.shopInterior),
    ...block(frame, [s0 - 0.08, s1 + 0.08], [0, 0.1], [0, W], palette.tile),
  ];
  const bars = Math.round(widthM / 0.2);
  for (let i = 0; i <= bars; i++) {
    const at = s0 + 0.02 + i * (widthM - 0.04) / bars;
    faces.push(rect(frame, [at - 0.02, at + 0.02], [0.1, 2.54], 0.03, color));
  }
  for (const y of [0.35, 1.25, 2.2]) faces.push(rect(frame, [s0, s1], [y, y + 0.05], 0.036, color));
  return faces;
}

/** A pair of panelled wooden doors under a fanlight; the fanlight goes to `lit` when it is there. */
export function doubleDoor(frame, s, color, lit = null) {
  const faces = [
    rect(frame, [s - 0.66, s + 0.66], [0, 2.62], 0.008, palette.windowFrame),
    ...block(frame, [s - 0.75, s + 0.75], [0, 0.12], [0, W], palette.tile),
  ];
  (lit ?? faces).push(rect(frame, [s - 0.56, s + 0.56], [2.24, 2.54], 0.02, lit ? palette.windowWarm : palette.glass));
  for (const side of [-1, 1]) {
    const [a, b] = [s + side * 0.29 - 0.27, s + side * 0.29 + 0.27];
    faces.push(rect(frame, [a, b], [0.12, 2.16], 0.02, color));
    for (const [y0, y1] of [[0.3, 0.95], [1.1, 2]]) {
      faces.push(rect(frame, [a + 0.09, b - 0.09], [y0, y1], 0.026, color.map((c) => c * 0.78)));
    }
  }
  return faces;
}

/** A ground-floor window behind upright iron bars. */
export function barredWindow(frame, s, [y0, y1], widthM) {
  const h = widthM / 2, faces = [
    rect(frame, [s - h, s + h], [y0, y1], 0.01, palette.windowFrame),
    rect(frame, [s - h + 0.07, s + h - 0.07], [y0 + 0.07, y1 - 0.07], 0.018, palette.glass),
    ...block(frame, [s - h - 0.06, s + h + 0.06], [y0 - 0.08, y0], [0, W], palette.coping),
  ];
  const bars = Math.max(3, Math.round(widthM / 0.18));
  for (let i = 1; i < bars; i++) {
    const at = s - h + i * widthM / bars;
    faces.push(rect(frame, [at - 0.013, at + 0.013], [y0, y1], 0.034, palette.metal));
  }
  faces.push(rect(frame, [s - h, s + h], [(y0 + y1) / 2 - 0.02, (y0 + y1) / 2 + 0.02], 0.038, palette.metal));
  return faces;
}

/** An upper window between two slatted wooden shutters, folded back or (`open` false) shut. */
export function shutteredWindow(frame, s, [y0, y1], widthM, color, open = true, lit = null) {
  const h = widthM / 2, faces = [rect(frame, [s - h, s + h], [y0, y1], 0.012, palette.windowFrame)];
  if (open) {
    (lit ?? faces).push(rect(frame, [s - h + 0.07, s + h - 0.07], [y0 + 0.07, y1 - 0.07], 0.02,
      lit ? palette.windowWarm : palette.glass));
    faces.push(rect(frame, [s - 0.03, s + 0.03], [y0, y1], 0.028, palette.windowFrame));
  }
  for (const side of [-1, 1]) {
    const middle = s + side * (open ? 1.5 : 0.5) * h, [a, b] = [middle - h / 2 + 0.02, middle + h / 2 - 0.02];
    faces.push(rect(frame, [a, b], [y0, y1], 0.03, color));
    for (let y = y0 + 0.12; y < y1 - 0.08; y += 0.17) {
      faces.push(rect(frame, [a + 0.05, b - 0.05], [y, y + 0.05], 0.036, color.map((c) => c * 0.72)));
    }
  }
  return [...faces, ...block(frame, [s - h - 0.05, s + h + 0.05], [y0 - 0.07, y0], [0, W], palette.coping)];
}

/** An iron cage in front of an upper window ("chuong cop"), with pot plants on its floor. */
export function windowCage(frame, [s0, s1], [y0, y1], out, color) {
  const faces = block(frame, [s0, s1], [y0 - 0.05, y0], [0, out], palette.metal);
  const bars = Math.round((s1 - s0) / 0.22);
  for (let i = 0; i <= bars; i++) {
    const s = s0 + 0.015 + i * (s1 - s0 - 0.03) / bars;
    faces.push(rect(frame, [s - 0.012, s + 0.012], [y0, y1], out - 0.01, color));
  }
  for (const y of [(y0 + y1) / 2, y1]) {
    faces.push(rect(frame, [s0, s1], [y - 0.03, y], out - 0.005, color));
    for (const [s, sign] of [[s0, -1], [s1, 1]]) faces.push(sideRect(frame, s, sign, [0, out], [y - 0.03, y], color));
  }
  for (const [s, sign] of [[s0, -1], [s1, 1]]) {
    faces.push(sideRect(frame, s, sign, [out / 2 - 0.012, out / 2 + 0.012], [y0, y1], color));
  }
  const pot = s0 + (s1 - s0) * 0.25;
  faces.push(...block(frame, [pot - 0.1, pot + 0.1], [y0, y0 + 0.18], [out - 0.3, out - 0.1], palette.pot),
    ...block(frame, [pot - 0.17, pot + 0.17], [y0 + 0.18, y0 + 0.46], [out - 0.36, out - 0.05], palette.leaf));
  return faces;
}

/** Electricity meters side by side over head height, their wires going up the wall to `wiresToY`. */
export function meterBoxes(frame, s, y, count, wiresToY) {
  const faces = [];
  for (let i = 0; i < count; i++) {
    const middle = s + (i - (count - 1) / 2) * 0.27;
    faces.push(...block(frame, [middle - 0.11, middle + 0.11], [y, y + 0.34], [0, 0.15], palette.coping),
      rect(frame, [middle - 0.07, middle + 0.07], [y + 0.17, y + 0.28], 0.156, palette.glass),
      rect(frame, [middle - 0.012, middle + 0.012], [y + 0.34, wiresToY], 0.02, palette.cable));
  }
  return faces;
}

/** A flat letter box with a slot. */
export const letterBox = (frame, s, y, color) => [
  ...block(frame, [s - 0.14, s + 0.14], [y, y + 0.32], [0, W - 0.005], color),
  rect(frame, [s - 0.09, s + 0.09], [y + 0.23, y + 0.255], W, palette.trim),
  rect(frame, [s - 0.05, s + 0.05], [y + 0.07, y + 0.15], W, palette.paper),
];

/** The blue enamel plate with a house's number. */
export const numberPlate = (frame, s, y, text) => [
  rect(frame, [s - 0.17, s + 0.17], [y, y + 0.22], 0.012, palette.trafficWhite),
  rect(frame, [s - 0.155, s + 0.155], [y + 0.015, y + 0.205], 0.018, palette.trafficBlue),
  ...lettering(frame, text, [s, y + 0.05], 0.12, 0.26, 0.024, palette.trafficWhite),
];

/** Sheets of paper pasted on a wall: a heading and lines of print too small to read. */
export function posters(frame, s, y, variant, count = 2) {
  const faces = [];
  const papers = [palette.paper, palette.signYellow, palette.trafficWhite, palette.flowerPink];
  for (let i = 0; i < count; i++) {
    const h = 0.4 + ((variant + i) % 3) * 0.06, w = 0.29;
    const [a, foot] = [s + (i - (count - 1) / 2) * 0.36 - w / 2, y + ((variant + i * 2) % 3) * 0.07];
    faces.push(rect(frame, [a, a + w], [foot, foot + h], 0.012, papers[(variant + i) % papers.length]),
      rect(frame, [a + 0.03, a + w - 0.03], [foot + h - 0.11, foot + h - 0.04], 0.018, i % 2 ? palette.signBlue : palette.signRed));
    for (const up of [0.07, 0.14, 0.21]) {
      faces.push(rect(frame, [a + 0.04, a + w - 0.04 - (up === 0.07 ? 0.08 : 0)], [foot + up, foot + up + 0.022], 0.018, palette.grime));
    }
  }
  return faces;
}

/** A plastic downpipe with its clips. */
export const downPipe = (frame, s, [y0, y1], color) => [
  ...strip(frame, [s - 0.04, s + 0.04], [y0, y1], 0.04, color),
  ...[0.25, 0.5, 0.75].map((t) => y0 + (y1 - y0) * t).map((y) =>
    rect(frame, [s - 0.065, s + 0.065], [y, y + 0.04], 0.044, palette.metal)),
];

/** A lamp on a short arm over a door: the arm, and its shining face for the unlit mesh. */
export const wallLamp = (frame, s, y) => ({
  arm: [...block(frame, [s - 0.02, s + 0.02], [y + 0.1, y + 0.14], [0, 0.3], palette.metal),
    ...block(frame, [s - 0.1, s + 0.1], [y + 0.05, y + 0.1], [0.16, 0.36], palette.gateMetal)],
  lit: block(frame, [s - 0.07, s + 0.07], [y, y + 0.05], [0.19, 0.33], palette.light),
});

// --- Plants, seats and tanks -------------------------------------------------------------------

/** A tuft of `count` pointed leaves from (x, y, z), `reachM` wide and `heightM` tall. */
export function leafTuft([x, y, z], reachM, heightM, color, count = 7, turn = 0) {
  return Array.from({ length: count }, (_, i) => {
    const angle = (i + turn) * 2.4, lean = i % 3 === 0 ? 0.35 : 1, tall = i % 3 === 0 ? 1 : 0.62 + (i % 2) * 0.16;
    const [dx, dz] = [Math.cos(angle) * reachM * lean, Math.sin(angle) * reachM * lean];
    const [nx, nz] = [-Math.sin(angle) * reachM * 0.2, Math.cos(angle) * reachM * 0.2];
    const shade = i % 2 ? color : color.map((c) => c * 0.82);
    return { color: shade, points: [[x, y, z], [x + dx * 0.55 + nx, y + heightM * tall * 0.72, z + dz * 0.55 + nz],
      [x + dx, y + heightM * tall, z + dz], [x + dx * 0.55 - nx, y + heightM * tall * 0.72, z + dz * 0.55 - nz]] };
  });
}

/** A tapered square pot standing at (x, y, z), its earth on top. */
export function flowerPot([x, y, z], topM, heightM, color) {
  const foot = topM * 0.7;
  const ring = (half, atY) => [[x - half, atY, z + half], [x + half, atY, z + half], [x + half, atY, z - half], [x - half, atY, z - half]];
  const [low, high] = [ring(foot, y), ring(topM, y + heightM)];
  return [
    ...low.map((_, i) => ({ color, points: [low[i], low[(i + 1) % 4], high[(i + 1) % 4], high[i]] })),
    { color: palette.soil, points: high },
  ];
}

/** A polystyrene box of herbs, the kitchen garden of every lane. */
export const herbBox = ([x0, x1], y, [z0, z1], color) => {
  const faces = boxFaces([x0, x1], [y, y + 0.26], [z0, z1], palette.trafficWhite, palette.soil);
  const alongZ = z1 - z0 > x1 - x0, tufts = Math.max(2, Math.round(Math.max(z1 - z0, x1 - x0) / 0.2));
  for (let i = 0; i < tufts; i++) {
    const t = (i + 0.5) / tufts;
    faces.push(...leafTuft(alongZ ? [(x0 + x1) / 2, y + 0.26, z0 + (z1 - z0) * t] : [x0 + (x1 - x0) * t, y + 0.26, (z0 + z1) / 2],
      0.12, 0.2, color, 5, i));
  }
  return faces;
};

/** A low plastic stool, wider at the foot. */
export function plasticStool([x, y, z], heightM, color) {
  const ring = (half, atY) => [[x - half, atY, z + half], [x + half, atY, z + half], [x + half, atY, z - half], [x - half, atY, z - half]];
  const [low, high] = [ring(0.14, y), ring(0.11, y + heightM)];
  return [...low.map((_, i) => ({ color: i % 2 ? color : color.map((c) => c * 0.85), points: [low[i], low[(i + 1) % 4], high[(i + 1) % 4], high[i]] })),
    { color, points: high }];
}

/** A steel water tank lying on a frame on a roof `topM` high. */
export function roofTank([x, topM, z], alongX, color = palette.waterTank) {
  const r = 0.36, half = 0.6, y = topM + 0.26 + r;
  const ring = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4) * r, Math.sin(i * Math.PI / 4) * r]);
  const end = (along) => ring.map(([across, up]) => (alongX ? [x + along, y + up, z + across] : [x + across, y + up, z + along]));
  const [near, far] = [end(half), end(-half)];
  const [hx, hz] = alongX ? [0.45, 0.24] : [0.24, 0.45];
  return [
    { color, points: near }, { color, points: [...far].reverse() },
    ...ring.map((_, i) => ({ color, points: [near[i], far[i], far[(i + 1) % 8], near[(i + 1) % 8]] })),
    ...boxFaces([x - hx, x + hx], [topM, topM + 0.3], [z - hz, z + hz], palette.metal),
  ];
}

// --- Over the lane -----------------------------------------------------------------------------

/** Height lost by a `cable` a fraction `t` of the way along. */
const droopAt = (t, droopM) => droopM * Math.min(1, t / 0.3, (1 - t) / 0.3);

/** One garment hung by its top edge: `at(u, v)` is `u` metres along the line and `v` below it. */
function garment(at, kind, color) {
  const quad = (points, shade = 1) => ({ color: color.map((c) => c * shade), points: points.map(([u, v]) => at(u, v)) });
  if (kind === 'shirt') {
    return [quad([[-0.2, 0.6], [0.2, 0.6], [0.21, 0], [-0.21, 0]]),
      ...[-1, 1].map((side) => quad([[side * 0.21, 0], [side * 0.43, 0.24], [side * 0.34, 0.33], [side * 0.2, 0.17]], 0.88))];
  }
  if (kind === 'trousers') {
    return [quad([[-0.17, 0.16], [0.17, 0.16], [0.16, 0], [-0.16, 0]]),
      ...[-1, 1].map((side) => quad([[side * 0.02, 0.16], [side * 0.17, 0.16], [side * 0.16, 0.8], [side * 0.05, 0.8]], 0.92))];
  }
  return [quad([[-0.27, 0.5], [0.27, 0.5], [0.27, 0], [-0.27, 0]]), quad([[-0.27, 0.62], [0.27, 0.62], [0.27, 0.5], [-0.27, 0.5]], 0.75)];
}

/** Washing on a line between two walls: `clothes` as [kind, colour], evenly spaced. */
export function washingLine(a, b, droopM, clothes) {
  const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const [dx, dz] = [(b[0] - a[0]) / length, (b[2] - a[2]) / length];
  return [...cable(a, b, droopM, 0.018), ...clothes.flatMap(([kind, color], i) => {
    const t = 0.12 + 0.76 * (i + 0.5) / clothes.length;
    return garment((u, v) => {
      const along = t + u / length;
      // Just clear of the line itself and of what hangs beside it.
      const off = 0.014 + (i % 2) * 0.01;
      return [a[0] + dx * along * length - dz * off, a[1] + (b[1] - a[1]) * along - droopAt(along, droopM) - v,
        a[2] + dz * along * length + dx * off];
    }, kind, color);
  })];
}

/** A string of little flags between two walls. */
export function bunting(a, b, droopM, count, colors) {
  // The flags hang just clear of their line.
  const off = Math.abs(b[0] - a[0]) > Math.abs(b[2] - a[2]) ? [0, 0, 0.01] : [0.01, 0, 0];
  return [...cable(a, b, droopM, 0.015), ...Array.from({ length: count }, (_, i) => {
    const at = (t, down) => a.map((value, axis) => value + off[axis] + (b[axis] - value) * t
      - (axis === 1 ? droopAt(t, droopM) + down : 0));
    const t = (i + 0.5) / count, half = 0.34 / count;
    return { color: colors[i % colors.length], points: [at(t - half, 0), at(t, 0.26), at(t + half, 0)] };
  })];
}

/**
 * Cable bundles along a house front between brackets at `stops` (along the wall), with a coil of
 * spare cable at every other bracket.
 */
export function wallCables(frame, stops, y, strands = [[0, 0.1, 0.05], [-0.1, 0.16, 0.03], [0.07, 0.06, 0.03]]) {
  const faces = [];
  stops.forEach((s, i) => {
    faces.push(...block(frame, [s - 0.03, s + 0.03], [y - 0.16, y + 0.12], [0, 0.17], palette.metal));
    if (i > 0) {
      for (const [dy, droopM, thick] of strands) {
        faces.push(...cable(frame.at(stops[i - 1], y + dy, 0.13), frame.at(s, y + dy, 0.13), droopM, thick));
      }
    }
    if (i % 2 === 1) {
      const ring = (r) => Array.from({ length: 8 }, (_, k) =>
        frame.at(s + Math.cos(k * Math.PI / 4) * r, y - 0.05 + Math.sin(k * Math.PI / 4) * r, 0.18));
      const [outer, inner] = [ring(0.21), ring(0.15)];
      outer.forEach((point, k) => faces.push({ color: palette.cable, points: [point, outer[(k + 1) % 8], inner[(k + 1) % 8], inner[k]] }));
    }
  });
  return faces;
}
