// SPDX-License-Identifier: CC-BY-NC-4.0
import { alleyDoors } from '../../src/world/maps/alley.ts';
import { palette } from './palette.mjs';

// What stands on each house front of the alley (issue #117), by solid id without `alley-` and the
// side it faces: `e` is +X, `w` -X, `s` +Z and `n` -Z. Every item is [kind, where, options], `where`
// being the world x or z along the front. `alley.mjs` draws the kinds. Shop names are plain trade
// words and every telephone number is made up: no real one starts with 000.

const { shutter, doorWood, gateMetal, signBlue, plasterMint } = palette;
const GREEN = [0.2, 0.42, 0.34], BROWN = [0.5, 0.32, 0.2], BLUE = [0.3, 0.46, 0.6], TEAL = [0.26, 0.5, 0.5];

/** Painted by hand or stencil on many a wall: we cut and drill concrete; rooms to let. */
const DRILL = { lines: ['KHOAN CẮT BÊ TÔNG', '000 123 456'], color: palette.signRed };
const DRILL_BLUE = { lines: ['KHOAN CẮT', 'BÊ TÔNG', '000 345 678'], color: palette.signBlue };
const ROOMS = { lines: ['CHO THUÊ PHÒNG', '000 456 789'], color: palette.signBlue };
const DRAINS = { lines: ['THÔNG CỐNG', '000 987 654'], color: palette.trim };

/** The wall colour of a house, where the hash of its id would put two alike side by side. */
export const alleyPlaster = {
  'house-w1': palette.plasterMint, 'house-w2': palette.plasterCream, 'house-w3': palette.plasterYellow,
  'house-w4': palette.plasterSky, 'house-w5': palette.plasterOchre, 'house-w6': palette.plasterMint,
  'house-w7': palette.plasterYellow,
  'house-n1': palette.plasterYellow, 'house-e1': palette.plasterRose, 'house-e2': palette.plasterCream,
  'house-e3': palette.plasterSky, 'house-e4': palette.plasterOchre,
  'house-n2': palette.plasterMint, 'house-n3': palette.plasterRose, 'house-n4': palette.plasterCream,
  'house-n5': palette.plasterYellow, 'house-n6': palette.plasterSky, 'house-n7': palette.plasterOchre,
  'house-s1': palette.plasterSky, 'house-s2': palette.plasterYellow, 'house-s3': palette.plasterCream,
  'house-s4': palette.plasterRose, 'house-s5': palette.plasterMint, 'house-s6': palette.plasterYellow,
  'house-c1': palette.plasterRose, 'house-c2': palette.plasterCream, 'house-c3': palette.plasterMint,
  'house-c4': palette.plasterSky, 'house-c5': palette.plasterYellow, 'house-c6': palette.plasterCream,
  'house-c7': palette.plasterRose,
};

/** Nothing here reaches out over a parking spot of lesson 5: the learner watches those from above. */
export const alleyFronts = {
  // Lane A, west side, from the shut gate south.
  'house-w7 e': [['folding', 16.7, { width: 2.2 }], ['number', 18.15, { text: '42' }], ['meters', 18.5],
    ['balcony', 17.2, { width: 2.8, color: BROWN }], ['ac', 15.8]],
  'house-w6 e': [['flag', 13.45], ['door', alleyDoors.w6.at[1]], ['bars', 12.1, { width: 1.1 }], ['post', 14.25],
    ['number', 14.25, { text: '40' }], ['up', 12.5, { color: GREEN }], ['up', 14.4, { color: GREEN, open: false }],
    ['pipe', 15.2], ['lamp', 13.4]],
  'house-w5 e': [['shop', 9.5, { width: 2.9, kind: 'goods', text: 'TẠP HÓA', colors: 'red', awning: palette.awningBlue }],
    ['balcony', 9.5, { width: 3, color: GREEN, washing: true }], ['number', 11.18, { text: '38' }]],
  'house-w4 e': [['vents', 4.2], ['door', alleyDoors.w4.at[1]], ['bars', 6.4, { width: 1.3 }], ['meters', 5.55],
    ['number', 5.55, { text: '36' }],
    ['up', 5.7, { width: 1.5, cage: true }], ['lamp', 4.7], ['ac', 6.9]],
  'house-w4 n': [['pipe', -14.85], ['ac', -14.3]],
  // The yard at corner 1.
  'house-w3 e': [['vents', 3.05], ['shop', 0.95, { width: 2.2, kind: 'window', text: 'CẮT TÓC', colors: 'blue', depth: 0.9 }],
    ['loggia', 1.3, { width: 2.7 }], ['up', 1.3, { level: 2, color: BROWN }], ['number', 2.35, { text: '34' }], ['pipe', 3.4]],
  'house-w2 e': [['flag', -2.65], ['door', alleyDoors.w2.at[1]], ['bars', -1.35, { width: 0.9 }],
    ['sign', -4.08, { text: 'TRÀ ĐÁ', colors: 'green', width: 1.25 }],
    ['number', -1.95, { text: '32' }], ['up', -1.6, { color: BLUE }], ['up', -3.7, { color: BLUE }]],
  'house-w1 s': [['posters', -14.3, { count: 3 }], ['ac', -14.5], ['pipe', -13.75], ['up', -14.45, { width: 0.7, color: GREEN }]],
  'house-w1 e': [['folding', -6.1, { width: 2 }], ['number', -7.35, { text: '30' }], ['shutter', -8.6, { width: 1.7 }],
    ['balcony', -6.4, { width: 2.6, color: BLUE }], ['meters', -7.6]],
  // Lane A, east side.
  'house-e4 w': [['bars', 16.9, { width: 1.5, foot: 1.25 }], ['ad', 18.3, { ...DRAINS, width: 1.1, y: 1.35 }], ['meters', 18.7],
    ['up', 16.3, { color: BLUE }], ['up', 18.1, { color: BLUE }], ['pipe', 15.95]],
  'house-e3 w': [['flag', 13.95], ['shutter', 13.9, { width: 2.7, ad: DRILL }], ['up', 13, { color: BROWN }],
    ['up', 14.9, { color: BROWN, open: false }],
    ['ac', 12.6], ['number', 15.55, { text: '41' }]],
  'house-e2 w': [['shop', 10.1, { width: 2.9, kind: 'goods', text: 'SỬA XE MÁY', colors: 'blue', awning: palette.awningOrange }],
    ['balcony', 10.1, { width: 3, color: BROWN, cage: true }], ['number', 11.8, { text: '39' }]],
  'house-e1 w': [['flag', 6.2], ['door', alleyDoors.e1.at[1]], ['bars', 6.75, { width: 1.5 }], ['post', 5.65],
    ['number', 5.65, { text: '37' }],
    ['up', 5.2, { color: GREEN }], ['up', 7.2, { color: GREEN }], ['ac', 6.2], ['pipe', 8.05], ['lamp', 4.7]],
  'house-n1 w': [['folding', 2.1, { width: 2.1, color: signBlue }], ['number', 0.65, { text: '35' }], ['meters', 0.3],
    ['balcony', 1.9, { width: 2.8, color: palette.trafficWhite }], ['posters', 0.2, { count: 1 }]],
  // Cross lane, north side.
  'house-n1 n': [['bars', -9.1, { width: 1.2 }], ['ad', -7.35, { ...DRILL_BLUE, width: 1.7, y: 1.2 }],
    ['up', -9.1, { color: GREEN }],
    ['up', -7.2, { color: GREEN }], ['ac', -8.1], ['pipe', -6.15]],
  'house-n2 n': [['shutter', -4.6, { width: 2.1 }], ['number', -3.3, { text: '33' }],
    ['up', -4.6, { width: 1.4, cage: true }], ['meters', -5.75]],
  'house-n3 n': [['door', alleyDoors.n3.at[0]], ['post', -0.65], ['number', -0.65, { text: '31' }], ['posters', -2.5, { count: 2 }],
    ['balcony', -1.5, { width: 2.4, color: GREEN }], ['lamp', -1.5]],
  'house-n3 e': [['vents', 0.1], ['ad', 1, { ...ROOMS, width: 1.9, y: 1.3 }], ['ac', 0.4], ['up', 1.4, { color: BROWN }]],
  'house-n4 n': [['flag', 2.3], ['shutter', 2.3, { width: 2.7, text: 'MAY ĐO', colors: 'white' }],
    ['up', 1.3, { color: BLUE }], ['up', 3.3, { color: BLUE }],
    ['meters', 0.35, { count: 1 }]],
  'house-n5 n': [['shop', 6.9, { width: 3, kind: 'food', text: 'BÚN CHẢ', colors: 'yellow' }],
    ['loggia', 6.9, { width: 3 }], ['up', 6.9, { level: 2, color: BROWN }], ['number', 8.9, { text: '27' }]],
  'house-n6 n': [['folding', 11.3, { width: 2.4 }], ['number', 9.65, { text: '25' }], ['meters', 13], ['up', 10.4, { color: TEAL }],
    ['up', 12.4, { color: TEAL }], ['ac', 11.9]],
  'house-n7 w': [['bars', 1, { width: 1.1 }], ['up', 1, { width: 1.1, cage: true }], ['pipe', 2.05]],
  'house-n7 n': [['vents', 14.3], ['double', 14.9, { color: doorWood, canopy: false }], ['bars', 17, { width: 1.5 }],
    ['number', 15.9, { text: '23' }],
    ['loggia', 16.5, { width: 3 }], ['pipe', 18.9]],
  // Cross lane, south side.
  'house-s1 s': [['shutter', -8.8, { width: 2.2, text: 'GIẶT LÀ', colors: 'cream' }],
    ['up', -8.8, { width: 1.2, color: BROWN }], ['pipe', -7.35]],
  'house-s1 w': [['vents', -8.5], ['ad', -6.3, { ...DRILL, width: 1.8, y: 1.3 }], ['bars', -8.2, { width: 1.1 }],
    ['up', -7.2, { color: BROWN }],
    ['pipe', -9.35], ['ac', -6.1]],
  'house-s2 s': [['door', alleyDoors.s2.at[0]], ['bars', -6.4, { width: 1.1 }], ['number', -5.6, { text: '28' }], ['lamp', -4.8],
    ['balcony', -5.6, { width: 2.7, color: GREEN }], ['up', -5.6, { level: 2, color: GREEN }]],
  'house-s3 w': [['posters', -4.35, { count: 2 }], ['ac', -4.5], ['pipe', -3.75]],
  'house-s3 s': [['flag', -1.85], ['folding', -2.6, { width: 1.9 }], ['bars', -0.8, { width: 0.9 }],
    ['number', -1.4, { text: '26' }],
    ['up', -2.7, { color: BLUE }], ['up', -1, { color: BLUE, open: false }]],
  'house-s4 s': [['shutter', 1.8, { width: 2.5, ad: ROOMS }], ['balcony', 1.8, { width: 2.9, color: signBlue, washing: true }],
    ['number', 3.3, { text: '24' }]],
  'house-s5 s': [['double', 4.6, { color: gateMetal, canopy: false }], ['bars', 6, { width: 1.1 }],
    ['number', 5.32, { text: '22' }], ['up', 5.3, { width: 1.2, cage: true, out: 0.35 }],
    ['meters', 3.85, { count: 1 }], ['ac', 6.4]],
  'house-s6 s': [['double', 7.9, { color: doorWood, canopy: false }], ['notices', 9.4], ['up', 8, { color: TEAL }],
    ['up', 9.6, { color: TEAL }],
    ['pipe', 10.25]],
  'house-s6 e': [['vents', -6.35], ['shutter', -5.1, { width: 2.2, text: 'ĐIỆN NƯỚC', colors: 'yellow' }],
    ['bars', -8.4, { width: 1.1, foot: 1.2 }],
    ['number', -6.6, { text: '20' }], ['up', -5.1, { color: TEAL }], ['up', -7.6, { color: TEAL, open: false }], ['ac', -6.9],
    ['meters', -9.25, { count: 1 }]],
  // Lane C.
  'house-c1 e': [['folding', -11.4, { width: 2.3 }], ['number', -12.85, { text: '18' }],
    ['balcony', -11.5, { width: 3, color: BROWN, washing: true }],
    ['posters', -10, { count: 1 }]],
  'house-c2 e': [['flag', -15.2], ['shutter', -15.2, { width: 2.5, ad: DRAINS }], ['up', -14.3, { color: GREEN }],
    ['up', -16.1, { color: GREEN }], ['ac', -15.2]],
  'house-c3 e': [['double', -18.2, { color: doorWood }], ['up', -18.2, { color: BROWN }], ['number', -17.25, { text: '14' }]],
  'house-c4 w': [['shop', -5.2, { width: 2.3, kind: 'food', text: 'CƠM TẤM', colors: 'orange', awning: palette.awningGreen }],
    ['up', -4.4, { color: BLUE }], ['up', -6, { color: BLUE }]],
  'house-c4 s': [['folding', 17, { width: 2.3 }], ['number', 15.5, { text: '21' }], ['up', 16, { color: BLUE }],
    ['up', 18, { color: BLUE }],
    ['ac', 17], ['posters', 18.7, { count: 1 }]],
  'house-c5 w': [['double', -7.75, { color: doorWood }], ['balcony', -8.3, { width: 2.6, color: palette.trafficWhite }]],
  'house-c6 s': [['vents', 14.3], ['ac', 14.25, { y: 3.3 }], ['pipe', 13.75]],
  'house-c6 w': [['flag', -11.9], ['shutter', -12.2, { width: 2.6, text: 'SÁCH CŨ', colors: 'green' }],
    ['up', -10.95, { color: BROWN }], ['up', -12.85, { color: BROWN }], ['meters', -14.2], ['number', -10.5, { text: '17' }]],
  'house-c7 w': [['vents', -18.6], ['shop', -16.6, { width: 2.5, kind: 'goods', text: 'TRÁI CÂY', colors: 'orange', awning: palette.awningRed }],
    ['balcony', -16.6, { width: 3, color: BLUE }], ['number', -18.3, { text: '15' }], ['pipe', -19.2]],
};

/** Fronts of the bends out of sight past the gateways, one after another, `where` from the middle of each. */
export const hiddenFronts = [
  [['shutter', 0, { width: 2.4, color: shutter }], ['up', -0.8, { color: GREEN }], ['up', 0.9, { color: GREEN }], ['pipe', 1.8]],
  [['folding', 0.3, { width: 2 }], ['balcony', 0, { width: 2.7, color: BROWN }], ['ac', -1.4]],
  [['double', -0.9, { color: doorWood }], ['bars', 0.8, { width: 1.2 }], ['up', 0, { width: 1.5, cage: true }]],
  [['shutter', 0, { width: 2.2, color: plasterMint }], ['up', 0, { color: BLUE }], ['meters', 1.5]],
  [['bars', -0.7, { width: 1.1 }], ['double', 0.9, { color: gateMetal }], ['up', -0.9, { color: TEAL }],
    ['up', 0.9, { color: TEAL, open: false }]],
];
