// SPDX-License-Identifier: CC-BY-NC-4.0
import { boxGeometry, cylinderXGeometry, facesGeometry, mergeGeometry,
  torusGeometry, transformGeometry } from '../asset-geometry.mjs';
import { palette } from './palette.mjs';
import { GATE_CHANNEL_X, GATE_NOTCH_X, GATE_ROW_PITCH_M, windshields } from '../../src/vehicle/asset-contract.ts';
import { GATE_GEARS } from '../../src/vehicle/shifter.ts';

export function authorVehicle({ root, addNode, addMesh }, assetId, data) {
  const cuv = assetId === 'cuv';
  const paint = cuv ? [0.74, 0.66, 0.52] : [0.43, 0.23, 0.52];
  const height = data.bodySizeM[1], length = data.bodySizeM[2];
  const roofY = height - (cuv ? 0.075 : 0);
  const half = length / 2, belt = cuv ? 0.99 : 0.83;
  const frontZ = -(1 - data.frontWeightFraction) * data.wheelbaseM;
  const rearZ = data.frontWeightFraction * data.wheelbaseM;
  const exterior = addNode('Exterior', root);
  const part = (size, center, color, rotation) =>
    transformGeometry(boxGeometry(size, color), center, rotation);
  if (!cuv) {
    authorSedanExterior({ addNode, addMesh }, data,
      { exterior, paint, part, frontZ, rearZ, half, belt, roofY, roofFront: frontZ });
    authorCabin({ root, addNode, addMesh }, data, { roofFront: frontZ, part }, sedanCabin(data));
    authorWheels({ root, addMesh }, data, { frontZ, rearZ, part });
    authorMirrors({ root, addNode, addMesh }, data, exterior, roofY);
    return;
  }
  // The roof front stays on the front axle line (z = -1.0962 m, as approved for the exterior).
  authorCuvExterior({ addNode, addMesh }, data,
    { exterior, paint, part, frontZ, rearZ, half, belt, roofY, roofFront: frontZ });
  authorCabin({ root, addNode, addMesh }, data, { roofFront: frontZ, part }, cuvCabin(data, roofY));
  authorWheels({ root, addMesh }, data, { frontZ, rearZ, part });
  authorMirrors({ root, addNode, addMesh }, data, exterior, roofY);
}

// Cabin layouts. The sedan cabin (issue #12 sedan interior subtask) is authored in
// ground-relative coordinates around its driver eye. The CUV (issue #12 CUV interior
// subtask) reuses it with the Cockpit node shifted by the eye difference, because its
// windshield foot, header and wheel wells sit at nearly the same eye-relative places.
// Its own fields cover what differs: roof, wheel wells, cargo area and trims.
// Ground-relative driver eye (height, z) that the fixed dashboard, console and pedal
// coordinates were authored around: the sedan profile eye. Each layout's Cockpit offset
// is its own eye minus this one, so the cabin follows the eye if a profile changes.
const CABIN_DESIGN_EYE = [1.12, -0.665];

function cabinOffset(data) {
  const [, eyeY, eyeZ] = data.contract.driverEyeLocalM;
  // Rounded to the micrometre so float residue (about 1e-16 m) does not alter the geometry.
  const round = (v) => Math.round(v * 1e6) / 1e6 || 0;
  return [round(eyeY + data.comHeightM - CABIN_DESIGN_EYE[0]), round(eyeZ - CABIN_DESIGN_EYE[1])];
}

function sedanCabin(data) {
  return { variant: 'sedan', offset: cabinOffset(data), roofRear: sedanRoofRearZ,
    headliner: data.bodySizeM[1] - 0.055, frontArch: [-1.6, -0.83], rearArchStart: 1.1, rearEnd: 1.6,
    pillarTrims: [-0.83, 0.1, 0.95] };
}

function cuvCabin(data, roofY) {
  const offset = cabinOffset(data);
  const frontAxle = -(1 - data.frontWeightFraction) * data.wheelbaseM;
  const rearAxle = data.frontWeightFraction * data.wheelbaseM;
  const archRadius = data.tireRadiusM + 0.075;
  const local = (z) => z - offset[1];
  return { variant: 'cuv', offset, roofRear: local(cuvRoofRearZ), headliner: roofY - 0.055 - offset[0],
    frontArch: [frontAxle - archRadius, frontAxle + archRadius].map(local),
    rearArchStart: local(rearAxle - archRadius), rearEnd: local(data.bodySizeM[2] / 2 - 0.2),
    pillarTrims: [-0.66, 0.15, 1.08].map(local) };
}

// Box-built capitals for the gated shifter (issue #32): strokes [u0, v0, u1, v1] on a unit cell
// (u across, v up), one box per stroke. `plane` 'face' lies in XY facing +Z (cluster glyphs);
// 'top' lies in XZ facing +Y with v toward -Z, so it reads upright from the driver seat.
const GLYPH_STROKES = {
  P: [[0, 0, 0, 1], [0, 1, 1, 1], [1, 1, 1, 0.5], [1, 0.5, 0, 0.5]],
  R: [[0, 0, 0, 1], [0, 1, 1, 1], [1, 1, 1, 0.5], [1, 0.5, 0, 0.5], [0.35, 0.5, 1, 0]],
  N: [[0, 0, 0, 1], [1, 0, 1, 1], [0, 1, 1, 0]],
  D: [[0, 0, 0, 1], [0, 1, 0.6, 1], [0.6, 1, 1, 0.7], [1, 0.7, 1, 0.3], [1, 0.3, 0.6, 0], [0.6, 0, 0, 0]],
};

function glyphParts(part, letter, color, { center, width, height, stroke, depth, plane }) {
  return GLYPH_STROKES[letter].map(([u0, v0, u1, v1]) => {
    const du = (u1 - u0) * width, dv = (v1 - v0) * height;
    const length = Math.hypot(du, dv) + stroke, angle = Math.atan2(dv, du);
    const mu = ((u0 + u1) / 2 - 0.5) * width, mv = ((v0 + v1) / 2 - 0.5) * height;
    return plane === 'face'
      ? part([length, stroke, depth], [center[0] + mu, center[1] + mv, center[2]], color, [0, 0, angle])
      : part([length, depth, stroke], [center[0] + mu, center[1], center[2] - mv], color, [0, angle, 0]);
  });
}

// Seats and wheel follow the driver eye; the dashboard, console and pedal depths are fixed
// cabin coordinates (pedal X follows the eye). The windshield, wheel wells and roof come
// from the exterior. Named controls (SteeringWheelPivot,
// SpeedometerNeedle, *Lamp, *Pedal, ParkingBrakeLever, with data.shifter ShifterPivot and
// GearLampP/R/N/D, and with data.telltales HeadlightLamp and WiperLamp, with data.secondary SeatbeltLamp and HazardLamp) are driven by asset-scene.ts.
function authorCabin({ root, addNode, addMesh }, data, { roofFront: roofFrontZ, part }, layout) {
  const cuv = layout.variant === 'cuv';
  const [dy, dz] = layout.offset;
  const cockpit = addNode('Cockpit', root, { translation: [0, -data.comHeightM + dy, dz] });
  const [eyeX, , eyeWorldZ] = data.contract.driverEyeLocalM;
  const eyeZ = eyeWorldZ - dz, roofFront = roofFrontZ - dz;
  const dash = [0.34, 0.32, 0.37], dashDark = [0.2, 0.19, 0.22], panel = [0.42, 0.4, 0.45];
  const light = [0.68, 0.66, 0.7], seat = [0.45, 0.43, 0.48], seatDark = [0.33, 0.31, 0.35];
  const floorColor = [0.25, 0.24, 0.27], face = [0.06, 0.06, 0.07], mark = [0.9, 0.88, 0.84];
  const quat = (axis, angle) => axis.map((v) => v * Math.sin(angle / 2)).concat(Math.cos(angle / 2));
  const { roofRear, headliner, frontArch, rearArchStart, rearEnd } = layout;
  const trimX = 0.775, wellX = 0.5, floorY = 0.24;
  const doorTrim = cuv ? [0.62, 0.57, 0.5] : panel;

  // Dashboard: a prism under the windshield plus binnacle, vents, center stack, glovebox
  // and the static parts of the instrument cluster.
  const section = [[-1.4, 0.6], [-1.4, 0.93], [-1.58, 0.87], [-1.7, 0.8], [-1.7, 0.6]];
  const dashFaces = [-1, 1].map((s) => ({ color: dash,
    points: section.map(([z, y]) => [s * 0.78, y, z]) }));
  for (let i = 0; i < section.length; i++) {
    const [za, ya] = section[i], [zb, yb] = section[(i + 1) % section.length];
    dashFaces.push({ color: dash, points: [[-0.78, ya, za], [0.78, ya, za], [0.78, yb, zb], [-0.78, yb, zb]] });
  }
  // Sedan: one central speedometer. CUV: speedometer and a static gauge side by side with
  // the P lamp between them; the turn arrows sit outboard, below the binnacle hood.
  const cluster = [eyeX, 0.885, -1.395];
  const k = cuv ? 0.8 : 1, dialDx = cuv ? 0.07 : 0, dialDy = cuv ? -0.01 : 0;
  const dialFace = (center) => {
    const parts = [transformGeometry(torusGeometry(0.042 * k, 0.003, mark, 20, 4), center)];
    for (let i = 0; i <= 12; i++) {
      const angle = (120 - i * 20) * Math.PI / 180;
      const r = (i % 3 === 0 ? 0.034 : 0.037) * k;
      parts.push(part([0.004, i % 3 === 0 ? 0.012 : 0.007, 0.002],
        [center[0] - Math.sin(angle) * r, center[1] + Math.cos(angle) * r, center[2]], mark, [0, 0, angle]));
    }
    return parts;
  };
  const dial = [cluster[0] - dialDx, cluster[1] + dialDy, cluster[2] + 0.006];
  const arrow = (side, color, z) => {
    const x = cluster[0] + side * (cuv ? 0.125 : 0.115), y = cluster[1] + (cuv ? 0.012 : 0.025);
    return mergeGeometry([facesGeometry([{ color, points: [[x + side * 0.03, y, z],
      [x + side * 0.012, y - 0.016, z], [x + side * 0.012, y + 0.016, z]] }]),
    part([0.022, 0.012, 0.002], [x + side * 0.001, y, z], color)]);
  };
  // With data.shifter the parking-brake lamp is the ISO circled (P): a ring round a small P,
  // flanked by bracket arcs, at the same spot (about 4.4 x 3.5 cm; the sedan's 9 mm higher so the
  // wheel rim does not clip its lower edge from the neutral eye).
  const circledParkLamp = (color, z) => {
    const x = cluster[0] - (cuv ? 0 : 0.115), y = cluster[1] + (cuv ? 0.018 : -0.013);
    const bracketR = 0.0205, step = 50 / 1.5 * Math.PI / 180;
    const brackets = [-1, 1].flatMap((side) => [-1, 0, 1].map((i) => {
      const angle = i * step;
      return part([2 * bracketR * Math.sin(step / 2) + 0.001, 0.0025, 0.002],
        [x + side * bracketR * Math.cos(angle), y + bracketR * Math.sin(angle), z], color,
        [0, 0, side * angle + Math.PI / 2]);
    }));
    return mergeGeometry([transformGeometry(torusGeometry(0.0145, 0.0015, color, 24, 4), [x, y, z]),
      ...glyphParts(part, 'P', color, { center: [x + 0.0005, y, z], width: 0.0085, height: 0.0135,
        stroke: 0.0025, depth: 0.002, plane: 'face' }), ...brackets]);
  };
  const parkLamp = data.shifter ? circledParkLamp : (color, z) => {
    const x = cluster[0] - (cuv ? 0 : 0.115), y = cluster[1] + (cuv ? 0.018 : -0.022);
    return mergeGeometry([part([0.006, 0.026, 0.002], [x - 0.007, y, z], color),
      part([0.016, 0.006, 0.002], [x, y + 0.01, z], color), part([0.016, 0.006, 0.002], [x, y - 0.001, z], color),
      part([0.006, 0.016, 0.002], [x + 0.007, y + 0.0045, z], color)]);
  };
  const dimZ = cluster[2] + 0.006, litZ = cluster[2] + 0.008;
  // With data.shifter (issue #32, approved; SHIFTER_DEFAULT in tools/generate-assets.mjs): a
  // digital-style gear readout, one 16 x 24 mm letter at one place, right of the right arrow
  // (sedan) or below it (CUV), where the neutral eye sees it over the wheel rim. The four
  // `GearLamp*` glyphs share that place and nothing is drawn while unlit; asset-scene shows the
  // engaged gear's letter (the stick row's letter blinks in the channel).
  const gearAt = cuv ? [cluster[0] + 0.148, cluster[1] - 0.023] : [cluster[0] + 0.167, cluster[1]];
  const gearGlyph = (gear, color, z) => mergeGeometry(glyphParts(part, gear, color, {
    center: [gearAt[0], gearAt[1], z], width: 0.016, height: 0.024, stroke: 0.0035, depth: 0.002, plane: 'face' }));
  const gearLit = [1, 0.72, 0.22];
  // With data.telltales (issue #64, approved; TELLTALES_DEFAULT in tools/generate-assets.mjs): a
  // low-beam telltale (a "D" lamp, flat face left, with three horizontal rays) and a wiper
  // telltale (a windscreen arc on a base with a blade line from the base), each about 2 x 1.5 cm
  // with 2.5 mm strokes. Sedan: in the arrows' row, between each arrow and the dial (headlight
  // left, wiper right). CUV (second dial, arrows outboard, P lamp between the dials): side by side
  // below the left arrow, mirroring the gear readout's place. Both stay above the wheel rim from
  // the neutral eye.
  const telltaleAt = cuv
    ? { headlight: [cluster[0] - 0.166, cluster[1] - 0.022], wiper: [cluster[0] - 0.134, cluster[1] - 0.022] }
    : { headlight: [cluster[0] - 0.071, cluster[1] + 0.025], wiper: [cluster[0] + 0.071, cluster[1] + 0.025] };
  const stroke = 0.0025;
  // Box segments along an arc (centre, radius, angles in degrees, counter-clockwise from +X).
  const arcParts = ([cx, cy], radius, from, to, segments, color, z) => {
    const step = (to - from) / segments * Math.PI / 180;
    return Array.from({ length: segments }, (_, i) => {
      const angle = from * Math.PI / 180 + (i + 0.5) * step;
      return part([2 * radius * Math.sin(step / 2) + 0.0008, stroke, 0.002],
        [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle), z], color, [0, 0, angle + Math.PI / 2]);
    });
  };
  const headlightGlyph = (color, z) => {
    const [x, y] = telltaleAt.headlight, faceX = x + 0.0015, r = 0.0075;
    return mergeGeometry([part([stroke, 2 * r + stroke, 0.002], [faceX, y, z], color),
      ...arcParts([faceX, y], r, -90, 90, 5, color, z),
      ...[-0.0055, 0, 0.0055].map((rayY) => part([0.008, stroke * 0.8, 0.002], [faceX - 0.008, y + rayY, z], color))]);
  };
  const wiperGlyph = (color, z) => {
    const [x, y] = telltaleAt.wiper, base = y - 0.0065, r = 0.012, legTop = base + r * Math.sin(25 * Math.PI / 180);
    const legX = r * Math.cos(25 * Math.PI / 180), blade = 65 * Math.PI / 180, length = 0.0105;
    return mergeGeometry([...arcParts([x, base], r, 25, 155, 6, color, z),
      ...[-1, 1].map((side) => part([stroke, legTop - base + stroke / 2, 0.002],
        [x + side * legX, (base + legTop) / 2, z], color)),
      part([2 * legX + stroke, stroke, 0.002], [x, base, z], color),
      part([length, stroke * 0.8, 0.002], [x + Math.cos(blade) * length / 2, base + Math.sin(blade) * length / 2, z],
        color, [0, 0, blade])]);
  };
  const headlightLit = [0.3, 1, 0.42], wiperLit = [0.85, 0.9, 1];
  // With data.secondary (issue #96, candidate; SECONDARY_DEFAULT in tools/generate-assets.mjs): a
  // seatbelt telltale (a seated person with the belt across the chest) and a hazard telltale (a
  // triangle outline), both red, about 2 x 1.6 cm with 2.5 mm strokes. Sedan: left and right of the
  // dial, just below the headlight and wiper lamps. CUV: in the gear readout's row, right of the right
  // dial and outboard of the gear letter (below the P lamp they sit behind the wheel hub from the
  // neutral eye, and above the dials the binnacle hood clips them).
  const secondaryAt = cuv
    ? { seatbelt: [cluster[0] + 0.1215, cluster[1] - 0.022], hazard: [cluster[0] + 0.176, cluster[1] - 0.022] }
    : { seatbelt: [cluster[0] - 0.071, cluster[1] - 0.006], hazard: [cluster[0] + 0.071, cluster[1] - 0.006] };
  // A thin bar between two points on the cluster face.
  const bar = (from, to, color, z, width = stroke) => part(
    [Math.hypot(to[0] - from[0], to[1] - from[1]) + width, width, 0.002],
    [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, z], color,
    [0, 0, Math.atan2(to[1] - from[1], to[0] - from[0])]);
  const seatbeltGlyph = (color, z) => {
    const [x, y] = secondaryAt.seatbelt;
    // About 2.4 cm tall: a head block, a torso, the belt across the chest and a seat line.
    return mergeGeometry([
      part([0.0055, 0.0055, 0.002], [x - 0.004, y + 0.0105, z], color),
      bar([x - 0.004, y], [x - 0.004, y - 0.009], color, z, 0.0045),
      bar([x - 0.0105, y + 0.0045], [x + 0.0055, y - 0.0095], color, z, 0.0025),
      bar([x - 0.004, y - 0.0105], [x + 0.0105, y - 0.0105], color, z, 0.003)]);
  };
  const hazardGlyph = (color, z) => {
    const [x, y] = secondaryAt.hazard, halfW = 0.0095, halfH = 0.0078;
    const apex = [x, y + halfH], left = [x - halfW, y - halfH], right = [x + halfW, y - halfH];
    return mergeGeometry([bar(apex, left, color, z), bar(apex, right, color, z), bar(left, right, color, z)]);
  };
  const secondaryLit = [1, 0.2, 0.16];
  const dashParts = [facesGeometry(dashFaces),
    part([0.44, 0.05, 0.13], [eyeX, 0.955, -1.445], dashDark),
    part([0.38, 0.11, 0.01], cluster, face),
    ...dialFace(dial), arrow(-1, [0.1, 0.22, 0.12], dimZ), arrow(1, [0.1, 0.22, 0.12], dimZ),
    parkLamp([0.28, 0.08, 0.07], dimZ),
    ...(cuv ? [...dialFace([cluster[0] + dialDx, dial[1], dial[2]]),
      part([0.004, 0.026, 0.002], [cluster[0] + dialDx + 0.008, dial[1] + 0.008, dial[2] + 0.002],
        [0.95, 0.4, 0.18], [0, 0, -0.8]),
      part([0.01, 0.01, 0.003], [cluster[0] + dialDx, dial[1], dial[2] + 0.002], face)]
      : [part([0.03, 0.016, 0.002], [cluster[0] + 0.115, cluster[1] - 0.022, dimZ], [0.1, 0.16, 0.24])]),
    ...(data.telltales ? [headlightGlyph([0.1, 0.22, 0.12], dimZ), wiperGlyph([0.17, 0.18, 0.22], dimZ)] : []),
    ...(data.secondary ? [seatbeltGlyph([0.24, 0.09, 0.09], dimZ), hazardGlyph([0.24, 0.09, 0.09], dimZ)] : []),
    part([0.28, 0.32, 0.06], [0, 0.69, -1.385], dashDark),
    part([0.18, 0.05, 0.008], [0, 0.765, -1.352], light),
    ...[-0.05, 0, 0.05].map((x) => part([0.03, 0.018, 0.01], [x, 0.71, -1.352], panel)),
    ...[-0.07, 0.07].map((x) => transformGeometry(cylinderXGeometry(0.022, 0.02, panel, 10),
      [x, 0.63, -1.35], [0, Math.PI / 2, 0])),
    part([0.36, 0.13, 0.01], [0.42, 0.72, -1.397], panel),
    part([0.1, 0.018, 0.012], [0.42, 0.765, -1.392], light)];
  for (const x of [-0.68, -0.07, 0.07, 0.68]) {
    dashParts.push(part([x === -0.68 || x === 0.68 ? 0.12 : 0.11, 0.06, 0.01], [x, 0.865, -1.397], face));
    for (const dy of [-0.015, 0, 0.015]) {
      dashParts.push(part([x === -0.68 || x === 0.68 ? 0.11 : 0.1, 0.005, 0.012], [x, 0.865 + dy, -1.394], panel));
    }
  }
  addMesh('Dashboard', cockpit, mergeGeometry(dashParts), dash);
  addMesh('SpeedometerNeedle', cockpit, mergeGeometry([part([0.004, 0.036 * k, 0.002], [0, 0.016 * k, 0], [0.95, 0.4, 0.18]),
    part([0.012, 0.012, 0.003], [0, 0, 0.001], face)]), face, [dial[0], dial[1], dial[2] + 0.002]);
  addMesh('IndicatorLeftLamp', cockpit, arrow(-1, [0.3, 1, 0.42], litZ), [0.3, 1, 0.42]);
  addMesh('IndicatorRightLamp', cockpit, arrow(1, [0.3, 1, 0.42], litZ), [0.3, 1, 0.42]);
  addMesh('ParkingBrakeLamp', cockpit, parkLamp([1, 0.22, 0.16], litZ), [1, 0.22, 0.16]);
  if (data.telltales) {
    addMesh('HeadlightLamp', cockpit, headlightGlyph(headlightLit, litZ), headlightLit);
    addMesh('WiperLamp', cockpit, wiperGlyph(wiperLit, litZ), wiperLit);
  }
  if (data.secondary) {
    addMesh('SeatbeltLamp', cockpit, seatbeltGlyph(secondaryLit, litZ), secondaryLit);
    addMesh('HazardLamp', cockpit, hazardGlyph(secondaryLit, litZ), secondaryLit);
  }
  if (data.shifter) {
    for (const gear of GATE_GEARS) addMesh(`GearLamp${gear}`, cockpit, gearGlyph(gear, gearLit, litZ), gearLit);
  }

  // Steering: raked column; the pivot turns about the column axis.
  // Center height/distance keep the eye's 0.35-down sightline on the rim and the dial
  // visible above it.
  const rake = -0.44, wheelCenter = [eyeX, 0.76, eyeZ - 0.5];
  const column = addNode('SteeringColumn', cockpit, { translation: wheelCenter, rotation: quat([1, 0, 0], rake) });
  const pivot = addNode('SteeringWheelPivot', column);
  addMesh('SteeringWheel', pivot, mergeGeometry([torusGeometry(0.16, 0.026, dashDark, 20, 6),
    part([0.12, 0.09, 0.05], [0, -0.01, -0.01], dash), part([0.065, 0.045, 0.012], [0, 0, 0.02], light),
    ...[-1, 1].map((s) => part([0.1, 0.045, 0.025], [s * 0.09, -0.005, -0.005], dash)),
    ...[-1, 1].map((s) => part([0.035, 0.03, 0.01], [s * 0.09, -0.005, 0.01], light)),
    part([0.045, 0.1, 0.025], [0, -0.09, -0.005], dash)]), dashDark);

  // Pedals hang from hinges under the dash; positive X rotation pushes the pad forward.
  const ribs = (width, y, offsets) => cuv
    ? offsets.map((dy) => part([width, 0.008, 0.004], [0, y + dy, 0.025], dashDark)) : [];
  addMesh('BrakePedal', cockpit, mergeGeometry([part([0.025, 0.25, 0.025], [0, -0.125, 0], panel),
    part([0.1, 0.07, 0.022], [0, -0.26, 0.012], light), ...ribs(0.08, -0.26, [-0.02, 0, 0.02])]),
  panel, [eyeX - 0.04, 0.6, -1.6]);
  addMesh('AcceleratorPedal', cockpit, mergeGeometry([part([0.02, 0.22, 0.02], [0, -0.11, 0], panel),
    part([0.06, 0.13, 0.018], [0, -0.23, 0.01], light), ...ribs(0.045, -0.23, [-0.044, -0.022, 0, 0.022, 0.044])]),
  panel, [eyeX + 0.16, 0.6, -1.62]);
  // With data.shifter the sedan gets a shorter (0.17 m) lever on the console centre line between
  // the seats, hinged at z = -0.635 just ahead of the storage box (front z = -0.61): lowered or
  // raised, its grip ends behind the cup holders (rear edge z = -0.90). Base included. The CUV
  // lever (hinge z = -0.64) gets the same 0.17 m parts.
  const sedanLever = { x: 0, z: -0.635, length: 0.17 };
  if (cuv || data.shifter) {
    // Console hand lever hinged at its rear end; asset-scene raises it while the parking
    // brake is applied. Positive X rotation lifts the grip.
    // [rod length, rod centre z, grip length, grip centre z, button centre z]; the sedan's is shorter.
    // With data.shifter the CUV lever is shortened like the sedan's (hinge unchanged).
    const [rod, rodZ, grip, gripZ, buttonZ] = cuv && !data.shifter ? [0.22, -0.11, 0.08, -0.18, -0.225]
      : [sedanLever.length, -0.085, 0.07, -0.135, -0.175];
    addMesh('ParkingBrakeLever', cockpit, mergeGeometry([part([0.03, 0.025, rod], [0, 0.012, rodZ], dashDark),
      part([0.036, 0.036, grip], [0, 0.014, gripZ], panel), part([0.016, 0.012, 0.012], [0, 0.016, buttonZ], light)]),
    dashDark, cuv ? [0, 0.43, -0.64] : [sedanLever.x, 0.43, sedanLever.z]);
  }
  // Gated shifter (data.shifter): the stick leaves the static cabin for `ShifterPivot`, whose
  // origin is the P notch on the gate plate top; asset-scene offsets it by shifterOffset().
  const plateTopY = 0.428 + 0.0075, gateZ = -1.12, notchZ = (row) => gateZ + (row - 1.5) * GATE_ROW_PITCH_M;
  if (data.shifter) {
    addMesh('ShifterPivot', cockpit, mergeGeometry([part([0.02, 0.11, 0.02], [0, 0.055, 0], light),
      part([0.045, 0.055, 0.06], [0, 0.13, 0], dashDark)]), light, [GATE_NOTCH_X, plateTopY, notchZ(0)]);
  }
  const gateY = plateTopY + 0.00075, gateDepth = 0.0015;
  const gate = data.shifter ? [
    // Dark notch slots from each notch to the channel, the channel slot, and light P R N D glyphs.
    ...GATE_GEARS.map((_, row) => part([GATE_CHANNEL_X - GATE_NOTCH_X + 0.016, gateDepth, 0.014],
      [(GATE_NOTCH_X + GATE_CHANNEL_X) / 2, gateY, notchZ(row)], face)),
    part([0.016, gateDepth, 3 * GATE_ROW_PITCH_M + 0.014], [GATE_CHANNEL_X, gateY, gateZ], face),
    ...GATE_GEARS.flatMap((gear, row) => glyphParts(part, gear, mark, {
      center: [GATE_NOTCH_X - 0.03, gateY, notchZ(row)], width: 0.01, height: 0.014, stroke: 0.0022,
      depth: gateDepth, plane: 'top' })),
    // The sedan lever base (the CUV's is authored below with its cargo parts).
    ...(cuv ? [] : [part([0.07, 0.02, 0.07], [sedanLever.x, 0.43, sedanLever.z - 0.02], dashDark)]),
  ] : [];

  // Static cabin: floor, firewall, console/storage, seats, rear bench, door trims, headliner.
  const floorEnd = cuv ? rearEnd + 0.15 : 1.55;
  const cabin = [
    part([wellX * 2, 0.04, frontArch[1] + 1.72], [0, floorY - 0.02, (frontArch[1] - 1.72) / 2], floorColor),
    part([trimX * 2, 0.04, rearArchStart - frontArch[1]], [0, floorY - 0.02, (rearArchStart + frontArch[1]) / 2], floorColor),
    part([wellX * 2, 0.04, floorEnd - rearArchStart], [0, floorY - 0.02, (floorEnd + rearArchStart) / 2], floorColor),
    // Firewall and kick panels close the footwell ahead of the front wheel arches.
    part([trimX * 2, 0.38, 0.02], [0, 0.42, -1.71], floorColor),
    ...[-1, 1].map((s) => part([0.03, 0.46, frontArch[0] + 1.72], [s * trimX, 0.47, (frontArch[0] - 1.72) / 2], panel)),
    ...[-1, 1].map((s) => part([trimX - wellX, 0.04, frontArch[0] + 1.72],
      [s * (trimX + wellX) / 2, floorY - 0.02, (frontArch[0] - 1.72) / 2], floorColor)),
    // Footrest (dead pedal) against the firewall, ahead of the front wheel arch.
    part([0.1, 0.03, 0.1], [eyeX - 0.2, 0.3, -1.65], panel, [0.5, 0, 0]),
    transformGeometry(boxGeometry([0.08, 0.08, 0.24], dashDark), [eyeX, wheelCenter[1] - 0.14 * Math.sin(-rake),
      wheelCenter[2] - 0.14 * Math.cos(rake)], [rake, 0, 0]),
    part([0.24, 0.18, 0.77], [0, 0.33, -0.995], dashDark),
    part([0.14, 0.015, 0.18], [0, 0.428, gateZ], panel),
    ...(data.shifter ? gate : [part([0.02, 0.11, 0.02], [0, 0.49, -1.12], light),
      part([0.045, 0.055, 0.06], [0, 0.565, -1.12], dashDark)]),
    ...[-0.05, 0.05].map((x) => transformGeometry(cylinderXGeometry(0.03, 0.012, face, 10),
      [x, 0.43, -0.93], [0, 0, Math.PI / 2])),
    part([0.22, 0.16, 0.32], [0, 0.5, -0.45], dash),
    part([0.22, 0.025, 0.32], [0, 0.592, -0.45], panel),
    part([1.4, 0.04, roofRear - roofFront], [0, headliner + 0.02, (roofRear + roofFront) / 2], panel),
    ...[-1, 1].map((s) => part([0.34, 0.015, 0.15], [s * 0.38, headliner - 0.01, -1.12], panel)),
    // Sedan: parcel shelf and trunk bulkhead. CUV: open cargo bay under a cover just below
    // the belt that ends at the hatch-glass foot (clear of the exterior tailgate deck),
    // a boot around the shifter (left out with data.shifter, whose stick travels the open gate)
    // and a base for the parking-brake lever.
    ...(cuv ? [part([1.42, 0.02, rearEnd - 0.02 - 0.85], [0, 0.79, (rearEnd - 0.02 + 0.85) / 2], dashDark),
      ...(data.shifter ? [] : [part([0.09, 0.03, 0.09], [0, 0.445, -1.12], dashDark)]),
      part([0.07, 0.02, 0.09], [0, 0.43, -0.66], dashDark)]
      : [part([1.42, 0.03, 0.75], [0, 0.95, 1.125], dashDark),
        part([1.42, 0.71, 0.02], [0, floorY + 0.355, 0.76], floorColor)]),
  ];
  // Front seats: cushion under the hip just behind the eye, backrest reclined 15 degrees.
  // With data.driverSeat (issue #23, approved; DRIVER_SEAT_DEFAULT in tools/generate-assets.mjs)
  // the driver seat is its own mesh under `DriverSeat`, whose origin is the cushion-top centre,
  // so asset-scene.ts moves it by the seat offset; `{ driverSeat: false }` keeps it in SeatsAndInterior.
  const cushionZ = eyeZ + 0.045, backZ = cushionZ + 0.25, recline = 0.26;
  const along = (base, distance, angle) => [0.5 + distance * Math.cos(angle), base + distance * Math.sin(angle)];
  const driverX = -0.31, seatOrigin = [driverX, 0.5, cushionZ], driverSeat = [];
  for (const x of [driverX, 0.31]) {
    const movable = data.driverSeat && x === driverX;
    const parts = movable ? driverSeat : cabin;
    const [ox, oy, oz] = movable ? seatOrigin : [0, 0, 0];
    const seatPart = (size, [cx, cy, cz], color, rotation) =>
      parts.push(part(size, [cx - ox, cy - oy, cz - oz], color, rotation));
    seatPart([0.3, 0.16, 0.36], [x, 0.32, cushionZ], floorColor);
    seatPart([0.38, 0.1, 0.5], [x, 0.45, cushionZ], seat);
    for (const side of [-1, 1]) {
      seatPart([0.06, 0.06, 0.48], [x + side * 0.17, 0.52, cushionZ], seatDark);
      const [y, z] = along(backZ + 0.02, 0.27, recline);
      seatPart([0.06, 0.5, 0.12], [x + side * 0.17, y, z], seatDark, [recline, 0, 0]);
    }
    const [backY, backCenterZ] = along(backZ, 0.3, recline);
    seatPart([0.38, 0.6, 0.1], [x, backY, backCenterZ], seat, [recline, 0, 0]);
    const [topY, topZ] = along(backZ, 0.6, recline);
    seatPart([0.03, 0.08, 0.03], [x, topY - 0.02, topZ], panel);
    seatPart([0.24, 0.16, 0.09], [x, topY + 0.08, topZ + 0.03], seat, [recline, 0, 0]);
  }
  // Rear bench with two headrests; knee room behind the reclined front backrests.
  const benchZ = 0.28, benchBackZ = benchZ + 0.25, benchRecline = 0.3;
  cabin.push(part([1.2, 0.14, 0.46], [0, 0.31, benchZ], floorColor));
  cabin.push(part([1.3, 0.12, 0.5], [0, 0.44, benchZ], seat));
  const [benchY, benchCenterZ] = along(benchBackZ, 0.275, benchRecline);
  cabin.push(part([1.3, 0.55, 0.12], [0, benchY, benchCenterZ], seat, [benchRecline, 0, 0]));
  const [benchTopY, benchTopZ] = along(benchBackZ, 0.55, benchRecline);
  for (const x of [-0.42, 0.42]) {
    cabin.push(part([0.22, 0.12, 0.08], [x, benchTopY + 0.06, benchTopZ + 0.02], seat, [benchRecline, 0, 0]));
  }
  for (const s of [-1, 1]) {
    cabin.push(part([0.03, 0.59, rearArchStart - frontArch[1]], [s * trimX, 0.535, (rearArchStart + frontArch[1]) / 2], doorTrim));
    cabin.push(part([0.03, 0.13, frontArch[1] + 1.7], [s * trimX, 0.765, (frontArch[1] - 1.7) / 2], doorTrim));
    cabin.push(part([0.03, 0.13, rearEnd - rearArchStart], [s * trimX, 0.765, (rearEnd + rearArchStart) / 2], doorTrim));
    for (const [z, length] of [[-0.4, 0.36], [0.55, 0.3]]) {
      cabin.push(part([0.07, 0.05, length], [s * (trimX - 0.05), 0.62, z], dash));
      cabin.push(part([0.04, 0.08, length], [s * (trimX - 0.03), 0.36, z], dashDark));
      cabin.push(part([0.02, 0.03, 0.1], [s * (trimX - 0.02), 0.72, z - length / 2 - 0.08], light));
    }
    for (const z of layout.pillarTrims) cabin.push(part([0.035, 0.55, 0.012], [s * (trimX - 0.005), 0.55, z], dashDark));
  }
  addMesh('SeatsAndInterior', cockpit, mergeGeometry(cabin), seat);
  if (data.driverSeat) {
    const seatNode = addNode('DriverSeat', cockpit, { translation: seatOrigin });
    addMesh('DriverSeatParts', seatNode, mergeGeometry(driverSeat), seat);
  }
}

function authorWheels({ root, addMesh }, data, { frontZ, rearZ, part }) {
  const wheel = mergeGeometry([cylinderXGeometry(data.tireRadiusM, 0.19, palette.tire, 24),
    cylinderXGeometry(data.tireRadiusM * 0.86, 0.205, [0.105, 0.1, 0.11], 24),
    cylinderXGeometry(data.tireRadiusM * 0.64, 0.215, palette.metal, 16),
    cylinderXGeometry(data.tireRadiusM * 0.48, 0.22, palette.trim, 16),
    ...Array.from({ length: 5 }, (_, i) => part([0.225, 0.035, data.tireRadiusM * 1.1],
      [0, 0, 0], palette.metal, [i * Math.PI / 5, 0, 0])),
    cylinderXGeometry(0.055, 0.23, [0.68, 0.66, 0.69], 12)]);
  for (const [name, side, z] of [['WheelFL', -1, frontZ], ['WheelFR', 1, frontZ],
    ['WheelRL', -1, rearZ], ['WheelRR', 1, rearZ]]) {
    addMesh(name, root, wheel, palette.tire, [side * data.trackM / 2, data.tireRadiusM - data.comHeightM, z]);
  }
}

// Inferred: the sedan roof covers the rear bench; exterior and cabin headliner share it.
const sedanRoofRearZ = 0.85;
// The CUV roof and headliner end above the cargo area, ahead of the raked hatch.
const cuvRoofRearZ = 1.15;
const shellWell = [0.09, 0.09, 0.1], shellSeam = [0.12, 0.11, 0.13];

// Closed exterior shell shared by both vehicles: one lofted lower body (hood, belt ledges,
// rear deck, fascias, floor and lined wheel wells) plus a greenhouse whose glass and pillar
// panels share edges, so no interior cavity shows from outside. `shape` carries the
// vehicle-specific outline; bolt-on details are authored by the caller on the returned Body.
function authorClosedShell({ addNode, addMesh }, data, s, shape) {
  const { exterior, paint, frontZ, rearZ, half, belt, roofY, roofFront } = s;
  const { roofRear, wsFoot, rearFoot, glassBase, glassTop, hoodNose, crown, wellInner, railH,
    quarterZ, pillarB, widthAt, sections: outline, cLine: cLineAt } = shape;
  const sill = data.clearanceM, tire = data.tireRadiusM;
  const archRadius = tire + 0.075;
  const well = shellWell;
  const hoodT = (z) => Math.min(1, Math.max(0, (z + half) / (wsFoot + half)));
  const topAt = (z) => z < wsFoot ? hoodNose + (belt - hoodNose) * (1 - (1 - hoodT(z)) ** 2) : belt;
  const crownAt = (z) => z < wsFoot ? crown * (1 - hoodT(z)) : 0;
  const axles = [frontZ, rearZ];
  const archAxle = (z) => axles.find((axle) => Math.abs(z - axle) < archRadius);
  const archY = (z, axle) => tire + Math.sqrt(Math.max(0, archRadius ** 2 - (z - axle) ** 2));
  const archPoints = (axle) => Array.from({ length: 13 }, (_, i) =>
    [axle + archRadius * Math.cos(i * Math.PI / 12), tire + archRadius * Math.sin(i * Math.PI / 12)]);

  const sections = new Set(outline);
  for (const axle of axles) for (const [z] of archPoints(axle)) sections.add(z);
  const zs = [...sections].sort((a, b) => a - b);
  const faces = [], hoodFaces = [];
  const hoodColumns = [-1, -0.4, 0.4, 1];
  const hoodPoint = (z, f) => [f * widthAt(z), topAt(z) + (Math.abs(f) < 1 ? crownAt(z) : 0), z];
  for (let i = 0; i < zs.length - 1; i++) {
    const a = zs[i], b = zs[i + 1];
    const axle = archAxle((a + b) / 2);
    const bottom = (z) => axle === undefined ? sill : archY(z, axle);
    for (const side of [-1, 1]) {
      faces.push({ color: paint, points: [[side * widthAt(a), bottom(a), a],
        [side * widthAt(b), bottom(b), b], [side * widthAt(b), topAt(b), b], [side * widthAt(a), topAt(a), a]] });
      if (a >= wsFoot && b <= rearFoot) {
        faces.push({ color: paint, points: [[side * glassBase, belt, a], [side * widthAt(a), belt, a],
          [side * widthAt(b), belt, b], [side * glassBase, belt, b]] });
      }
    }
    if (b <= wsFoot) {
      for (let c = 0; c < hoodColumns.length - 1; c++) {
        hoodFaces.push({ color: paint, points: [hoodPoint(a, hoodColumns[c]), hoodPoint(a, hoodColumns[c + 1]),
          hoodPoint(b, hoodColumns[c + 1]), hoodPoint(b, hoodColumns[c])] });
      }
    } else if (a >= rearFoot) {
      faces.push({ color: paint, points: [[-widthAt(a), belt, a], [widthAt(a), belt, a],
        [widthAt(b), belt, b], [-widthAt(b), belt, b]] });
    }
    const floor = axle === undefined ? widthAt : () => wellInner;
    faces.push({ color: palette.trim, points: [[-floor(a), sill, a], [floor(a), sill, a],
      [floor(b), sill, b], [-floor(b), sill, b]] });
  }
  const nose = -half, noseW = widthAt(nose);
  faces.push({ color: paint, points: [[-noseW, sill, nose], [noseW, sill, nose],
    [noseW, topAt(nose), nose], [0.4 * noseW, topAt(nose) + crownAt(nose), nose],
    [-0.4 * noseW, topAt(nose) + crownAt(nose), nose], [-noseW, topAt(nose), nose]] });
  const tailW = widthAt(half);
  faces.push({ color: paint, points: [[-tailW, sill, half], [tailW, sill, half],
    [tailW, belt, half], [-tailW, belt, half]] });
  for (const axle of axles) {
    const arch = archPoints(axle);
    for (const side of [-1, 1]) {
      for (let i = 0; i < arch.length - 1; i++) {
        const [za, ya] = arch[i], [zb, yb] = arch[i + 1];
        faces.push({ color: well, points: [[side * widthAt(za), ya, za], [side * widthAt(zb), yb, zb],
          [side * wellInner, yb, zb], [side * wellInner, ya, za]] });
      }
      for (const z of [axle - archRadius, axle + archRadius]) {
        faces.push({ color: well, points: [[side * wellInner, sill, z], [side * widthAt(z), sill, z],
          [side * widthAt(z), tire, z], [side * wellInner, tire, z]] });
      }
      faces.push({ color: well, points: [...arch.map(([z, y]) => [side * wellInner, y, z]),
        [side * wellInner, sill, axle - archRadius], [side * wellInner, sill, axle + archRadius]] });
    }
  }
  faces.push({ color: paint, points: [[-glassTop, roofY, roofFront], [glassTop, roofY, roofFront],
    [glassTop, roofY, roofRear], [-glassTop, roofY, roofRear]] });
  const shell = shape.bodyParts ? mergeGeometry([facesGeometry(faces), ...shape.bodyParts]) : facesGeometry(faces);
  const body = addMesh('Body', exterior, shell, paint, [0, -data.comHeightM, 0]);
  addMesh('Hood', body, facesGeometry(hoodFaces), paint);

  // Greenhouse planes. Side glass leans in from glassBase to glassTop.
  const rise = roofY - belt, railY = roofY - railH;
  const tY = (y) => (y - belt) / rise;
  const sidePoint = (side, z, y) => [side * (glassBase - (glassBase - glassTop) * tY(y)), y, z];
  const frontEdge = (y) => wsFoot + (roofFront - wsFoot) * tY(y);
  const rearEdge = (y) => rearFoot + (roofRear - rearFoot) * tY(y);
  const sideQuad = (side, color, [z0, z1], [z2, z3]) => ({ color, points: [sidePoint(side, z0, belt),
    sidePoint(side, z1, belt), sidePoint(side, z2, railY), sidePoint(side, z3, railY)] });
  const endPoint = (footZ, topZ, x, v) => [x, belt + rise * v, footZ + (topZ - footZ) * v];
  const halfAt = (v) => glassBase - (glassBase - glassTop) * v;
  const glassV = 1 - 0.05 / rise, strip = 0.07;
  const endPanels = (footZ, topZ) => {
    const p = (x, v) => endPoint(footZ, topZ, x, v);
    const glass = { color: palette.glass, points: [p(-halfAt(0) + strip, 0), p(halfAt(0) - strip, 0),
      p(halfAt(glassV) - strip, glassV), p(-halfAt(glassV) + strip, glassV)] };
    const frame = [{ color: paint, points: [p(-halfAt(glassV), glassV), p(halfAt(glassV), glassV),
      p(halfAt(1), 1), p(-halfAt(1), 1)] }];
    for (const side of [-1, 1]) {
      frame.push({ color: paint, points: [p(side * halfAt(0), 0), p(side * (halfAt(0) - strip), 0),
        p(side * (halfAt(glassV) - strip), glassV), p(side * halfAt(glassV), glassV)] });
    }
    return { glass, frame };
  };
  const front = endPanels(wsFoot, roofFront), rear = endPanels(rearFoot, roofRear);
  const aWidth = 0.09;
  const cLine = (y) => cLineAt(y, { tY, railY, rearEdge });
  const glassFaces = [front.glass, rear.glass];
  const aPillars = [...front.frame], bPillars = [], cPillars = [...rear.frame];
  for (const side of [-1, 1]) {
    aPillars.push(sideQuad(side, paint, [frontEdge(belt), frontEdge(belt) + aWidth],
      [frontEdge(railY) + aWidth, frontEdge(railY)]));
    if (quarterZ === undefined) {
      glassFaces.push(sideQuad(side, palette.glass, [frontEdge(belt) + aWidth, pillarB - 0.04],
        [pillarB - 0.04, frontEdge(railY) + aWidth]));
    } else {
      glassFaces.push(sideQuad(side, palette.glass, [frontEdge(belt) + aWidth, quarterZ - 0.02],
        [quarterZ - 0.02, frontEdge(railY) + aWidth]));
      bPillars.push(sideQuad(side, paint, [quarterZ - 0.02, quarterZ + 0.02], [quarterZ + 0.02, quarterZ - 0.02]));
      glassFaces.push(sideQuad(side, palette.glass, [quarterZ + 0.02, pillarB - 0.04], [pillarB - 0.04, quarterZ + 0.02]));
    }
    bPillars.push(sideQuad(side, paint, [pillarB - 0.04, pillarB + 0.04], [pillarB + 0.04, pillarB - 0.04]));
    glassFaces.push(sideQuad(side, palette.glass, [pillarB + 0.04, cLine(belt)], [cLine(railY), pillarB + 0.04]));
    cPillars.push(sideQuad(side, paint, [cLine(belt), rearEdge(belt)], [rearEdge(railY), cLine(railY)]));
    bPillars.push({ color: paint, points: [sidePoint(side, frontEdge(railY), railY),
      sidePoint(side, rearEdge(railY), railY), sidePoint(side, roofRear, roofY), sidePoint(side, roofFront, roofY)] });
  }
  addMesh('Cabin', body, facesGeometry(bPillars), paint);
  addMesh('Windshield', body, facesGeometry(aPillars), paint);
  addMesh('RearWindow', body, facesGeometry(cPillars), paint);
  const glazing = addNode('ParkedGlazing', body);
  addMesh('StaticWindowFaces', glazing, facesGeometry(glassFaces), palette.glass);
  const cabinCenter = [0, (belt + roofY) / 2, (wsFoot + rearFoot) / 2];
  const outerGlass = facesGeometry(glassFaces.map((face) => {
    const [p0, p1, p2] = face.points;
    const u = p1.map((v, i) => v - p0[i]), w = p2.map((v, i) => v - p0[i]);
    const normal = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const centroid = [0, 1, 2].map((i) => face.points.reduce((sum, p) => sum + p[i], 0) / face.points.length);
    const outward = normal.reduce((sum, v, i) => sum + v * (centroid[i] - cabinCenter[i]), 0) > 0;
    return outward ? face : { ...face, points: [...face.points].reverse() };
  }));
  outerGlass.singleSided = true;
  addMesh('ExteriorWindowFaces', addNode('ExteriorGlazing', body), outerGlass, palette.glass);
  if (data.wiperArms) authorWiperArms({ addMesh }, body, windshields[data.id]);
  return { body, sill, archRadius, aPillarBaseZ: frontEdge(belt) + aWidth };
}

// Wiper arms (issue #118; WIPER_ARMS_DEFAULT in tools/generate-assets.mjs). Each node's
// origin is its pivot from the shared windshield contract. Its +X runs along the resting blade, +Y a
// quarter turn up the glass and +Z into the car, so a positive Z rotation sweeps the blade up from
// the car's right. The blade spans to the contract length: what it covers is what the rain
// simulation clears.
const wiperBlack = [0.06, 0.06, 0.07], wiperMetal = [0.13, 0.13, 0.14];
function authorWiperArms({ addMesh }, body, spec) {
  const part = (size, center, color) => transformGeometry(boxGeometry(size, color), center);
  const s = Math.sin(spec.slopeRad), c = Math.cos(spec.slopeRad);
  const tilt = Math.PI / 2 - spec.slopeRad, halfTilt = tilt / 2, halfRest = spec.restRad / 2;
  // [right, up, inward] = [x, [0, s, c], [0, -c, s]] is a turn of `tilt` about X.
  const [a, w] = [Math.sin(halfTilt), Math.cos(halfTilt)], [z, k] = [Math.sin(halfRest), Math.cos(halfRest)];
  const rotation = [a * k, -a * z, w * z, w * k];
  spec.blades.forEach(({ pivotXM, lengthM }, index) => {
    const armLength = lengthM * 0.6, bladeFrom = 0.05;
    addMesh(index === 0 ? 'WiperArmLeft' : 'WiperArmRight', body, mergeGeometry([
      part([0.034, 0.034, 0.03], [0, 0, -0.02], wiperBlack),
      part([armLength, 0.014, 0.008], [armLength / 2, 0, -0.03], wiperMetal),
      part([lengthM * 0.35, 0.012, 0.01], [armLength, 0, -0.021], wiperBlack),
      part([lengthM - bladeFrom, 0.008, 0.013], [(lengthM + bladeFrom) / 2, 0, -0.0095], wiperBlack),
    ]), wiperBlack, [spec.footM[0] + pivotXM, spec.footM[1] + spec.pivotYM * s, spec.footM[2] + spec.pivotYM * c], rotation);
  });
}

// Telemetry-driven exterior lamps (issue #11). Each node is one batched mesh of thin bright
// panels sitting 4 mm outboard of the static lamp details; asset-scene.ts shows them from
// telemetry and parked clones hide them. They parent to Body (details share its frame), so
// they stay under Exterior. All panels are original geometry, no extra lights.
// Authored by default (data.lamps, EXTERIOR_LAMPS_DEFAULT in tools/generate-assets.mjs) since the
// developer approved them; `{ lamps: false }` leaves them out.
// Unlit lenses of the rear light candidates: darker than the lit rear light, as on a real car.
const lampOff = [0.3, 0.02, 0.035], bezel = [0.03, 0.03, 0.035], clearLens = [0.68, 0.68, 0.72], cuvAmber = [0.6, 0.26, 0.05];
const litBrake = [1, 0.1, 0.1], litReverse = [1, 1, 0.96], litAmber = [1, 0.62, 0.04];
function authorLitLamps({ addMesh }, body, part, panels) {
  const build = (list) => mergeGeometry(list.map(([size, center, color]) => part(size, center, color)));
  if (panels.brake) addMesh('BrakeLampsLit', body, build(panels.brake), litBrake);
  if (panels.reverse) addMesh('ReverseLampsLit', body, build(panels.reverse), litReverse);
  addMesh('TurnSignalLeftLit', body, build(panels.turn.filter((panel) => panel[1][0] < 0)), litAmber);
  addMesh('TurnSignalRightLit', body, build(panels.turn.filter((panel) => panel[1][0] > 0)), litAmber);
}
// Rear light candidates (issue #199), all with the white reversing light right above the red lamp:
// `block` lights the whole red lamp, `frame` a line round its edge, `bar` a line across the tail too.
const dimRed = [0.42, 0.012, 0.012], dimRedCore = [0.6, 0.03, 0.025];
const brakeEdge = [1, 0.02, 0.015], brakeCore = [1, 0.36, 0.24], glowRed = [1, 0.03, 0.02];
const reverseEdge = [0.9, 0.93, 1], reverseCore = [1, 1, 1];
export const REAR_LIGHT_DESIGNS = ['block', 'frame', 'bar'];

/** A flat face looking back, `[x0, x1, y0, y1]`, that turns from `edge` to `core` colour over `insetM`. */
function lampFace([x0, x1, y0, y1], z, edge, core, insetM) {
  const ring = (d) => [[x0 + d, y0 + d], [x1 - d, y0 + d], [x1 - d, y1 - d], [x0 + d, y1 - d]];
  const points = [...ring(0), ...ring(insetM)];
  const indices = [4, 5, 6, 4, 6, 7];
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4;
    indices.push(i, next, next + 4, i, next + 4, i + 4);
  }
  return flatRear(points, z, points.map((_, i) => [...(i < 4 ? edge : core), 1]), indices);
}

/** The soft light round a lamp: rings that fade out over `reachM`. */
function lampGlow([x0, x1, y0, y1], z, color, alpha, reachM) {
  const corners = [[x1, y1, 0], [x0, y1, 1], [x0, y0, 2], [x1, y0, 3]];
  const steps = 4, rings = [0, 0.25, 0.55, 1];
  const points = [], colors = [], indices = [];
  for (const t of rings) {
    for (const [x, y, quarter] of corners) {
      for (let i = 0; i <= steps; i++) {
        const angle = (quarter + i / steps) * Math.PI / 2;
        points.push([x + reachM * t * Math.cos(angle), y + reachM * t * Math.sin(angle)]);
        colors.push([...color, alpha * (1 - t) ** 2]);
      }
    }
  }
  const count = 4 * (steps + 1);
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let i = 0; i < count; i++) {
      const a = ring * count + i, b = ring * count + (i + 1) % count;
      indices.push(a, a + count, b + count, a, b + count, b);
    }
  }
  return flatRear(points, z, colors, indices);
}

function flatRear(points, z, colors, indices) {
  return { positions: points.flatMap(([x, y]) => [x, y, z]), normals: points.flatMap(() => [0, 0, 1]),
    colors: colors.flat(), indices };
}

/** A closed line of `widthM` along the inside of a face's edge. */
function lampFrame([x0, x1, y0, y1], z, color, widthM) {
  const outer = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const inner = [[x0 + widthM, y0 + widthM], [x1 - widthM, y0 + widthM], [x1 - widthM, y1 - widthM], [x0 + widthM, y1 - widthM]];
  const indices = [];
  for (let i = 0; i < 4; i++) {
    const next = (i + 1) % 4;
    indices.push(i, next, next + 4, i, next + 4, i + 4);
  }
  return flatRear([...outer, ...inner], z, Array(8).fill([...color, 1]), indices);
}

/**
 * The rear lamps of a candidate: `red` and `white` are the faces of the right side, mirrored to the left.
 * `bar` is the line across the tail, `third` the brake light in the middle.
 */
function authorRearLights({ addMesh }, body, design, { red, white, z, bar, third }) {
  const both = (face) => [face, [-face[1], -face[0], face[2], face[3]]];
  const lit = (geometry) => ({ ...geometry, rgba: true, singleSided: true });
  const inset = Math.min(red[1] - red[0], red[3] - red[2]) * 0.42;
  const tail = both(red).map((face) => design === 'frame' ? lampFrame(face, z, dimRedCore, 0.024)
    : lampFace(face, z, dimRed, dimRedCore, inset));
  if (design === 'bar') tail.push(lampFace(bar, z, dimRed, dimRedCore, 0.01));
  addMesh('RearLampsLit', body, lit(mergeGeometry(tail)), dimRedCore);
  const [thirdFace, thirdZ] = third;
  addMesh('BrakeLampsLit', body, lit(mergeGeometry([
    ...both(red).map((face) => lampGlow(face, z, glowRed, 0.62, 0.17)), lampGlow(thirdFace, thirdZ, glowRed, 0.5, 0.06),
    ...both(red).map((face) => lampFace(face, z + 0.002, brakeEdge, brakeCore, inset)),
    lampFace(thirdFace, thirdZ + 0.002, brakeEdge, brakeCore, (thirdFace[3] - thirdFace[2]) * 0.3),
  ])), litBrake);
  addMesh('ReverseLampsLit', body, lit(mergeGeometry([
    ...both(white).map((face) => lampGlow(face, z, reverseEdge, 0.5, 0.09)),
    ...both(white).map((face) => lampFace(face, z + 0.002, reverseEdge, reverseCore, 0.012)),
  ])), litReverse);
}
const LIT_GAP = 0.004, LIT_DEPTH = 0.006;
// Centre of a panel whose back sits LIT_GAP beyond a surface at z, facing forward (-1) or rearward (+1).
const litZ = (surfaceZ, facing) => surfaceZ + facing * (LIT_GAP + LIT_DEPTH / 2);

// Sedan exterior (issue #12 sedan exterior subtask) on the shared closed shell.
// Inferred from a two-view reference: windshield foot is limited by the dashboard, so the
// hood/trunk ratio is approximate. The exterior subtask kept the physical profile, eye and
// mirror anchors; the later sedan interior subtask moved the eye and side mirrors.
function authorSedanExterior({ addNode, addMesh }, data, s) {
  const { paint, part, frontZ, half, belt } = s;
  const wsFoot = -1.68, rearFoot = 1.75;
  const quarterZ = -1.0, pillarB = 0.1, doorRearZ = 0.95, cPillarTopZ = 0.72;
  const seam = shellSeam;
  const amber = [0.86, 0.46, 0.06], lampRed = [0.65, 0.06, 0.09];
  const widthAt = (z) => data.bodySizeM[0] / 2 - Math.max(0, -z - (half - 0.3)) * 0.2 -
    Math.max(0, z - (half - 0.2)) * 0.2;
  const { body, sill, archRadius } = authorClosedShell({ addNode, addMesh }, data, s, {
    roofRear: sedanRoofRearZ, wsFoot, rearFoot, glassBase: 0.81, glassTop: 0.72,
    hoodNose: 0.74, crown: 0.03, wellInner: 0.5, railH: 0.045, quarterZ, pillarB, widthAt,
    sections: [-half, -half + 0.1, -half + 0.3, -half + 0.5, -1.95, wsFoot, rearFoot, half - 0.2, half],
    cLine: (y, { tY, railY }) => doorRearZ + (cPillarTopZ - doorRearZ) * tY(y) / tY(railY),
  });

  // Bolt-on details: bumpers wrap the tapered corners, lamps, grille, seams.
  const detail = [];
  const taper = Math.atan(0.2);
  const seamBar = (side, z1, y1, z2, y2) => part([0.01, Math.hypot(y2 - y1, z2 - z1), 0.012],
    [side * (widthAt((z1 + z2) / 2) + 0.004), (y1 + y2) / 2, (z1 + z2) / 2], seam,
    [Math.atan2(z2 - z1, y2 - y1), 0, 0]);
  for (const [z, wrapZ, wrapLength, sign] of [[-half, -half + 0.15, 0.32, 1], [half, half - 0.1, 0.22, -1]]) {
    detail.push(part([1.74, 0.15, 0.1], [0, 0.37, z], palette.trim));
    for (const side of [-1, 1]) {
      detail.push(part([0.07, 0.15, wrapLength], [side * widthAt(wrapZ), 0.37, wrapZ], palette.trim,
        [0, side * sign * taper, 0]));
    }
  }
  detail.push(part([0.66, 0.13, 0.03], [0, 0.62, -half - 0.005], [0.2, 0.19, 0.22]));
  detail.push(part([0.66, 0.012, 0.035], [0, 0.62, -half - 0.006], [0.3, 0.29, 0.32]));
  detail.push(part([0.34, 0.11, 0.015], [0, 0.55, half + 0.008], [0.84, 0.8, 0.71]));
  detail.push(transformGeometry(cylinderXGeometry(0.035, 0.16, palette.metal, 10),
    [-0.5, 0.25, half + 0.03], [0, Math.PI / 2, 0]));
  detail.push(part([1.56, 0.006, 0.012], [0, belt + 0.003, rearFoot + 0.05], seam));
  if (data.rearLights === 'bar') detail.push(part([0.74, 0.035, 0.03], [0, 0.68, half + 0.005], lampOff));
  for (const side of [-1, 1]) {
    detail.push(part([0.34, 0.12, 0.04], [side * 0.56, 0.62, -half - 0.005], [0.98, 0.89, 0.69]));
    if (data.rearLights) {
      detail.push(part([0.5, 0.225, 0.036], [side * 0.605, 0.6875, half + 0.005], bezel));
      detail.push(part([0.26, 0.125, 0.04], [side * 0.5, 0.6525, half + 0.005], lampOff));
      detail.push(part([0.26, 0.06, 0.04], [side * 0.5, 0.755, half + 0.005], clearLens));
      detail.push(part([0.2, 0.195, 0.04], [side * 0.74, 0.6875, half + 0.005], amber));
    } else {
      detail.push(part([0.26, 0.13, 0.04], [side * 0.5, 0.7, half + 0.005], lampRed));
      detail.push(part([0.2, 0.13, 0.04], [side * 0.74, 0.7, half + 0.005], amber));
    }
    detail.push(part([0.02, 0.06, 0.12], [side * 0.905, 0.7, half - 0.32], amber));
    detail.push(part([0.012, 0.006, half - rearFoot - 0.07], [side * 0.78, belt + 0.003,
      (half + rearFoot + 0.05) / 2], seam));
    for (const z of [pillarB - 0.2, doorRearZ - 0.12]) {
      detail.push(part([0.02, 0.03, 0.13], [side * 0.91, 0.74, z], palette.metal));
    }
    const frontArchEnd = frontZ + archRadius + 0.03;
    detail.push(seamBar(side, frontArchEnd, sill + 0.04, frontArchEnd, 0.66));
    detail.push(seamBar(side, frontArchEnd, 0.66, quarterZ, belt - 0.005));
    detail.push(seamBar(side, pillarB, sill + 0.04, pillarB, belt - 0.005));
    detail.push(seamBar(side, doorRearZ, sill + 0.04, doorRearZ, belt - 0.005));
  }
  addMesh('ExteriorDetails', body, mergeGeometry(detail), paint);
  if (!data.lamps) return;
  const tailZ = litZ(half + 0.025, 1), noseZ = litZ(-half - 0.025, -1), bumperZ = litZ(half + 0.05, 1);
  const panels = { brake: [[[0.5, 0.025, 0.02], [0, belt + 0.02, rearFoot + 0.04], litBrake]],
    reverse: [], turn: [] };
  for (const side of [-1, 1]) {
    panels.brake.push([[0.26, 0.13, LIT_DEPTH], [side * 0.5, 0.7, tailZ], litBrake]);
    panels.reverse.push([[0.12, 0.05, LIT_DEPTH], [side * 0.62, 0.4, bumperZ], litReverse]);
    panels.turn.push([[0.2, 0.13, LIT_DEPTH], [side * 0.74, 0.7, tailZ], litAmber],
      [[0.1, 0.06, LIT_DEPTH], [side * 0.68, 0.62, noseZ], litAmber],
      [[LIT_DEPTH, 0.06, 0.12], [side * (0.915 + LIT_GAP + LIT_DEPTH / 2), 0.7, half - 0.32], litAmber]);
  }
  if (data.rearLights) {
    authorRearLights({ addMesh }, body, data.rearLights, { red: [0.37, 0.63, 0.59, 0.715],
      white: [0.37, 0.63, 0.725, 0.785], z: half + 0.025 + LIT_GAP, bar: [-0.37, 0.37, 0.6625, 0.6975],
      third: [[-0.25, 0.25, belt + 0.0075, belt + 0.0325], rearFoot + 0.05] });
    authorLitLamps({ addMesh }, body, part, { turn: panels.turn.map(([size, center, color]) =>
      center[2] === tailZ ? [[0.2, 0.195, LIT_DEPTH], [center[0], 0.6875, tailZ], color] : [size, center, color]) });
    return;
  }
  authorLitLamps({ addMesh }, body, part, panels);
}

// CUV exterior (issue #12 CUV exterior subtask) on the shared closed shell: a two-box
// wagon with chamfered nose, long raked hatch glass over a short tailgate ledge, thick
// D-pillars, flared arches and roof rails on feet.
// Inferred from two three-quarter views: the reference windshield foot sits further back,
// but the dashboard/headliner limit it, so the hood is shorter than pictured.
// The CUV interior subtask moved the side mirrors to the A-pillar base, so the front door
// glass runs from the A-pillar to the B-pillar (no quarter pane). Physical profile unchanged.
function authorCuvExterior({ addNode, addMesh }, data, s) {
  const { paint, part, frontZ, rearZ, half, belt, roofY } = s;
  const wsFoot = -1.62, rearFoot = half - 0.2;
  const pillarB = 0.15, dPillar = 0.17;
  const seam = shellSeam, flare = [0.2, 0.19, 0.21], lamp = [0.98, 0.89, 0.69];
  const lampRed = [0.72, 0.07, 0.11], marker = [0.36, 0.35, 0.4];
  const frontTaper = 0.38, rearTaper = 0.22;
  const widthAt = (z) => data.bodySizeM[0] / 2 - Math.max(0, -z - (half - 0.45)) * frontTaper -
    Math.max(0, z - (half - 0.2)) * rearTaper;
  // Roof rails on front and rear feet; they are part of Body, whose bounds reach full height.
  const rails = [];
  for (const side of [-1, 1]) {
    rails.push(part([0.05, 0.04, 1.6], [side * 0.6, data.bodySizeM[1] - 0.02, 0.3], palette.trim));
    for (const z of [-0.45, 1.05]) rails.push(part([0.06, 0.05, 0.1], [side * 0.6, roofY + 0.025, z], palette.trim));
  }
  const { body, sill, archRadius, aPillarBaseZ } = authorClosedShell({ addNode, addMesh }, data, s, {
    bodyParts: rails, roofRear: cuvRoofRearZ, wsFoot, rearFoot, glassBase: 0.82, glassTop: 0.74,
    hoodNose: 0.86, crown: 0.03, wellInner: 0.5, railH: 0.045, pillarB, widthAt,
    sections: [-half, -half + 0.12, -half + 0.3, -half + 0.45, -half + 0.6, wsFoot, rearFoot, half],
    cLine: (y, { rearEdge }) => rearEdge(y) - dPillar,
  });

  const detail = [];
  const sideOf = (z) => widthAt(z) + 0.004;
  const seamBar = (side, z1, y1, z2, y2) => part([0.01, Math.hypot(y2 - y1, z2 - z1), 0.012],
    [side * sideOf((z1 + z2) / 2), (y1 + y2) / 2, (z1 + z2) / 2], seam,
    [Math.atan2(z2 - z1, y2 - y1), 0, 0]);
  // Chunky bumpers wrap the chamfered corners; the tapered faces carry lamp wraps.
  const bumperY = 0.36, bumperH = 0.17;
  for (const [z, wrapZ, wrapLength, taper, sign] of [[-half, -half + 0.2, 0.42, frontTaper, 1],
    [half, half - 0.1, 0.22, rearTaper, -1]]) {
    detail.push(part([2 * widthAt(z) + 0.04, bumperH, 0.1], [0, bumperY, z], palette.trim));
    for (const side of [-1, 1]) {
      detail.push(part([0.07, bumperH, wrapLength], [side * widthAt(wrapZ), bumperY, wrapZ], palette.trim,
        [0, side * sign * Math.atan(taper), 0]));
    }
  }
  // Front: headlamps across the upper corners and wrapping the chamfer; dark grille between.
  const noseTop = 0.86;
  detail.push(part([0.78, 0.17, 0.03], [0, 0.66, -half - 0.005], [0.2, 0.19, 0.22]));
  detail.push(part([0.78, 0.014, 0.035], [0, 0.73, -half - 0.006], [0.62, 0.6, 0.6]));
  detail.push(part([0.5, 0.04, 0.03], [0, 0.48, -half - 0.03], [0.2, 0.19, 0.22]));
  // Rear: tailgate seam and garnish under the hatch glass, plate, exhaust.
  detail.push(part([1.5, 0.012, 0.012], [0, belt - 0.035, half + 0.005], seam));
  detail.push(data.rearLights === 'bar' ? part([1.48, 0.04, 0.03], [0, 0.8025, half + 0.005], lampOff)
    : part([0.5, 0.05, 0.02], [0, 0.82, half + 0.008], palette.trim));
  detail.push(part([0.34, 0.11, 0.015], [0, 0.66, half + 0.008], [0.84, 0.8, 0.71]));
  detail.push(transformGeometry(cylinderXGeometry(0.035, 0.16, palette.metal, 10),
    [-0.5, 0.25, half + 0.03], [0, Math.PI / 2, 0]));
  const lampZ = -half + 0.09, tailZ = half - 0.05;
  for (const side of [-1, 1]) {
    detail.push(part([0.24, 0.12, 0.04], [side * 0.55, noseTop - 0.08, -half - 0.005], lamp));
    detail.push(part([0.03, 0.12, 0.2], [side * (widthAt(lampZ) + 0.003), noseTop - 0.08, lampZ], lamp,
      [0, side * Math.atan(frontTaper), 0]));
    detail.push(part([0.02, 0.05, 0.14], [side * sideOf(-1.62), 0.8, -1.62], marker));
    // Tall tail lamps on the rear corners, wrapping onto the quarter panels.
    if (data.rearLights) {
      const x = side * (widthAt(half) - 0.055);
      detail.push(part([0.146, 0.366, 0.036], [x, 0.77, half + 0.005], bezel));
      detail.push(part([0.12, 0.125, 0.04], [x, 0.6625, half + 0.005], cuvAmber));
      detail.push(part([0.12, 0.145, 0.04], [x, 0.8025, half + 0.005], lampOff));
      detail.push(part([0.12, 0.06, 0.04], [x, 0.91, half + 0.005], clearLens));
    } else detail.push(part([0.12, 0.36, 0.04], [side * (widthAt(half) - 0.055), 0.78, half + 0.005], lampRed));
    detail.push(part([0.03, 0.36, 0.11], [side * (widthAt(tailZ) + 0.003), 0.78, tailZ], data.rearLights ? lampOff : lampRed,
      [0, -side * Math.atan(rearTaper), 0]));
    detail.push(part([0.012, belt - 0.485, 0.012], [side * 0.64, (belt + 0.415) / 2, half + 0.005], seam));
    // Fender flares follow each arch.
    for (const axle of [frontZ, rearZ]) {
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 12, b = (i + 1) * Math.PI / 12;
        const point = (angle, radius) => {
          const z = axle + radius * Math.cos(angle);
          return [side * (widthAt(z) + 0.012), data.tireRadiusM + radius * Math.sin(angle), z];
        };
        const face = { color: flare, points: [point(a, archRadius), point(b, archRadius),
          point(b, archRadius + 0.055), point(a, archRadius + 0.055)] };
        detail.push(facesGeometry([face]));
      }
    }
    // Doors: front door clears the arch then rises to the A-pillar base; rear door
    // ends ahead of the rear arch. Handles sit just under the belt.
    const frontArchEnd = frontZ + archRadius + 0.03, rearDoorZ = rearZ - archRadius - 0.03;
    detail.push(seamBar(side, frontArchEnd, sill + 0.04, frontArchEnd, 0.8));
    detail.push(seamBar(side, frontArchEnd, 0.8, aPillarBaseZ + 0.06, belt - 0.005));
    detail.push(seamBar(side, pillarB, sill + 0.04, pillarB, belt - 0.005));
    detail.push(seamBar(side, rearDoorZ, sill + 0.04, rearDoorZ, belt - 0.005));
    for (const z of [pillarB - 0.22, rearDoorZ - 0.16]) {
      detail.push(part([0.02, 0.03, 0.14], [side * 0.91, belt - 0.12, z], palette.metal));
    }
  }
  addMesh('ExteriorDetails', body, mergeGeometry(detail), paint);
  if (!data.lamps) return;
  const tailFace = litZ(half + 0.025, 1), noseFace = litZ(-half - 0.025, -1), bumperFace = litZ(half + 0.05, 1);
  const panels = { brake: [[[0.5, 0.03, 0.02], [0, 0.88, litZ(half + 0.018, 1)], litBrake]],
    reverse: [], turn: [] };
  for (const side of [-1, 1]) {
    const tailX = side * (widthAt(half) - 0.055);
    panels.brake.push([[0.12, 0.18, LIT_DEPTH], [tailX, 0.87, tailFace], litBrake]);
    panels.reverse.push([[0.14, 0.05, LIT_DEPTH], [side * 0.55, 0.4, bumperFace], litReverse]);
    panels.turn.push([[0.12, 0.12, LIT_DEPTH], [tailX, 0.7, tailFace], litAmber],
      [[0.08, 0.05, LIT_DEPTH], [side * 0.62, noseTop - 0.08, noseFace], litAmber]);
  }
  if (data.rearLights) {
    const tailX = widthAt(half) - 0.055;
    authorRearLights({ addMesh }, body, data.rearLights, { red: [tailX - 0.06, tailX + 0.06, 0.73, 0.875],
      white: [tailX - 0.06, tailX + 0.06, 0.88, 0.94], z: half + 0.025 + LIT_GAP, bar: [-0.741, 0.741, 0.7825, 0.8225],
      third: [[-0.25, 0.25, 0.885, 0.915], half + 0.028] });
    authorLitLamps({ addMesh }, body, part, { turn: panels.turn.map(([size, center, color]) =>
      center[2] === tailFace ? [[0.12, 0.125, LIT_DEPTH], [center[0], 0.6625, tailFace], color] : [size, center, color]) });
    return;
  }
  authorLitLamps({ addMesh }, body, part, panels);
}

function authorMirrors({ root, addNode, addMesh }, data, exterior, roofY) {
  const eye = data.contract.driverEyeLocalM;
  addNode('DriverEye', root, { translation: eye });
  for (const [id, pose] of Object.entries(data.contract.mirrors)) {
    const name = id[0].toUpperCase() + id.slice(1);
    const position = pose.positionM;
    // The pivot node and the glass share the contract pose; the runtime tilts only the glass.
    addNode(`Mirror${name}`, root, { translation: position, rotation: pose.rotation });
    const size = [pose.halfSizeM[0] * 2, pose.halfSizeM[1] * 2];
    const surface = {
      positions: [-size[0] / 2, -size[1] / 2, 0, size[0] / 2, -size[1] / 2, 0,
        size[0] / 2, size[1] / 2, 0, -size[0] / 2, size[1] / 2, 0],
      normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
      colors: Array(12).fill(1), indices: [0, 1, 2, 0, 2, 3], uvs: [0, 0, 1, 0, 1, 1, 0, 1],
    };
    addMesh(`MirrorSurface${name}`, root, surface, [1, 1, 1], position, pose.rotation);
    // Housings are baked in vehicle axes: the roll-free glass rotation is yaw then pitch,
    // which transformGeometry applies as Euler [pitch, yaw, 0] (X first, then Y).
    const [qx, qy, qz, qw] = pose.rotation;
    const normal = [2 * (qx * qz + qw * qy), 2 * (qy * qz - qw * qx), 1 - 2 * (qx * qx + qy * qy)];
    const glassEuler = [-Math.asin(normal[1]), Math.atan2(normal[0], normal[2]), 0];
    // Shared with the collider (mirrorBoxes) so physics covers the visible housing.
    const H = data.mirrorHousing;
    const shellDepth = name === 'Rear' ? H.rearShellDepthM : H.sideShellDepthM;
    const shell = transformGeometry(transformGeometry(
      boxGeometry([size[0] + 2 * H.rimM, size[1] + 2 * H.rimM, shellDepth], palette.trim),
      [0, 0, -(shellDepth / 2 + H.gapM)]), [0, 0, 0], glassEuler);
    if (name === 'Rear') {
      // Display hangs from the headliner on a short stem; shell sits ahead of the face.
      const headlinerY = roofY - 0.065 - data.comHeightM;
      const bottom = [size[1] / 2 + 0.0125, -0.03], top = [headlinerY - position[1], 0.045];
      const rise = top[0] - bottom[0], run = top[1] - bottom[1];
      addMesh(`MirrorHousing${name}`, exterior, mergeGeometry([
        shell,
        transformGeometry(boxGeometry([0.025, Math.hypot(rise, run), 0.025], palette.trim),
          [0, (top[0] + bottom[0]) / 2, (top[1] + bottom[1]) / 2], [Math.atan2(run, rise), 0, 0]),
      ]), palette.trim, position);
      continue;
    }
    // Side housings sit behind the face with an arm and foot down to the door belt.
    const side = Math.sign(position[0]);
    const doorX = data.bodySizeM[0] / 2 - H.doorInsetM;
    const armLength = Math.abs(position[0]) - doorX;
    const arm = transformGeometry(boxGeometry([armLength, H.arm.heightM, H.arm.depthM], palette.trim),
      [-side * armLength / 2, -H.arm.dropM, 0]);
    const foot = transformGeometry(boxGeometry([...H.foot.sizeM], palette.trim),
      [-side * armLength, -H.foot.dropM, 0]);
    addMesh(`MirrorHousing${name}`, exterior, mergeGeometry([shell, arm, foot]), palette.trim, position);
  }
}
