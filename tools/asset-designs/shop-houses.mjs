// SPDX-License-Identifier: CC-BY-NC-4.0
import { DECOR_MAX_M, faceBox } from './layout-art.mjs';
import { palette } from './palette.mjs';

// Shop-house fronts shared by the two street maps (issues #52, #117). Every part is drawn on the
// `face` it is given and stays inside the solid + DECOR_MAX_M. `draw` places one box on a face;
// a map with many fronts passes a lighter drawer that leaves out the sides nobody sees.

const SIGNS = [palette.signRed, palette.signBlue, palette.signYellow, palette.signGreen];
const AWNINGS = [palette.awningRed, palette.awningBlue];
const W = DECOR_MAX_M;

// Shop-house front, bottom to top: tiled step 0-0.15 m, open shop 0.15-2.75 m, rolled awning
// 2.75-2.97 m, sign 3.05-3.75 m, cables, then the upper floor from 4.05 m to the coping.
export const UPPER_Y = 4.05;

/** Ground-floor shop: tiled step, open front with crates of goods, a rolled striped awning. */
export function shopFront(solid, face, width, variant, { draw = faceBox } = {}) {
  const inner = width - 0.5;
  const parts = [
    draw(solid, face, [0, 0.075, W / 2], [width, 0.15, W], palette.tile),
    draw(solid, face, [0, 1.45, 0.01], [inner, 2.6, 0.02], palette.shopInterior),
  ];
  for (let u = -inner / 2 + 0.45; u < inner / 2 - 0.3; u += 0.8) {
    parts.push(draw(solid, face, [u, 0.45, 0.022], [0.6, 0.6, 0.006], palette.goods));
  }
  const awning = AWNINGS[variant % AWNINGS.length];
  const stripes = Math.max(4, Math.round(inner / 0.5));
  for (let i = 0; i < stripes; i++) {
    parts.push(draw(solid, face, [-inner / 2 + (i + 0.5) * inner / stripes, 2.86, W / 2],
      [inner / stripes, 0.22, W], i % 2 === 0 ? awning : palette.awningWhite));
  }
  return parts;
}

/**
 * A shop sign across the front: a coloured board with `lettering` (two plain bars unless given),
 * cables above.
 */
export function shopSign(solid, face, width, variant, { draw = faceBox, lettering = null } = {}) {
  const board = width - 0.3;
  return [
    draw(solid, face, [0, 3.4, 0.02], [board, 0.7, 0.04], SIGNS[variant % SIGNS.length]),
    ...lettering ?? [
      draw(solid, face, [0, 3.5, 0.042], [board * 0.7, 0.16, 0.006], palette.signText),
      draw(solid, face, [0, 3.27, 0.042], [board * 0.45, 0.09, 0.006], palette.signText),
    ],
    draw(solid, face, [0, 3.85, 0.03], [width, 0.05, 0.03], palette.cable),
    draw(solid, face, [0, 3.94, 0.03], [width, 0.035, 0.03], palette.cable),
  ];
}

/** Upper floor of a tall house: balcony door, window, an air-conditioner and a flush railing. */
export function balcony(solid, face, width, topY, variant, { draw = faceBox } = {}) {
  const doorH = topY - UPPER_Y, mid = (UPPER_Y + topY) / 2;
  const parts = [
    draw(solid, face, [-width / 4, mid, 0.01], [0.9, doorH, 0.02], palette.windowFrame),
    draw(solid, face, [-width / 4, mid, 0.02], [0.75, doorH - 0.12, 0.02], palette.glass),
    draw(solid, face, [width / 4, mid + 0.1, 0.01], [1, 0.8, 0.02], palette.windowFrame),
    draw(solid, face, [width / 4, mid + 0.1, 0.02], [0.85, 0.66, 0.02], palette.glass),
    draw(solid, face, [0, UPPER_Y + 0.9, 0.035], [width - 0.3, 0.05, 0.02], palette.metal),
  ];
  for (let u = -width / 2 + 0.3; u <= width / 2 - 0.25; u += 0.3) {
    parts.push(draw(solid, face, [u, UPPER_Y + 0.45, 0.035], [0.03, 0.9, 0.02], palette.metal));
  }
  if (variant % 3 === 0) {
    parts.push(draw(solid, face, [0, UPPER_Y + 0.35, W / 2], [0.5, 0.35, W], palette.windowFrame));
  }
  return parts;
}
