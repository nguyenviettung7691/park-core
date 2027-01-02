// SPDX-License-Identifier: CC-BY-NC-4.0
import { carparkBuilding, carparkStreet } from '../../src/world/maps/carpark.ts';
import { signArrow } from './basement-hung.mjs';
import { clothes, front, KINDS, PLASTER, ROOFS, roofTop, wallFrame, write } from './house-fronts.mjs';
import { hashOf } from './layout-art.mjs';
import { palette } from './palette.mjs';
import {
  airConditioner, downPipe, roofTank, rollerShutter, sideRect,
} from './street-details.mjs';
import { block, boxFaces, disc, ground, rangesOf, recess, rect, wallAround } from './wall-art.mjs';

// The street south of the car park and the houses all round it (issue #117): what a driver sees through
// the gateways, over the parapets and from the roof. Faces are `{ points, color }`; `out` collects what
// shines (`lit`), every word written (`words`) and the boards on the front (`boards`).

const { frontZ, roadZ, tunnelX, passageM, gatewayM } = carparkStreet;
const GREEN = [0.2, 0.42, 0.34], BROWN = [0.5, 0.32, 0.2], BLUE = [0.3, 0.46, 0.6], TEAL = [0.26, 0.5, 0.5];
const SHUTTERS = [GREEN, BROWN, BLUE, TEAL];
const SIDE = [[2, 1], null, null, [0, 1], [0, -1], [2, -1]];

/** A house's top and sides, without the side `front` draws, its foot, and sides on the edge of the map. */
function shell(solid, [axis, sign], color, roof, hidden = []) {
  return boxFaces(...rangesOf(solid), color, roof).filter((_, i) => i !== 2
    && ![[axis, sign], ...hidden].some(([a, s]) => SIDE[i]?.[0] === a && SIDE[i]?.[1] === s));
}

/** A window seen from a distance: panes, two leaves folded back or shut, and a ledge. */
function plainWindow(frame, s, y, color, open, lit) {
  const h = 0.4, y1 = y + 1.1, faces = [rect(frame, [s - h, s + h], [y, y1], 0.012, palette.windowFrame),
    ...block(frame, [s - h - 0.05, s + h + 0.05], [y - 0.07, y], [0, 0.045], palette.coping).slice(0, 3)];
  if (open) {
    for (const side of [-1, 1]) {
      const pane = [s + side * 0.19 - 0.15, s + side * 0.19 + 0.15];
      const glass = rect(frame, pane, [y + 0.06, y1 - 0.06], 0.02, lit ? palette.windowWarm : palette.glass);
      (lit ?? faces).push(lit ? { ...glass, with: 'windows' } : glass);
    }
  }
  for (const side of [-1, 1]) {
    const m = s + side * (open ? 1.5 : 0.5) * h, leaf = [m - h / 2 + 0.02, m + h / 2 - 0.02];
    faces.push(rect(frame, leaf, [y, y1], 0.034, color),
      ...[0.1, 0.6].map((up) => rect(frame, [leaf[0] + 0.05, leaf[1] - 0.05], [y + up, y + up + 0.4], 0.038, color.map((c) => c * 0.72))));
  }
  return faces;
}

/** Panes behind a few iron bars, flat on the wall or, `reachM` out, as a cage with washing in it. */
function barred(frame, s, y, reachM, cloth) {
  const [s0, s1] = [s - 0.6, s + 0.6], y1 = y + 1.15, w = reachM || 0.035;
  const faces = [rect(frame, [s0 + 0.06, s1 - 0.06], [y, y1], 0.012, palette.windowFrame),
    rect(frame, [s0 + 0.13, s1 - 0.13], [y + 0.07, y1 - 0.07], 0.018, palette.glass),
    ...Array.from({ length: 6 }, (_, i) => rect(frame, [s0 + i * 0.236, s0 + i * 0.236 + 0.022], [y - 0.05, y1 + 0.05], w, palette.metal)),
    ...[y - 0.05, y + 0.55, y1].map((up) => rect(frame, [s0, s1], [up, up + 0.04], w - 0.003, palette.metal))];
  if (!reachM) return faces;
  return [...faces, ...block(frame, [s0, s1], [y1 + 0.05, y1 + 0.1], [0, reachM + 0.05], palette.roofTin),
    ...block(frame, [s0, s1], [y - 0.1, y - 0.05], [0, reachM], palette.metal),
    ...[[s0, -1], [s1, 1]].flatMap(([at, sign]) => [y + 0.55, y1].map((up) => sideRect(frame, at, sign, [0, reachM], [up, up + 0.04], palette.metal))),
    ...cloth.map((color, i) => rect(frame, [s0 + 0.12 + i * 0.36, s0 + 0.4 + i * 0.36], [y + 0.45 + (i % 2) * 0.1, y1 - 0.04], reachM - 0.03, color))];
}

/** Where the windows of each storey start, over the ground. */
const STOREYS_Y = [0.95, 3.95, 6.3];
/**
 * A plain house front: plaster under a coping, windows on every storey that fits over `fromY`, and what
 * people fix to their walls. Cheap, as many of them stand round the building.
 */
function facade(frame, [s0, s1], [fromY, topY], variant, out, storeys = STOREYS_Y) {
  const plaster = PLASTER[variant % PLASTER.length], width = s1 - s0;
  const faces = [rect(frame, [s0, s1], [fromY, topY], 0, plaster),
    ...block(frame, [s0, s1], [topY - 0.22, topY], [0, 0.045], palette.coping)];
  const shutter = SHUTTERS[(variant * 3) % SHUTTERS.length], columns = Math.max(1, Math.round(width / 2.2));
  storeys.filter((y) => y >= fromY && y + 1.35 < topY).forEach((y, level) => {
    // A band of paint or a ledge between the storeys.
    if (y - 0.75 > fromY) faces.push(...block(frame, [s0, s1], [y - 0.75, y - 0.65], [0, 0.03], palette.coping));
    for (let i = 0; i < columns; i++) {
      const s = s0 + (i + 0.5) * width / columns, kind = (variant + level * 2 + i * 3) % 7;
      if (kind === 0) faces.push(...barred(frame, s, y, 0, []));
      else if (kind === 3 && y > 2.6) faces.push(...barred(frame, s, y, 0.4, clothes(3, variant + i).map(([, color]) => color)));
      else faces.push(...plainWindow(frame, s, y, shutter, kind !== 5, kind === 1 ? out.lit : null));
      if (kind === 4 && y > 2.6 && i + 1 < columns) faces.push(...airConditioner(frame, s + width / columns / 2, y - 0.1));
    }
  });
  if (width > 3) faces.push(...downPipe(frame, s0 + 0.18, [fromY, topY - 0.25], palette.coping));
  return faces;
}

/** The opening of a ticket window, along the wall from its middle and over the ground. */
const TICKET_WINDOW = { s: [-0.62, 0.62], y: [1, 1.8] };

/** A wall round one opening, in four pieces that meet only at their corners: no light shows through a seam. */
function wallRound({ at }, [s0, s1], [y0, y1], { s: [a, b], y: [c, d] }, color) {
  const outer = [[s0, y0], [s1, y0], [s1, y1], [s0, y1]], inner = [[a, c], [b, c], [b, d], [a, d]];
  return outer.map((corner, i) => ({ color,
    points: [corner, outer[(i + 1) % 4], inner[(i + 1) % 4], inner[i]].map(([s, y]) => at(s, y, 0)) }));
}

/** A blind side wall, with the marks of rain and the small windows of its stairs, and an `opening` if it has one. */
function blindWall(frame, topM, variant, opening) {
  const plaster = PLASTER[(variant * 2 + 1) % PLASTER.length].map((c) => c * 0.93), { half } = frame;
  const wall = [[-half, half], [0, topM]];
  const faces = [...opening ? wallRound(frame, ...wall, opening, plaster) : [rect(frame, ...wall, 0, plaster)],
    ...block(frame, [-half, half], [topM - 0.18, topM], [0, 0.04], palette.coping)];
  for (const t of [-0.7, -0.15, 0.4, 0.8]) {
    const s = t * half, h = 0.8 + ((variant + Math.round(t * 10)) & 3) * 0.35;
    faces.push({ color: plaster.map((c, k) => (c * 2 + palette.grime[k]) / 3), points: [frame.at(s - 0.12, topM - 0.18, 0.004),
      frame.at(s + 0.12, topM - 0.18, 0.004), frame.at(s, topM - 0.18 - h, 0.004)].reverse() });
  }
  // None where an advertisement is painted.
  for (const y of WALL_ADS[variant] ? [1.6] : [1.6, 4.6]) {
    const s = ((variant % 3) - 1) * half * 0.5;
    faces.push(rect(frame, [s - 0.35, s + 0.35], [y, y + 0.8], 0.012, palette.windowFrame),
      ...[0, 1, 2].map((i) => rect(frame, [s - 0.29, s + 0.29], [y + 0.07 + i * 0.24, y + 0.25 + i * 0.24], 0.018, palette.glass)));
  }
  return faces;
}

/** Shops along the far side that the street and the roof look at, by their number in the layout. */
const SHOPS = {
  // The building over the street hides this one's west half from the first floor up.
  6: [['shop', 8.5, { width: 1.9, kind: 'goods', text: 'LỐP XE', colors: 'blue' }], ['shutter', 6.1, { width: 2.2, color: GREEN }], ['up', 8.5, { color: GREEN }]],
  7: [['shop', 12, { width: 4, kind: 'food', text: 'BÚN CHẢ HÀ NỘI', colors: 'red', awning: palette.awningRed }],
    ['balcony', 12, { width: 3.6, color: BROWN, washing: true }]],
  8: [['shop', 16.75, { width: 3.4, kind: 'food', text: 'CÀ PHÊ TRỨNG', colors: 'yellow', awning: palette.awningOrange }], ['up', 15.7, { color: TEAL }],
    ['up', 17.8, { color: TEAL }]],
  9: [['shutter', 21, { width: 2.8, color: palette.shutter, text: 'RỬA XE Ô TÔ', colors: 'green' }], ['up', 20.2, { color: BLUE }],
    ['up', 21.8, { color: BLUE, open: false }]],
};

/** What is painted on the blind walls in the east, over the parapets of the strip. */
const WALL_ADS = {
  2: [['KHOAN CẮT BÊ TÔNG', 4.7, 0.42, palette.signRed], ['000 234 567', 4.1, 0.42, palette.signRed]],
  4: [['SƠN NHÀ TRỌN GÓI', 7.3, 0.5, palette.signBlue], ['000 345 678', 6.55, 0.5, palette.signBlue]],
  6: [['CHO THUÊ KHO', 7.2, 0.5, palette.signRed], ['000 456 789', 6.5, 0.45, palette.signRed]],
};

/** One house of the layout: a neighbour, a shop over the street, or the building across it. */
export function house(solid, out) {
  const id = solid.id.slice('carpark-house-'.length), ranges = rangesOf(solid);
  const [, [, topM]] = ranges, variant = hashOf(solid.id) % 97;
  const roof = ROOFS[variant % ROOFS.length], [, number] = /-(\d+)$/.exec(id) ?? [];
  if (id === 'over') return overStreet(solid, out);
  const facing = id.startsWith('north') ? [2, 1] : id.startsWith('west') ? [0, 1]
    : id.startsWith('east') || id === 'end' ? [0, -1] : [2, -1];
  const frame = wallFrame(solid, ...facing), whole = [-frame.half, frame.half];
  if (id.startsWith('north') || id.startsWith('west')) {
    const n = Number(number) + (id.startsWith('west') ? 3 : 0);
    return [...shell(solid, facing, PLASTER[n % PLASTER.length], roof, id.startsWith('west') ? [[0, -1]] : [[2, -1]]),
      ...facade(frame, whole, [0, topM], n, out), ...roofTop(ranges, facing, n, 9, id.startsWith('west') && n % 2 === 0)];
  }
  if (id.startsWith('east')) {
    // The last one stands right behind the street front, and the room of the ticket window there reaches into it.
    // The opening is 2 cm larger than that all round, so that its edges end behind the faces of the room.
    const middle = frame.sOf((frontZ[0] + frontZ[1]) / 2), { s: [s0, s1], y: [y0, y1] } = TICKET_WINDOW;
    const opening = middle < frame.half ? { s: [middle + s0 - 0.02, middle + s1 + 0.02], y: [y0 - 0.02, y1 + 0.02] } : null;
    return [...shell(solid, facing, palette.coping, palette.coping, [[0, 1]]), ...blindWall(frame, topM, Number(number), opening),
      ...(WALL_ADS[number] ?? []).flatMap(([text, y, capM, color]) =>
        write(out, frame, text, [0, y], capM, 2 * frame.half - 0.8, 0.012, color))];
  }
  if (id === 'end') {
    return [...shell(solid, facing, palette.plasterOchre, palette.coping, [[0, 1]]), ...facade(frame, whole, [0, topM], 5, out, [3.95]),
      ...[-1.6, 1.4].flatMap((s) => rollerShutter(frame, s, 2.4)),
      ...block(frame, [-2.8, 2.6], [2.86, 3.3], [0, 0.035], palette.signOrange),
      ...write(out, frame, 'SỬA CHỮA Ô TÔ', [-0.1, 2.96], 0.22, 5, 0.041, palette.trafficWhite)];
  }
  const n = Number(id), plaster = PLASTER[(n + 1) % PLASTER.length];
  const faces = shell(solid, facing, plaster, roof, [[2, 1]]);
  // The first five stand behind the passage, where only the tail of a car can be made out.
  if (!SHOPS[n]) return [...faces, rect(frame, whole, [0, topM], 0, plaster), ...rollerShutter(frame, 0, 3, SHUTTERS[n % 4])];
  return [...faces, ...front({ ...frame, plaster }, [whole], SHOPS[n], n + 1, out, KINDS),
    ...roofTop(ranges, facing, n + 1, 9, false)];
}

/** The houses that stand on the front and over the street, and the way in under them. */
function overStreet(solid, out) {
  const facing = [2, -1], frame = wallFrame(solid, ...facing), end = wallFrame(solid, 0, 1);
  const [xs, [, topM], zs] = rangesOf(solid), FROM_Y = 5.35, HOUSES = 6;
  const faces = boxFaces(xs, [passageM, topM], zs, palette.plasterCream, palette.roofGrey).filter((_, i) => ![3, 5].includes(i));
  const step = 2 * frame.half / HOUSES;
  // Below the front's top the wall is hidden behind it.
  for (let i = 0; i < HOUSES; i++) {
    const s0 = -frame.half + i * step;
    faces.push(...facade(frame, [s0, s0 + step], [FROM_Y, topM], [2, 0, 5, 3, 1, 4][i], out, [5.75, 7.4]));
  }
  // The end over the open street: a warm wall with windows, the height of the passage on its lintel.
  faces.push(...facade(end, [-end.half, end.half], [passageM + 0.4, topM], 1, out, [3.95, 6.4]),
    ...stripes(end, [-end.half, end.half], [passageM, passageM + 0.4], palette.kerbPaint, palette.trim, 0.001));
  return faces;
}

/** Upright stripes that lean, two colours by turns, over a whole band of a wall. */
export function stripes(frame, [s0, s1], [y0, y1], colorA, colorB, w, stepM = 0.4) {
  const count = Math.round((s1 - s0) / stepM), step = (s1 - s0) / count, lean = Math.min(step * 0.8, (y1 - y0) * 0.6);
  return [rect(frame, [s0, s1], [y0, y1], w, colorA), ...Array.from({ length: Math.floor(count / 2) }, (_, i) => {
    const a = s0 + (2 * i + 0.5) * step;
    return { color: colorB, points: [frame.at(a, y0, w + 0.005), frame.at(a + step - lean / 2, y0, w + 0.005),
      frame.at(a + step + lean / 2, y1, w + 0.005), frame.at(a + lean, y1, w + 0.005)] };
  })];
}

/** Boards on the inner side of the street front, by deck: [text, world x, foot, width, board, ink, arrow]. */
const BOARDS = {
  west: [
    ['TẮT MÁY KHI ĐỖ XE', -13.4, 1.5, 4, 'signBlue', 'trafficWhite'],
    ['NHƯỜNG NGƯỜI ĐI BỘ', -5.9, 1.5, 4, 'signGreen', 'trafficWhite'],
    ['CẤM HÚT THUỐC', 1.2, 1.5, 3, 'signRed', 'trafficWhite'],
    ['GIỮ VÉ CẨN THẬN', -13.4, 4.4, 3.6, 'signYellow', 'trim'],
    ['ĐI CHẬM', -0.4, 4.4, 2.6, 'signRed', 'trafficWhite'],
  ],
  middle: [['CẢM ƠN QUÝ KHÁCH', 14.9, 1.5, 3.4, 'signGreen', 'trafficWhite'], ['KHÓA XE CẨN THẬN', 14.9, 4.4, 3.4, 'signBlue', 'trafficWhite']],
  east: [],
};

/** Pierced blocks in the wall, `columns` wide and three high, that let the air through. */
const vents = (frame, s, y, columns) => {
  const cell = 0.3, half = columns * cell / 2;
  return [rect(frame, [s - half - 0.04, s + half + 0.04], [y - 0.04, y + 3 * cell], 0.012, palette.coping),
    ...Array.from({ length: columns * 3 }, (_, i) => {
      const [a, b] = [s - half + (i % columns) * cell, y + Math.floor(i / columns) * cell];
      return rect(frame, [a + 0.04, a + cell - 0.04], [b, b + cell - 0.06], 0.018, palette.trim);
    })];
};

/** A ticket window in the side of a gateway, at the height of a driver's arm, with someone behind it. */
function ticketWindow(frame, out) {
  const window = TICKET_WINDOW, { half } = frame;
  const [back, ...sides] = recess(frame, window, 0.5, palette.lobbyWall);
  out.lit.push({ ...back, color: palette.windowWarm },
    ...block(frame, [-0.75, 0.75], [1.9, 2.2], [0, 0.03], palette.flagYellow),
    ...write(out, frame, 'VÉ XE', [0, 1.97], 0.16, 1.2, 0.036, palette.trim));
  return [...wallAround(frame, [-half, half], [0, gatewayM], [window], palette.signBlue), ...sides,
    rect(frame, [-half, half], [gatewayM, 5.35], 0, palette.plasterCream),
    rect(frame, [-0.45, 0.05], [1, 1.34], -0.42, palette.bandBlue),
    disc({ at: (s, y, w) => frame.at(s - 0.2, y, w) }, 1.48, 0.13, -0.41, palette.bark, 10),
    rect(frame, [0.2, 0.52], [1.04, 1.3], -0.34, palette.trim),
    ...block(frame, [-0.7, 0.7], [0.93, 1], [0, 0.04], palette.waterTank),
    ...stripes(frame, [-half, half], [0, 0.5], palette.kerbPaint, palette.trim, 0.01)];
}

/** One piece of the street front: its wall to the decks, the sides of the gateways and its roof. */
export function streetFront(solid, out) {
  const id = solid.id.slice('carpark-front-'.length);
  const inner = wallFrame(solid, 2, -1), outer = wallFrame(solid, 2, 1), ranges = rangesOf(solid), [xs, [y0, y1], zs] = ranges;
  if (id.startsWith('over')) {
    const wall = [-inner.half, inner.half];
    return [...boxFaces(xs, [y0, y1], zs, palette.plasterCream, palette.roofGrey),
      ...[inner, outer].flatMap((frame) => stripes(frame, wall, [y0, y0 + 0.25], palette.trafficWhite, palette.trafficRed, 0.006)),
      // How high a car may be.
      ...[inner, outer].flatMap((frame) => [rect(frame, [-0.5, 0.5], [y0, y0 + 0.25], 0.012, palette.trafficWhite),
        ...write(out, frame, '2,2 m', [0, y0 + 0.055], 0.14, 0.9, 0.018, palette.trafficRed)]),
      ...vents(inner, 0, 4.05, 6),
      // The soffit of the gateway, over every driver's head.
      { color: palette.edgeStone, points: ground(xs, zs, y0 - 0.002, palette.edgeStone).points.reverse() }];
  }
  const window = { west: [0, 1], east: [0, -1] }[id], booth = window && wallFrame(solid, ...window);
  // The one in the east is thinner than its ticket window is deep: the wall of the house behind it closes it.
  const faces = [...shell(solid, window ?? [1, 1], palette.plasterCream, palette.roofGrey, id === 'east' ? [[0, 1]] : []),
    ...booth ? ticketWindow(booth, out) : []];
  // A painted foot on both decks, seen over the parapets.
  for (const [y, color] of [[1.05, palette.bandGreen], [3.85, palette.bandBlue]]) {
    faces.push(rect(inner, [-inner.half, inner.half], [y, y + 0.2], 0.008, color));
  }
  for (const [text, x, y, widthM, board, ink, arrow] of BOARDS[id]) {
    const s = inner.sOf(x);
    out.boards.push({ text, arrow, at: inner.at(s, y, 0), axis: inner.axis, sign: inner.sign, widthM, heightM: 0.62 });
    faces.push(...block(inner, [s - widthM / 2, s + widthM / 2], [y, y + 0.62], [0, 0.03], palette[board]),
      ...write(out, inner, text, [s + (arrow ? 0.3 : 0), y + 0.18], 0.27, widthM - (arrow ? 1 : 0.4), 0.036, palette[ink]),
      ...arrow ? signArrow(inner, arrow, s - widthM / 2 + 0.42, y + 0.31, 0.44, 0.036, palette[ink]) : []);
  }
  if (id === 'west') {
    for (const [x, y, columns] of [[-9.4, 1.5, 6], [-2.6, 1.5, 6], [4.6, 1.5, 4], [-8.4, 4.25, 8], [-4.6, 4.25, 6], [4, 4.25, 8]]) {
      faces.push(...vents(inner, inner.sOf(x), y, columns));
    }
    for (const x of [-15, -8, 3.4]) faces.push(...roofTank([x, y1, 23], true));
    for (const x of [-11, -3, -1.8]) faces.push(...boxFaces([x - 0.45, x + 0.45], [y1, y1 + 0.62], [22.7, 23.05], palette.windowFrame));
  }
  if (id === 'middle') {
    // The sides of both gateways.
    for (const sign of [-1, 1]) faces.push(...stripes(wallFrame(solid, 0, sign), [-1, 1], [0, 0.5], palette.kerbPaint, palette.trim, 0.01));
    faces.push(...vents(inner, inner.sOf(17.2), 4.25, 4));
  }
  return faces;
}

/** Asphalt, gutters and a worn middle line on the street; paving in the yards behind the neighbours' fronts. */
export function streetPaint() {
  const [z0, z1] = roadZ, flat = (xs, zs, y, color) => ground(xs, zs, y, color);
  const { halfX, halfZ, stripX } = carparkBuilding;
  return [
    flat([-23, stripX], [z0, z1], 0.004, palette.asphalt),
    flat([-23, stripX], [z0, z0 + 0.35], 0.008, palette.kerb), flat([-23, stripX], [z1 - 0.5, z1], 0.008, palette.sidewalkTile),
    ...Array.from({ length: 7 }, (_, i) => flat([tunnelX - 7 + i * 3, tunnelX - 5.4 + i * 3], [26.94, 27.06], 0.01, palette.roadWhite)),
    flat([13.4, 15], [25, 26.1], 0.007, palette.asphaltPatch), flat([5.2, 6.6], [28, 28.8], 0.007, palette.asphaltPatch),
    ...[[12.8, 28.6], [18.2, 25.2]].map(([x, z]) => ({ color: palette.metal, points: Array.from({ length: 12 }, (_, i) =>
      [x + 0.34 * Math.cos(-i * Math.PI / 6), 0.011, z + 0.34 * Math.sin(-i * Math.PI / 6)]) })),
    // Both gateways.
    ...[[7.5, 11.9], [18.25, 22.35]].map((xs) => flat(xs, frontZ, 0.004, palette.yardConcrete)),
    // The lanes between the building and its neighbours.
    flat([-23, 22.6], [-27, -halfZ], 0.004, palette.asphaltPatch), flat([-21, -halfX], [-halfZ, frontZ[0]], 0.004, palette.asphaltPatch),
    ...[-26.6, -22.7].map((z) => flat([-21, 22.6], [z, z + 0.3], 0.008, palette.gutter)),
    ...[-20.7, -18.6].map((x) => flat([x, x + 0.25], [-22, 22], 0.008, palette.gutter)),
  ];
}
