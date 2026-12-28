import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Vector3 } from 'three';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  DRIVER_SEAT_DEFAULT, EXTERIOR_LAMPS_DEFAULT, SHIFTER_DEFAULT, SECONDARY_DEFAULT, TELLTALES_DEFAULT,
  WIPER_ARMS_DEFAULT, buildGlb,
} from '../../tools/generate-assets.mjs';
import { parseGlb } from '../test/parse-glb.ts';
import { profiles } from '../vehicle/profiles.ts';
import { windshields } from '../vehicle/asset-contract.ts';
import {
  projectRoot, generator, temporaryRoots, removeTemporaryRoots, readGlbBytes,
  assetPath, triangleCount, builtGlb, expectSameBytes,
} from './generate-assets-test-utils.mjs';

describe('phase 5 original GLB generator', () => {
  afterEach(removeTemporaryRoots);

  it.each(['sedan', 'cuv'])('includes named vehicle nodes and dimensions for %s', (assetId) => {
    const json = readGlbBytes(builtGlb(assetId));
    const nodes = json.nodes;
    const names = nodes.map((node) => node.name);
    const requiredNodes = [
      'Body', 'WheelFL', 'WheelFR', 'WheelRL', 'WheelRR',
      'DriverEye', 'MirrorRear', 'MirrorLeft', 'MirrorRight',
      'MirrorSurfaceRear', 'MirrorSurfaceLeft', 'MirrorSurfaceRight',
    ];

    for (const name of requiredNodes) expect(names).toContain(name);
    expect(new Set(['WheelFL', 'WheelFR', 'WheelRL', 'WheelRR'].map((name) =>
      names.indexOf(name))).size).toBe(4);
    expect(nodes.find((node) => node.name === 'DriverEye').translation).toHaveLength(3);
    expect(nodes[0].extras.dimensionsM).toEqual(
      assetId === 'sedan' ? [1.8, 1.45, 4.6] : [1.8, 1.62, 4.35],
    );
    expect(nodes[0].extras.origin).toBe('center-of-mass');
    expect(names).toContain('Dashboard');
    expect(names).toContain('SteeringWheel');
  });

  it.each(['sedan', 'cuv'])('gives the %s cockpit named, transformable instrument and control parts', (id) => {
    const controls = ['SteeringColumn', 'SteeringWheelPivot', 'SpeedometerNeedle',
      'IndicatorLeftLamp', 'IndicatorRightLamp', 'ParkingBrakeLamp', 'BrakePedal', 'AcceleratorPedal'];
    const glb = readGlbBytes(builtGlb(id));
    const names = glb.nodes.map((node) => node.name);
    for (const name of controls) expect(names).toContain(name);
    // Both consoles have a hand lever since the issue #32 promotion; with { shifter: false } only
    // the CUV keeps one (issue #12 CUV interior subtask).
    expect(names).toContain('ParkingBrakeLever');
    expect(readGlbBytes(buildGlb(id, { shifter: false })).nodes.map((n) => n.name).includes('ParkingBrakeLever'))
      .toBe(id === 'cuv');
    const node = (name) => glb.nodes.find((candidate) => candidate.name === name);
    const pivot = glb.nodes.indexOf(node('SteeringWheelPivot'));
    expect(node('SteeringColumn').children).toContain(pivot);
    expect(node('SteeringWheelPivot').children.map((index) => glb.nodes[index].name)).toEqual(['SteeringWheel']);
    expect(node('SteeringColumn').rotation[0]).toBeLessThan(0);
    for (const name of [...controls.slice(2), 'ParkingBrakeLever']) {
      expect(node(name).mesh, name).toBeTypeOf('number');
    }
    // asset-scene sets driven rotations outright, so every driven node must rest at identity.
    for (const name of ['SteeringWheelPivot', 'SpeedometerNeedle', 'BrakePedal', 'AcceleratorPedal',
      'ParkingBrakeLever']) {
      expect(node(name).rotation, name).toBeUndefined();
    }
    // The lever grip extends forward (-Z) from its rear hinge, so +X rotation lifts it.
    const lever = node('ParkingBrakeLever');
    const accessor = glb.accessors[glb.meshes[lever.mesh].primitives[0].attributes.POSITION];
    expect(accessor.min[2]).toBeLessThan(-0.15);
    expect(accessor.max[2]).toBeLessThan(0.01);
  });

  it.each(['sedan', 'cuv'])('adds batched exterior lit-lamp nodes under Exterior for %s by default', (id) => {
    // The lamps were approved and promoted (issue #11), so default generation authors them.
    expect(EXTERIOR_LAMPS_DEFAULT).toBe(true);
    const glb = readGlbBytes(builtGlb(id));
    const index = (name) => glb.nodes.findIndex((node) => node.name === name);
    const ancestors = (name) => {
      const chain = [];
      let current = index(name);
      while (current >= 0) {
        chain.push(glb.nodes[current].name);
        current = glb.nodes.findIndex((node) => node.children?.includes(current));
      }
      return chain;
    };
    for (const name of ['RearLampsLit', 'BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalLeftLit', 'TurnSignalRightLit']) {
      expect(glb.nodes[index(name)]?.mesh, name).toBeTypeOf('number');
      expect(ancestors(name), name).toContain('Exterior');
    }
    expectSameBytes(buildGlb(id, { lamps: true }), builtGlb(id));
  });

  it.each(['sedan', 'cuv'])('leaves the lit-lamp nodes out of %s with the lamps: false opt-out', (id) => {
    const names = readGlbBytes(buildGlb(id, { lamps: false })).nodes.map((node) => node.name);
    for (const name of ['RearLampsLit', 'BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalLeftLit', 'TurnSignalRightLit']) {
      expect(names).not.toContain(name);
    }
  });

  // The owner chose these from pictures (issue #199): the whole red lamp glows with the headlights on,
  // braking makes it brighter with a glow round it, and the white reversing light is right above it.
  describe.each([['sedan', 0.83], ['cuv', 0.949]])('the rear lights of the %s', (id, lidEdgeY) => {
    const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let car;
    beforeAll(async () => { car = await parseGlb(builtGlb(id)); car.updateMatrixWorld(true); });
    /** The corners of a node, with heights over the ground. */
    function corners(name) {
      const mesh = car.getObjectByName(name);
      const { position, color } = mesh.geometry.attributes;
      return Array.from({ length: position.count }, (_, i) => {
        const [x, y, z] = new Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld).toArray();
        return { x, y: y + profiles[id].centerOfMassHeightM, z, rgb: [color.getX(i), color.getY(i), color.getZ(i)],
          alpha: color.itemSize === 4 ? color.getW(i) : 1 };
      });
    }
    /** The box round the solid part of a lamp on the right-hand side, away from the middle brake light. */
    function face(name) {
      const solid = corners(name).filter(({ x, alpha }) => alpha === 1 && x > 0.3);
      const range = (axis) => [Math.min(...solid.map((c) => c[axis])), Math.max(...solid.map((c) => c[axis]))];
      return { x: range('x'), y: range('y') };
    }

    it('are the same on both sides', () => {
      for (const name of ['RearLampsLit', 'BrakeLampsLit', 'ReverseLampsLit']) {
        const places = (side) => corners(name).map(({ x, y, z, alpha }) =>
          [side * x, y, z, alpha].map((value) => (value + 0).toFixed(4)).join()).sort();
        expect(places(-1), name).toEqual(places(1));
      }
    });

    it('brake in the place of the dim red light, and in the middle of the car', () => {
      const dim = face('RearLampsLit'), brake = face('BrakeLampsLit');
      for (const axis of ['x', 'y']) for (const end of [0, 1]) expect(brake[axis][end]).toBeCloseTo(dim[axis][end], 4);
      expect(corners('RearLampsLit').some(({ x }) => Math.abs(x) < 0.3)).toBe(false);
      expect(corners('BrakeLampsLit').some(({ x, alpha }) => Math.abs(x) < 0.3 && alpha === 1)).toBe(true);
    });

    it('reverse right above the red light, clear of the edge of the lid and the glass', () => {
      const red = face('RearLampsLit'), white = face('ReverseLampsLit');
      expect(white.y[0]).toBeGreaterThan(red.y[1]);
      expect(white.y[0] - red.y[1]).toBeLessThan(0.02);
      for (const end of [0, 1]) expect(white.x[end]).toBeCloseTo(red.x[end], 4);
      expect(white.y[1]).toBeLessThan(lidEdgeY);
    });

    it('tell braking from lights on by more than colour: brighter all over, and with a glow round them', () => {
      const dim = corners('RearLampsLit'), brake = corners('BrakeLampsLit');
      const solid = brake.filter(({ alpha }) => alpha === 1);
      expect(Math.min(...solid.map(({ rgb }) => luminance(rgb))))
        .toBeGreaterThan(1.4 * Math.max(...dim.map(({ rgb }) => luminance(rgb))));
      expect(dim.every(({ alpha }) => alpha === 1)).toBe(true);
      const glow = brake.filter(({ x, alpha }) => alpha < 1 && x > 0.3);
      expect(Math.max(...glow.map(({ y }) => y)) - face('BrakeLampsLit').y[1]).toBeGreaterThan(0.1);
      expect(glow.some(({ alpha }) => alpha === 0)).toBe(true);
    });

    it('have the front of every panel outside, the only side the app draws', () => {
      for (const name of ['RearLampsLit', 'BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalLeftLit', 'TurnSignalRightLit']) {
        const { geometry } = car.getObjectByName(name);
        const at = (attribute, i) => new Vector3().fromBufferAttribute(geometry.attributes[attribute], geometry.index.getX(i));
        for (let i = 0; i < geometry.index.count; i += 3) {
          const [a, b, c] = [0, 1, 2].map((k) => at('position', i + k));
          expect(b.sub(a).cross(c.sub(a)).dot(at('normal', i)), `${name} ${i / 3}`).toBeGreaterThan(-1e-9);
        }
      }
    });

    it('are darker when off than the dim red light', () => {
      const { x, y } = face('RearLampsLit');
      const inside = (value, [from, to]) => value > from - 0.002 && value < to + 0.002;
      const lens = corners('ExteriorDetails').filter((c) => c.z > 0 && inside(c.x, x) && inside(c.y, y));
      expect(lens.length).toBeGreaterThan(0);
      expect(Math.max(...lens.map(({ rgb }) => luminance(rgb))))
        .toBeLessThan(Math.min(...corners('RearLampsLit').map(({ rgb }) => luminance(rgb))));
    });
  });

  it('no longer accepts the retired --lamps candidate flag', () => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-lamps-'));
    temporaryRoots.push(root);
    const result = spawnSync(process.execPath, [generator, '--lamps', '--vehicle', 'sedan', '--out', root],
      { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(existsSync(assetPath(root, 'sedan'))).toBe(false);
  });

  it.each(['sedan', 'cuv'])('authors a movable DriverSeat under Cockpit for %s by default', (id) => {
    // The adjustable seat was approved and promoted (issue #23), so default generation authors it.
    expect(DRIVER_SEAT_DEFAULT).toBe(true);
    expectSameBytes(buildGlb(id, { driverSeat: true }), builtGlb(id));
    const plain = readGlbBytes(buildGlb(id, { driverSeat: false }));
    expect(plain.nodes.map((node) => node.name)).not.toContain('DriverSeat');
    const glb = readGlbBytes(builtGlb(id));
    const seatIndex = glb.nodes.findIndex((node) => node.name === 'DriverSeat');
    expect(seatIndex).toBeGreaterThan(0);
    expect(glb.nodes.filter((node) => node.name === 'DriverSeat')).toHaveLength(1);
    const cockpit = glb.nodes.find((node) => node.name === 'Cockpit');
    expect(cockpit.children).toContain(seatIndex);
    const seat = glb.nodes[seatIndex];
    // asset-scene sets the seat position outright, so it rests unrotated and unscaled.
    expect(seat.rotation).toBeUndefined();
    expect(seat.scale).toBeUndefined();
    expect(seat.translation[0]).toBeCloseTo(-0.31, 6);
    const meshes = (seat.children ?? []).map((index) => glb.nodes[index]);
    expect(meshes.map((node) => node.name)).toEqual(['DriverSeatParts']);
    // Driver seat geometry spans the seat (x about -0.31 +/- 0.2) and never reaches the passenger side.
    const accessor = glb.accessors[glb.meshes[meshes[0].mesh].primitives[0].attributes.POSITION];
    const offset = meshes[0].translation ?? [0, 0, 0];
    expect(seat.translation[0] + offset[0] + accessor.min[0]).toBeGreaterThan(-0.55);
    expect(seat.translation[0] + offset[0] + accessor.max[0]).toBeLessThan(-0.05);
    const seated = triangleCount(glb), fixed = triangleCount(plain);
    expect(Math.abs(seated - fixed)).toBeLessThanOrEqual(12);
    expect(seated).toBeLessThanOrEqual(10_000);
  });

  it('no longer accepts the retired --driver-seat candidate flag', () => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-driver-seat-'));
    temporaryRoots.push(root);
    const result = spawnSync(process.execPath, [generator, '--driver-seat', '--vehicle', 'sedan', '--out', root],
      { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(existsSync(assetPath(root, 'sedan'))).toBe(false);
  });

  const shifterNodes = ['ShifterPivot', 'GearLampP', 'GearLampR', 'GearLampN', 'GearLampD', 'ParkingBrakeLever'];

  it.each(['sedan', 'cuv'])('authors the gated shifter, gear lamps and lever for %s by default', (id) => {
    // The gated shifter cockpit was approved and promoted (issue #32), so default generation authors it.
    expect(SHIFTER_DEFAULT).toBe(true);
    expectSameBytes(buildGlb(id, { shifter: true }), builtGlb(id));
    const plainNames = readGlbBytes(buildGlb(id, { shifter: false })).nodes.map((node) => node.name);
    for (const name of shifterNodes.slice(0, 5)) expect(plainNames).not.toContain(name);
    const glb = readGlbBytes(builtGlb(id));
    const node = (name) => glb.nodes.find((candidate) => candidate.name === name);
    const cockpit = node('Cockpit');
    for (const name of shifterNodes) {
      expect(glb.nodes.filter((candidate) => candidate.name === name), name).toHaveLength(1);
      expect(cockpit.children, name).toContain(glb.nodes.indexOf(node(name)));
      expect(node(name).mesh, name).toBeTypeOf('number');
      // asset-scene sets the pivot position and the lever rotation outright.
      expect(node(name).rotation, name).toBeUndefined();
      expect(node(name).scale, name).toBeUndefined();
    }
    // The pivot rests in the P notch on the console gate plate; the stalk rises above it.
    const pivot = node('ShifterPivot');
    expect(pivot.translation[0]).toBeCloseTo(0, 6);
    expect(pivot.translation[2]).toBeCloseTo(-1.12 - 1.5 * 0.035, 6);
    const stalk = glb.accessors[glb.meshes[pivot.mesh].primitives[0].attributes.POSITION];
    expect(stalk.min[1]).toBeGreaterThanOrEqual(-0.001);
    expect(stalk.max[1]).toBeGreaterThan(0.1);
    // One gear letter at one place (digital readout): the four lit glyphs share a centre, at
    // least 12 x 16.5 mm, and sit inside the instrument cluster face, in front of it.
    const centres = ['P', 'R', 'N', 'D'].map((gear) => {
      const bounds = glb.accessors[glb.meshes[node(`GearLamp${gear}`).mesh].primitives[0].attributes.POSITION];
      expect(bounds.max[0] - bounds.min[0], gear).toBeGreaterThanOrEqual(0.012);
      expect(bounds.max[1] - bounds.min[1], gear).toBeGreaterThanOrEqual(0.0165);
      return [0, 1].map((axis) => (bounds.min[axis] + bounds.max[axis]) / 2);
    });
    for (const centre of centres) {
      expect(Math.abs(centre[0] - centres[0][0])).toBeLessThan(0.002);
      expect(Math.abs(centre[1] - centres[0][1])).toBeLessThan(0.002);
    }
    // The parking-brake lamp is the circled (P) symbol: a ring about 3 cm across,
    // flanked by bracket arcs, so it is wider than tall.
    const park = glb.accessors[glb.meshes[node('ParkingBrakeLamp').mesh].primitives[0].attributes.POSITION];
    expect(park.max[1] - park.min[1]).toBeGreaterThan(0.028);
    expect(park.max[0] - park.min[0]).toBeGreaterThan(park.max[1] - park.min[1]);
    for (const gear of ['P', 'R', 'N', 'D']) {
      const lamp = node(`GearLamp${gear}`);
      const bounds = glb.accessors[glb.meshes[lamp.mesh].primitives[0].attributes.POSITION];
      const eyeX = node('DriverEye').translation[0];
      expect(lamp.translation).toEqual([0, 0, 0]);
      expect(bounds.min[0]).toBeGreaterThan(eyeX - 0.19);
      expect(bounds.max[0]).toBeLessThan(eyeX + 0.19);
      expect(bounds.min[1]).toBeGreaterThan(0.885 - 0.055);
      expect(bounds.max[1]).toBeLessThan(0.885 + 0.055);
      expect(bounds.min[2]).toBeGreaterThan(-1.395);
    }
    // Both levers are centred between the seats, hinged ahead of the storage box (front z -0.61),
    // and 0.17 m long, so lowered or raised the grip stays well behind the cup holders (x +/-0.05,
    // r 0.03, rear edge z -0.90): it ends at z > -0.83 (the { shifter: false } CUV lever reaches -0.871).
    const lever = node('ParkingBrakeLever');
    expect(lever.translation[0]).toBeCloseTo(0, 6);
    expect(lever.translation[2]).toBeCloseTo(id === 'sedan' ? -0.635 : -0.64, 6);
    const lowered = glb.accessors[glb.meshes[lever.mesh].primitives[0].attributes.POSITION];
    expect(lever.translation[2] + lowered.min[2]).toBeGreaterThan(-0.83);
    expect(lever.translation[2] + lowered.max[2]).toBeLessThan(-0.61);
    if (id === 'cuv') {
      // The CUV hinge keeps its place; only the lever is shorter than the { shifter: false } one.
      const plain = readGlbBytes(buildGlb(id, { shifter: false }));
      const plainLever = plain.nodes.find((candidate) => candidate.name === 'ParkingBrakeLever');
      expect(lever.translation).toEqual(plainLever.translation);
      expect(plainLever.translation[2] + plain.accessors[plain.meshes[plainLever.mesh].primitives[0]
        .attributes.POSITION].min[2]).toBeLessThan(-0.86);
    }
    expect(triangleCount(glb)).toBeLessThanOrEqual(10_000);
  });

  it('no longer accepts the retired --shifter candidate flag', () => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-shifter-'));
    temporaryRoots.push(root);
    const result = spawnSync(process.execPath, [generator, '--shifter', '--vehicle', 'sedan', '--out', root],
      { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(existsSync(assetPath(root, 'sedan'))).toBe(false);
  });

  const telltaleNodes = ['HeadlightLamp', 'WiperLamp'];

  it.each(['sedan', 'cuv'])('authors the HeadlightLamp and WiperLamp telltales for %s by default', (id) => {
    // The telltales were approved and promoted (issue #64), so default generation authors them;
    // { telltales: false } remains as a programmatic opt-out.
    expect(TELLTALES_DEFAULT).toBe(true);
    expectSameBytes(buildGlb(id, { telltales: true }), builtGlb(id));
    const plainNames = readGlbBytes(buildGlb(id, { telltales: false })).nodes.map((node) => node.name);
    for (const name of telltaleNodes) expect(plainNames).not.toContain(name);
    const glb = readGlbBytes(builtGlb(id));
    const node = (name) => glb.nodes.find((candidate) => candidate.name === name);
    const bounds = (name) => glb.accessors[glb.meshes[node(name).mesh].primitives[0].attributes.POSITION];
    const cockpit = node('Cockpit');
    const eyeX = node('DriverEye').translation[0];
    for (const name of telltaleNodes) {
      expect(glb.nodes.filter((candidate) => candidate.name === name), name).toHaveLength(1);
      expect(cockpit.children, name).toContain(glb.nodes.indexOf(node(name)));
      expect(node(name).mesh, name).toBeTypeOf('number');
      expect(node(name).translation, name).toEqual([0, 0, 0]);
      expect(node(name).rotation, name).toBeUndefined();
      expect(node(name).scale, name).toBeUndefined();
      // On the instrument cluster face, in front of it, and big enough to read (about 2 x 1.3 cm).
      const box = bounds(name);
      expect(box.min[0], name).toBeGreaterThan(eyeX - 0.19);
      expect(box.max[0], name).toBeLessThan(eyeX + 0.19);
      expect(box.min[1], name).toBeGreaterThan(0.885 - 0.055);
      expect(box.max[1], name).toBeLessThan(0.885 + 0.055);
      expect(box.min[2], name).toBeGreaterThan(-1.395);
      expect(box.max[0] - box.min[0], name).toBeGreaterThanOrEqual(0.02);
      expect(box.max[1] - box.min[1], name).toBeGreaterThanOrEqual(0.012);
    }
    // Clear of every other cluster lamp (and of each other) by at least 3 mm.
    const others = ['IndicatorLeftLamp', 'IndicatorRightLamp', 'ParkingBrakeLamp', 'GearLampP', ...telltaleNodes];
    for (const name of telltaleNodes) for (const other of others.filter((candidate) => candidate !== name)) {
      const a = bounds(name), b = bounds(other);
      const apart = [0, 1].some((axis) => a.min[axis] > b.max[axis] + 0.003 || b.min[axis] > a.max[axis] + 0.003);
      expect(apart, `${name} vs ${other}`).toBe(true);
    }
    // Everything else matches the opt-out: the telltales only add the two nodes.
    expect(glb.nodes.map((candidate) => candidate.name).filter((name) => !telltaleNodes.includes(name)))
      .toEqual(plainNames);
    expect(triangleCount(glb)).toBeLessThanOrEqual(10_000);
  });

  /** Every vertex of a named mesh in its own node frame. */
  function meshVertices(bytes, name) {
    const buffer = Buffer.from(bytes);
    const json = readGlbBytes(bytes);
    const node = json.nodes.find((candidate) => candidate.name === name);
    const accessor = json.accessors[json.meshes[node.mesh].primitives[0].attributes.POSITION];
    const start = 20 + buffer.readUInt32LE(12) + 8 + json.bufferViews[accessor.bufferView].byteOffset;
    return Array.from({ length: accessor.count }, (_, i) =>
      [0, 1, 2].map((axis) => buffer.readFloatLE(start + (i * 3 + axis) * 4)));
  }

  /** A windshield-plane point (x right, y up the slope, n outward) in the Body frame. */
  function onWindshield(spec, x, y, n = 0) {
    const s = Math.sin(spec.slopeRad), c = Math.cos(spec.slopeRad);
    return [spec.footM[0] + x, spec.footM[1] + y * s + n * c, spec.footM[2] + y * c - n * s];
  }

  it.each(['sedan', 'cuv'])('places the %s windshield contract on the authored glass', (id) => {
    const spec = windshields[id];
    const vertices = meshVertices(builtGlb(id), 'StaticWindowFaces');
    for (const [x, y] of [[-spec.halfWidthBottomM, 0], [spec.halfWidthBottomM, 0],
      [spec.halfWidthTopM, spec.heightM], [-spec.halfWidthTopM, spec.heightM]]) {
      const corner = onWindshield(spec, x, y);
      const nearest = Math.min(...vertices.map((v) => Math.hypot(...v.map((value, i) => value - corner[i]))));
      expect(nearest).toBeLessThan(0.002);
    }
  });

  const wiperNodes = ['WiperArmLeft', 'WiperArmRight'];

  it.each(['sedan', 'cuv'])('authors two %s wiper arms unless opted out', (id) => {
    expect(WIPER_ARMS_DEFAULT).toBe(true);
    expectSameBytes(buildGlb(id, { wiperArms: true }), builtGlb(id));
    const plain = readGlbBytes(buildGlb(id, { wiperArms: false })), bytes = builtGlb(id);
    const glb = readGlbBytes(bytes), spec = windshields[id];
    const names = (json) => json.nodes.map((node) => node.name);
    for (const name of wiperNodes) expect(names(plain)).not.toContain(name);
    expect(names(glb).filter((name) => !wiperNodes.includes(name))).toEqual(names(plain));
    const body = glb.nodes.find((node) => node.name === 'Body');
    const rotate = ([qx, qy, qz, qw], v) => {
      const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const t = cross([qx, qy, qz], v).map((value) => 2 * value), u = cross([qx, qy, qz], t);
      return v.map((value, i) => value + qw * t[i] + u[i]);
    };
    wiperNodes.forEach((name, index) => {
      const node = glb.nodes.find((candidate) => candidate.name === name);
      const blade = spec.blades[index];
      expect(body.children).toContain(glb.nodes.indexOf(node));
      const pivot = onWindshield(spec, blade.pivotXM, spec.pivotYM);
      node.translation.forEach((value, axis) => expect(value).toBeCloseTo(pivot[axis], 3));
      const vertices = meshVertices(bytes, name);
      // A vertex on the plane with the arm turned `angle` from rest: [right, up the slope, outward].
      const placed = (v, angle) => {
        const turned = [v[0] * Math.cos(angle) - v[1] * Math.sin(angle), v[0] * Math.sin(angle) + v[1] * Math.cos(angle), v[2]];
        const at = rotate(node.rotation, turned).map((value, axis) => value + node.translation[axis] - spec.footM[axis]);
        const s = Math.sin(spec.slopeRad), c = Math.cos(spec.slopeRad);
        return [at[0], at[1] * s + at[2] * c, at[1] * c - at[2] * s];
      };
      for (const angle of [0, spec.sweepRad]) {
        const points = vertices.map((v) => placed(v, angle));
        for (const [, , out] of points) {
          expect(out).toBeGreaterThanOrEqual(0.002);
          expect(out).toBeLessThanOrEqual(0.06);
        }
        const along = spec.restRad + angle;
        const reach = Math.max(...points.map(([x, y]) =>
          (x - blade.pivotXM) * Math.cos(along) + (y - spec.pivotYM) * Math.sin(along)));
        expect(Math.abs(reach - blade.lengthM)).toBeLessThan(0.01);
      }
      const triangles = glb.accessors[glb.meshes[node.mesh].primitives[0].indices].count / 3;
      expect(triangles).toBeLessThanOrEqual(120);
    });
    expect(triangleCount(glb)).toBeLessThanOrEqual(10_000);
    // Parked cars clone Exterior and the wheels.
    const subtree = (index) => [glb.nodes[index], ...(glb.nodes[index].children ?? []).flatMap(subtree)];
    const parked = glb.nodes.flatMap((node, index) =>
      node.name === 'Exterior' || /^Wheel[FR][LR]$/.test(node.name) ? subtree(index) : []);
    const parkedTriangles = parked.filter((node) => node.mesh !== undefined).reduce((sum, node) =>
      sum + glb.accessors[glb.meshes[node.mesh].primitives[0].indices].count / 3, 0);
    expect(parkedTriangles).toBeLessThanOrEqual(4000);
  });

  it('has retired the wiper-arm candidate flag', () => {
    for (const args of [[generator, '--wiper-arms', '--vehicle', 'sedan'],
      [join(projectRoot, 'tools', 'asset-workflow.mjs'), 'check', '--vehicle', 'sedan', '--wiper-arms']]) {
      const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('--wiper-arms');
      expect(result.stderr).toContain('ERR_PARSE_ARGS_UNKNOWN_OPTION');
    }
  });

  const secondaryNodes = ['SeatbeltLamp', 'HazardLamp'];

  it.each(['sedan', 'cuv'])('authors the SeatbeltLamp and HazardLamp cluster lamps for %s by default', (id) => {
    // The lamps were approved and promoted (issue #96), so default generation authors them;
    // { secondary: false } remains as a programmatic opt-out.
    expect(SECONDARY_DEFAULT).toBe(true);
    expectSameBytes(buildGlb(id, { secondary: true }), builtGlb(id));
    const plainNames = readGlbBytes(buildGlb(id, { secondary: false })).nodes.map((node) => node.name);
    for (const name of secondaryNodes) expect(plainNames).not.toContain(name);
    const glb = readGlbBytes(builtGlb(id));
    const node = (name) => glb.nodes.find((candidate) => candidate.name === name);
    const bounds = (name) => glb.accessors[glb.meshes[node(name).mesh].primitives[0].attributes.POSITION];
    const cockpit = node('Cockpit');
    const eyeX = node('DriverEye').translation[0];
    for (const name of secondaryNodes) {
      expect(glb.nodes.filter((candidate) => candidate.name === name), name).toHaveLength(1);
      expect(cockpit.children, name).toContain(glb.nodes.indexOf(node(name)));
      expect(node(name).mesh, name).toBeTypeOf('number');
      expect(node(name).translation, name).toEqual([0, 0, 0]);
      expect(node(name).rotation, name).toBeUndefined();
      expect(node(name).scale, name).toBeUndefined();
      // On the instrument cluster face, in front of it, and big enough to read (about 2 x 1.4 cm).
      const box = bounds(name);
      expect(box.min[0], name).toBeGreaterThan(eyeX - 0.19);
      expect(box.max[0], name).toBeLessThan(eyeX + 0.19);
      expect(box.min[1], name).toBeGreaterThan(0.885 - 0.055);
      expect(box.max[1], name).toBeLessThan(0.885 + 0.055);
      expect(box.min[2], name).toBeGreaterThan(-1.395);
      expect(box.max[0] - box.min[0], name).toBeGreaterThanOrEqual(0.016);
      expect(box.max[1] - box.min[1], name).toBeGreaterThanOrEqual(0.012);
    }
    // Clear of every other cluster lamp (and of each other) by at least 3 mm.
    const others = ['IndicatorLeftLamp', 'IndicatorRightLamp', 'ParkingBrakeLamp', 'GearLampP',
      ...telltaleNodes, ...secondaryNodes];
    for (const name of secondaryNodes) for (const other of others.filter((candidate) => candidate !== name)) {
      const a = bounds(name), b = bounds(other);
      const apart = [0, 1].some((axis) => a.min[axis] > b.max[axis] + 0.003 || b.min[axis] > a.max[axis] + 0.003);
      expect(apart, `${name} vs ${other}`).toBe(true);
    }
    // Everything else matches the opt-out: the lamps only add the two nodes.
    expect(glb.nodes.map((candidate) => candidate.name).filter((name) => !secondaryNodes.includes(name)))
      .toEqual(plainNames);
    expect(triangleCount(glb)).toBeLessThanOrEqual(10_000);
  });

  it('no longer accepts the retired --secondary candidate flag', () => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-secondary-'));
    temporaryRoots.push(root);
    const result = spawnSync(process.execPath, [generator, '--secondary', '--vehicle', 'sedan', '--out', root],
      { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(existsSync(assetPath(root, 'sedan'))).toBe(false);
  });

  it('no longer accepts the retired --telltales candidate flag', () => {
    const root = mkdtempSync(join(tmpdir(), 'park-core-telltales-'));
    temporaryRoots.push(root);
    const result = spawnSync(process.execPath, [generator, '--telltales', '--vehicle', 'sedan', '--out', root],
      { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(existsSync(assetPath(root, 'sedan'))).toBe(false);
  });

  it.each(['sedan', 'cuv'])('keeps the hood below the driver eye for %s', (assetId) => {
    const json = readGlbBytes(builtGlb(assetId));
    const parents = new Map();
    json.nodes.forEach((node, parentIndex) =>
      node.children?.forEach((childIndex) => parents.set(childIndex, parentIndex)));
    const worldY = (nodeIndex) => {
      let y = 0;
      for (let index = nodeIndex; index !== undefined; index = parents.get(index)) {
        y += json.nodes[index].translation?.[1] ?? 0;
      }
      return y;
    };
    const hoodIndex = json.nodes.findIndex((node) => node.name === 'Hood');
    const hood = json.nodes[hoodIndex];
    const primitive = json.meshes[hood.mesh].primitives[0];
    const bounds = json.accessors[primitive.attributes.POSITION];
    const hoodTop = worldY(hoodIndex) + bounds.max[1];
    const eye = json.nodes.find((node) => node.name === 'DriverEye');

    expect(hoodTop).toBeLessThan(eye.translation[1]);
  });

  it.each(['sedan', 'cuv'])('keeps cockpit shell geometry inside the body bounds for %s', (assetId) => {
    const json = readGlbBytes(builtGlb(assetId));
    const parents = new Map();
    json.nodes.forEach((node, parentIndex) =>
      node.children?.forEach((childIndex) => parents.set(childIndex, parentIndex)));
    const worldY = (nodeIndex) => {
      let y = 0;
      for (let index = nodeIndex; index !== undefined; index = parents.get(index)) {
        y += json.nodes[index].translation?.[1] ?? 0;
      }
      return y;
    };
    const meshTop = (name) => {
      const nodeIndex = json.nodes.findIndex((node) => node.name === name);
      const primitive = json.meshes[json.nodes[nodeIndex].mesh].primitives[0];
      return worldY(nodeIndex) + json.accessors[primitive.attributes.POSITION].max[1];
    };

    expect(meshTop('Cabin')).toBeLessThanOrEqual(meshTop('Body'));
    expect(meshTop('Windshield')).toBeLessThanOrEqual(meshTop('Body'));
    expect(meshTop('RearWindow')).toBeLessThanOrEqual(meshTop('Body'));
  });

  it.each(['sedan', 'cuv'])('offsets the %s cabin by the eye shift and keeps it inside the body', (assetId) => {
    const json = readGlbBytes(builtGlb(assetId));
    const parents = new Map();
    json.nodes.forEach((node, parentIndex) =>
      node.children?.forEach((childIndex) => parents.set(childIndex, parentIndex)));
    // Translations only: the cabin meshes checked here sit under unrotated nodes.
    const origin = (nodeIndex) => {
      const sum = [0, 0, 0];
      for (let index = nodeIndex; index !== undefined; index = parents.get(index)) {
        json.nodes[index].translation?.forEach((value, axis) => { sum[axis] += value; });
      }
      return sum;
    };
    const named = (name) => json.nodes.findIndex((node) => node.name === name);
    const bounds = (name) => {
      const index = named(name);
      const accessor = json.accessors[json.meshes[json.nodes[index].mesh].primitives[0].attributes.POSITION];
      const offset = origin(index);
      return { min: accessor.min.map((v, axis) => v + offset[axis]), max: accessor.max.map((v, axis) => v + offset[axis]) };
    };
    const profile = profiles[assetId];
    const designEye = [1.12, -0.665];
    const cockpit = json.nodes[named('Cockpit')].translation;
    // Cockpit = ground plane (-COM) shifted up by the eye height difference.
    expect(cockpit[1]).toBeCloseTo(profile.driverEyeLocalM[1] - designEye[0], 6);
    expect(cockpit[2]).toBeCloseTo(profile.driverEyeLocalM[2] - designEye[1], 6);
    const body = bounds('Body');
    for (const name of ['SeatsAndInterior', 'Dashboard']) {
      const cabin = bounds(name);
      for (const axis of [0, 1, 2]) {
        expect(cabin.min[axis], `${name} min ${axis}`).toBeGreaterThanOrEqual(body.min[axis] - 1e-6);
        expect(cabin.max[axis], `${name} max ${axis}`).toBeLessThanOrEqual(body.max[axis] + 1e-6);
      }
    }
  });
});
