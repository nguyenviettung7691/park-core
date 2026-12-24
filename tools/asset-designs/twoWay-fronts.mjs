// SPDX-License-Identifier: CC-BY-NC-4.0
import { twoWayDoors } from '../../src/world/maps/twoWay.ts';
import { palette } from './palette.mjs';

// What stands on each house front of the two-way street (issue #117), by solid id without `two-way-`
// and the side it faces (`n` is -Z, `s` +Z, `e` +X, `w` -X). Items are [kind, where, options] as in
// `house-fronts.mjs`, with the wider shops and signs of `twoWay.mjs`. Shop names are plain trade words
// and every telephone number is made up: no real one starts with 000.

const { shutter, doorWood, gateMetal, signBlue, awningRed, awningGreen, awningBlue, awningOrange } = palette;
const GREEN = [0.2, 0.42, 0.34], BROWN = [0.5, 0.32, 0.2], BLUE = [0.3, 0.46, 0.6], TEAL = [0.26, 0.5, 0.5];
const WHITE = [0.86, 0.86, 0.82];

const TUTOR = { lines: ['GIA SƯ TOÁN', '000 246 810'], color: signBlue };
const LEASE = { lines: ['CHO THUÊ NHÀ', '000 135 790'], color: palette.signRed };

export const twoWayPlaster = {
  'house-n1': palette.plasterCream, 'house-n2': palette.plasterYellow, 'house-n3': palette.plasterSky,
  'house-n4': palette.plasterCream, 'house-n5': palette.plasterMint, 'house-n6': palette.plasterOchre,
  'house-n7': WHITE, 'house-n8': palette.plasterYellow, 'house-n9': palette.plasterRose,
  'house-n10': palette.plasterMint, 'house-n11': palette.plasterCream, 'house-n12': palette.plasterYellow,
  'house-n13': palette.plasterSky, 'house-n14': palette.plasterOchre, 'house-ne': palette.plasterMint,
  'house-nw': palette.plasterRose,
  'house-s1': palette.plasterMint, 'house-s2': palette.plasterRose, 'house-s3': palette.plasterYellow,
  'house-s4': palette.plasterSky, 'house-s5': WHITE, 'house-s6': palette.plasterOchre,
  'house-s7': palette.plasterCream, 'house-s8': palette.plasterYellow, 'house-sw': palette.plasterCream,
  'house-se': palette.plasterYellow,
  school: palette.plasterYellow,
};

export const twoWayFronts = {
  // North side, west to east.
  'house-nw n': [['shop', -31.7, { width: 3.9, kind: 'food', text: 'BÁNH CUỐN', sub: 'NÓNG', colors: 'red', awning: awningRed }],
    ['up', -32.8, { color: GREEN }], ['up', -30.8, { color: GREEN }]],
  'house-n1 n': [['shop', -27.4, { width: 3.6, kind: 'goods', text: 'HOA QUẢ', sub: 'NHẬP KHẨU', colors: 'green', lit: true, awning: awningGreen }],
    ['up', -28.4, { color: BROWN }], ['up', -26.4, { color: BROWN, open: false }], ['ac', -27.4, { y: 4.2 }]],
  'house-n2 n': [['shop', -23.4, { width: 3.2, kind: 'food', text: 'TRÀ SỮA', sub: 'MANG ĐI', colors: 'orange', lit: true }],
    ['balcony', -23.4, { width: 3.4, color: GREEN }]],
  'house-n3 n': [['shop', -19.2, { width: 4, kind: 'food', text: 'BÚN RIÊU', sub: 'BÁNH ĐA CUA', colors: 'yellow', height: 1.2, awning: awningOrange }]],
  'house-n4 n': [['shop', -14.9, { width: 3.4, kind: 'goods', text: 'SÁCH VỞ', sub: 'ĐỒ DÙNG HỌC TẬP', colors: 'blue', awning: awningBlue }],
    ['up', -13.8, { color: BLUE }], ['up', -15.5, { color: BLUE }]],
  'house-n5 n': [['shop', -10.4, { width: 4.3, kind: 'goods', text: 'SỬA XE ĐẠP', sub: 'BƠM VÁ LỐP', colors: 'cream', height: 1.35, awning: awningGreen }]],
  'house-n6 n': [['shop', -6.1, { width: 3, kind: 'food', text: 'PHỞ GÀ', colors: 'red', lit: true }],
    ['balcony', -6.1, { width: 2.8, color: BROWN }], ['blade', -7.65, { text: 'PHỞ', colors: 'red' }]],
  'house-n7 n': [['shop', -2.1, { width: 3.6, kind: 'window', text: 'NHA KHOA', sub: 'TRẺ EM', colors: 'cream', lit: true }],
    ['up', -3.2, { width: 0.8, color: TEAL }], ['up', -1, { width: 0.8, color: TEAL }]],
  'house-n8 n': [['shop', 2.5, { width: 4.1, kind: 'goods', text: 'GẠO SẠCH', sub: 'GIAO TẬN NHÀ', colors: 'yellow', height: 1.1, awning: awningRed }]],
  'house-n9 n': [['shop', 6.8, { width: 3.2, kind: 'window', text: 'ÁO DÀI', sub: 'MAY ĐO', colors: 'white' }],
    ['balcony', 6.8, { width: 3, color: palette.trafficWhite }], ['blade', 8.5, { text: 'MAY', colors: 'white' }]],
  'house-n10 n': [['shutter', 10.8, { width: 3, ad: LEASE }], ['up', 9.9, { color: BROWN }], ['up', 11.8, { color: BROWN }],
    ['meters', 9.05, { count: 1 }], ['number', 12.62, { text: '52' }]],
  'house-n11 n': [['shop', 15.2, { width: 4, kind: 'window', text: 'ĐIỆN THOẠI', sub: 'SỬA LẤY NGAY', colors: 'blue', height: 1.25, lit: true }]],
  'house-n12 n': [['shop', 19.5, { width: 3.5, kind: 'goods', text: 'VĂN PHÒNG PHẨM', sub: 'CẶP SÁCH BÚT MÁY', colors: 'orange', awning: awningOrange }],
    ['balcony', 19.5, { width: 3.6, color: BLUE }]],
  'house-n13 n': [['door', twoWayDoors.n13.at[0]], ['bars', 22.35, { width: 1 }], ['number', 24.55, { text: '60' }],
    ['post', 24.55], ['up', 22.4, { color: GREEN }], ['up', 24.1, { color: GREEN }], ['pipe', 24.95], ['lamp', 23.6]],
  'house-n14 n': [['shop', 27.3, { width: 3.8, kind: 'goods', text: 'GIÀY DÉP', sub: 'GIÁ RẺ', colors: 'red', awning: awningBlue }],
    ['up', 26.2, { color: TEAL }], ['up', 28.4, { color: TEAL }], ['ac', 27.3, { y: 4.2 }]],
  'house-ne n': [['shop', 31.75, { width: 3.9, kind: 'food', text: 'BIA HƠI', colors: 'yellow', lit: true, awning: awningGreen }],
    ['up', 30.7, { color: BLUE }], ['up', 32.8, { color: BLUE }]],
  // South side, west to east, up to the school.
  'house-sw s': [['shop', -31.7, { width: 3.9, kind: 'goods', text: 'RỬA XE', sub: 'THAY DẦU', colors: 'blue' }],
    ['up', -32.8, { color: BROWN }], ['up', -30.6, { color: BROWN }]],
  'house-s1 s': [['shop', -27.3, { width: 3.8, kind: 'goods', text: 'RAU SẠCH', sub: 'THỊT CÁ TƯƠI', colors: 'green', awning: awningGreen }],
    ['up', -28.3, { color: BLUE }], ['up', -26.2, { color: BLUE }]],
  'house-s2 s': [['shop', -23.2, { width: 3.2, kind: 'window', text: 'GỘI ĐẦU', sub: 'LÀM MÓNG', colors: 'white', height: 1.25, lit: true }]],
  'house-s3 s': [['folding', -19.7, { width: 2.4, color: signBlue }], ['number', -18.1, { text: '45' }], ['post', -18.1],
    ['balcony', -19.2, { width: 3.6, color: BROWN }], ['meters', -21, { count: 1 }], ['lamp', -18.1]],
  'house-s4 s': [['shop', -14.7, { width: 4.1, kind: 'food', text: 'CƠM BÌNH DÂN', sub: 'SÁNG TRƯA TỐI', colors: 'yellow', awning: awningBlue }],
    ['up', -13.5, { color: GREEN }], ['up', -15.4, { color: GREEN }]],
  'house-s5 s': [['shop', -10.5, { width: 3, kind: 'window', text: 'KÍNH MẮT', colors: 'cream', lit: true }],
    ['balcony', -10.5, { width: 2.8, color: TEAL }], ['blade', -8.95, { text: 'KÍNH', colors: 'blue' }]],
  'house-s6 s': [['shop', -6.4, { width: 4, kind: 'goods', text: 'ĐỒ GIA DỤNG', sub: 'XOONG CHẢO BÁT ĐĨA', colors: 'orange', height: 1.2, awning: awningRed }]],
  'house-s7 s': [['shutter', -2.1, { width: 2.8, color: shutter, ad: TUTOR }], ['number', -0.45, { text: '57' }],
    ['up', -3, { color: BROWN }], ['up', -1.1, { color: BROWN, open: false }], ['meters', -3.85, { count: 1 }]],
  'house-s8 s': [['shop', 1.95, { width: 3.86, kind: 'goods', text: 'ĐỒ CHƠI', sub: 'QUÀ TẶNG', colors: 'red', lit: true, awning: awningOrange }],
    ['up', 0.95, { color: GREEN }], ['up', 2.95, { color: GREEN }]],
  'house-se s': [['shop', 31.75, { width: 3.9, kind: 'window', text: 'BÁNH NGỌT', sub: 'SINH NHẬT', colors: 'white', lit: true }],
    ['up', 30.8, { color: GREEN }], ['up', 32.8, { color: GREEN }]],
  // The walls either side of the school yard.
  'house-s8 e': [['mural', -8.75], ['up', -8.2, { color: GREEN }], ['up', -10, { color: GREEN, open: false }]],
  'house-se w': [['slogan', -8.8, { lines: ['NÓI LỜI HAY', 'LÀM VIỆC TỐT'], width: 3.6 }],
    ['up', -8, { color: BLUE }], ['up', -10, { color: BLUE }], ['pipe', -6.75]],
};

/** Fronts along the cross streets, seen from the ends of the drive, `where` from the middle of each. */
export const crossFronts = [
  [['shutter', 0, { width: 2.8, color: shutter, text: 'SẮT THÉP', colors: 'blue' }], ['up', -0.8, { color: GREEN }], ['up', 0.9, { color: GREEN }]],
  [['folding', 0.2, { width: 2.3 }], ['up', 0, { width: 1.4, cage: true }], ['ac', -1.5], ['pipe', 1.8]],
  [['shutter', 0, { width: 3, color: palette.plasterMint, text: 'NHÔM KÍNH', colors: 'cream' }], ['up', 0, { width: 1.2, color: BLUE }]],
  [['double', -0.9, { color: doorWood }], ['bars', 0.8, { width: 1.2 }], ['up', -0.8, { color: BROWN }], ['up', 0.9, { color: BROWN, open: false }]],
  [['shutter', 0, { width: 2.8, color: palette.plasterSky, text: 'NỘI THẤT', colors: 'orange' }], ['up', -0.9, { color: TEAL }], ['up', 0.9, { color: TEAL }]],
  [['double', 0.9, { color: gateMetal }], ['bars', -0.8, { width: 1.1 }], ['up', 0, { width: 1.4, cage: true }], ['meters', -1.6]],
];
