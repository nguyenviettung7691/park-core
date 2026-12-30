import { Group, Mesh, Object3D, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { buildGlb } from '../../tools/generate-assets.mjs';
import type { BodyPose, VehicleTelemetry } from '../contracts';
import type { PhysicsSnapshot, SceneAssets } from '../runtime-types';
import {
  GATE_CHANNEL_X, GATE_NOTCH_X, GATE_ROW_PITCH_M, INDICATOR_FLASH_HZ, PARKING_LEVER_RAD, PEDAL_TRAVEL_RAD,
  SPEEDOMETER_MAX_KMH, createAssetScene, exteriorLampState, gearLampLit, indicatorLit, shifterOffset,
  speedometerAngleRad,
} from './asset-scene';
import { parseGlb } from '../test/parse-glb';
import { GATE_GEARS } from '../vehicle/shifter';

const identity: BodyPose = {
  positionM: [0, 0, 0],
  rotation: [0, 0, 0, 1],
};

function snapshot(pose: BodyPose, wheelPoses: readonly [BodyPose, BodyPose, BodyPose, BodyPose]): PhysicsSnapshot {
  const telemetry: VehicleTelemetry = {
    simulationTimeS: 0,
    vehicleId: 'sedan',
    pose,
    headingRad: 0,
    signedSpeedMps: 0,
    totalSpeedMps: 0,
    angularSpeedRadps: 0,
    steeringWheelRad: 0,
    frontWheelAnglesRad: [0, 0],
    gear: 'P',
    parkingBrake: false,
    headlights: false,
    wipers: false, ignition: true, seatbelt: false, hazard: false,
    indicator: 'off',
    brake: 0,
  };
  const none = { colliderId: null, kind: null, state: 'none' } as const;
  return { telemetry, wheelPoses, wheelEdges: [none, none, none, none] };
}

it('composes loaded groups, converts wheel world poses into vehicle space, and releases assets once', () => {
  const environment = new Group();
  const vehicle = new Group();
  const wheels = [new Object3D(), new Object3D(), new Object3D(), new Object3D()] as const;
  vehicle.add(...wheels);
  const disposeAssets = vi.fn();
  const assets: SceneAssets = {
    environment,
    vehicle,
    npcVehicles: { sedan: vehicle, cuv: vehicle },
    wheelNodes: wheels,
    anchors: {
      driverEyeLocalM: [0, 1, 0],
      headClearance: { minM: [-1, 0, -1], maxM: [1, 2, 1] },
      mirrors: {
        rear: { positionM: [0, 1, 0], rotation: [0, 0, 0, 1], halfSizeM: [0.1, 0.05], convexity: 1 },
        left: { positionM: [0, 1, 0], rotation: [0, 0, 0, 1], halfSizeM: [0.1, 0.05], convexity: 1 },
        right: { positionM: [0, 1, 0], rotation: [0, 0, 0, 1], halfSizeM: [0.1, 0.05], convexity: 1 },
      },
    },
    dispose: disposeAssets,
  };
  const sceneContent = createAssetScene(assets, 'sedan');
  const vehiclePose: BodyPose = {
    positionM: [5, 0, 2],
    rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2],
  };
  const wheelPose: BodyPose = {
    positionM: [6, 0, 2],
    rotation: [0, 0, 0, 1],
  };
  const previous = snapshot(identity, [identity, identity, identity, identity]);
  const current = snapshot(vehiclePose, [wheelPose, identity, identity, identity]);

  expect(sceneContent.scene.children).toEqual([environment, vehicle]);
  sceneContent.apply({ previous, current, alpha: 1 });
  expect(vehicle.position.toArray()).toEqual([5, 0, 2]);
  expect(wheels[0].position.x).toBeCloseTo(0);
  expect(wheels[0].position.z).toBeCloseTo(1);
  expect(wheels[0].quaternion.y).toBeCloseTo(-Math.SQRT1_2);
  expect(wheels[0].quaternion.w).toBeCloseTo(Math.SQRT1_2);

  sceneContent.dispose();
  sceneContent.dispose();
  expect(disposeAssets).toHaveBeenCalledOnce();
  expect(sceneContent.scene.children).toHaveLength(0);
});

function cockpitAssets() {
  const vehicle = new Group();
  const names = ['SteeringWheelPivot', 'SpeedometerNeedle', 'IndicatorLeftLamp',
    'IndicatorRightLamp', 'ParkingBrakeLamp', 'BrakePedal', 'AcceleratorPedal', 'ParkingBrakeLever'];
  for (const name of names) {
    const node = new Object3D();
    node.name = name;
    vehicle.add(node);
  }
  const wheels = [new Object3D(), new Object3D(), new Object3D(), new Object3D()] as const;
  vehicle.add(...wheels);
  const pose = { positionM: [0, 1, 0], rotation: [0, 0, 0, 1], halfSizeM: [0.1, 0.05], convexity: 1 } as const;
  const assets: SceneAssets = { environment: new Group(), vehicle,
    npcVehicles: { sedan: vehicle, cuv: vehicle }, wheelNodes: wheels,
    anchors: { driverEyeLocalM: [0, 1, 0], headClearance: { minM: [-1, 0, -1], maxM: [1, 2, 1] }, mirrors: { rear: pose, left: pose, right: pose } },
    dispose: () => {} };
  return { assets, node: (name: string) => vehicle.getObjectByName(name)! };
}

function telemetryFrame(overrides: Partial<VehicleTelemetry>): PhysicsSnapshot {
  const base = snapshot(identity, [identity, identity, identity, identity]);
  return { ...base, telemetry: { ...base.telemetry, ...overrides } };
}

it('drives the named cockpit controls from interpolated telemetry', () => {
  const { assets, node } = cockpitAssets();
  const sceneContent = createAssetScene(assets, 'sedan');
  for (const lamp of ['IndicatorLeftLamp', 'IndicatorRightLamp', 'ParkingBrakeLamp']) {
    expect(node(lamp).visible, lamp).toBe(false);
  }
  const previous = telemetryFrame({ steeringWheelRad: 0, signedSpeedMps: 0, brake: 0, throttle: 0 });
  const current = telemetryFrame({ steeringWheelRad: 2, signedSpeedMps: -10 / 3.6 * 2,
    brake: 1, throttle: 0.5, parkingBrake: true, indicator: 'left', simulationTimeS: 0.1 });
  sceneContent.apply({ previous, current, alpha: 0.5 });
  expect(node('SteeringWheelPivot').rotation.z).toBeCloseTo(1);
  // 10 km/h reverse at alpha 0.5 of 20 km/h: |speed| drives the dial.
  expect(node('SpeedometerNeedle').rotation.z).toBeCloseTo(speedometerAngleRad(10 / 3.6));
  expect(speedometerAngleRad(0)).toBeCloseTo(2 * Math.PI / 3);
  expect(speedometerAngleRad(SPEEDOMETER_MAX_KMH / 3.6 * 2)).toBeCloseTo(-2 * Math.PI / 3);
  expect(node('BrakePedal').rotation.x).toBeCloseTo(PEDAL_TRAVEL_RAD * 0.5);
  expect(node('AcceleratorPedal').rotation.x).toBeCloseTo(PEDAL_TRAVEL_RAD * 0.25);
  expect(node('ParkingBrakeLamp').visible).toBe(true);
  expect(node('ParkingBrakeLever').rotation.x).toBeCloseTo(PARKING_LEVER_RAD);
  expect(node('IndicatorLeftLamp').visible).toBe(true);
  expect(node('IndicatorRightLamp').visible).toBe(false);
});

it('HeadlightLamp and WiperLamp start hidden and follow the switches', () => {
  const { assets, node } = cockpitAssets();
  for (const name of ['HeadlightLamp', 'WiperLamp']) {
    const lamp = new Object3D();
    lamp.name = name;
    assets.vehicle.add(lamp);
  }
  const sceneContent = createAssetScene(assets, 'sedan');
  expect(node('HeadlightLamp').visible).toBe(false);
  expect(node('WiperLamp').visible).toBe(false);
  const first = telemetryFrame({ headlights: true, wipers: false });
  sceneContent.apply({ previous: first, current: first, alpha: 1 });
  expect(node('HeadlightLamp').visible).toBe(true);
  expect(node('WiperLamp').visible).toBe(false);
  const second = telemetryFrame({ headlights: false, wipers: true });
  sceneContent.apply({ previous: second, current: second, alpha: 1 });
  expect(node('HeadlightLamp').visible).toBe(false);
  expect(node('WiperLamp').visible).toBe(true);
});

it.each(['sedan', 'cuv'] as const)('lights the headlamps of the learner\'s %s with the switch, whatever the ignition', (id) => {
  const { assets, node } = cockpitAssets();
  const sceneContent = createAssetScene(assets, id);
  const drawn = () => {
    const lamps = node('CarLampsLit') as Mesh;
    return lamps.visible ? lamps.geometry.drawRange.count : 0;
  };
  assets.vehicle.updateMatrixWorld();
  expect(drawn()).toBe(0);
  for (const ignition of [true, false]) for (const headlights of [true, false, true, false]) {
    const frame = telemetryFrame({ headlights, ignition });
    sceneContent.apply({ previous: frame, current: frame, alpha: 1 });
    expect(node('HeadlampsLit').visible).toBe(headlights);
    assets.vehicle.updateMatrixWorld();
    expect(drawn() > 0, `ignition ${ignition}, headlights ${headlights}`).toBe(headlights);
  }
});

it('vehicles without lamp nodes are untouched', () => {
  const { assets } = cockpitAssets();
  const sceneContent = createAssetScene(assets, 'sedan');
  const frame = telemetryFrame({ headlights: true, wipers: true });
  expect(() => sceneContent.apply({ previous: frame, current: frame, alpha: 1 })).not.toThrow();
});

it('flashes indicator lamps at 1.5 Hz on simulation time and tolerates missing throttle', () => {
  const { assets, node } = cockpitAssets();
  const sceneContent = createAssetScene(assets, 'sedan');
  const states = [0, 0.2, 0.34, 0.5, 0.67].map((simulationTimeS) => {
    const frame = telemetryFrame({ indicator: 'right', simulationTimeS });
    sceneContent.apply({ previous: frame, current: frame, alpha: 1 });
    return node('IndicatorRightLamp').visible;
  });
  expect(states).toEqual([true, true, false, false, true]);
  expect(INDICATOR_FLASH_HZ).toBe(1.5);
  const { throttle: _unused, ...withoutThrottle } = telemetryFrame({}).telemetry;
  const frame = { ...telemetryFrame({}), telemetry: withoutThrottle };
  sceneContent.apply({ previous: frame, current: frame, alpha: 1 });
  expect(node('AcceleratorPedal').rotation.x).toBe(0);
  expect(node('ParkingBrakeLever').rotation.x).toBe(0);
});

const lampNodes = ['RearLampsLit', 'BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalLeftLit', 'TurnSignalRightLit'];

it('derives exterior lamp state from telemetry', () => {
  const at = (overrides: Partial<VehicleTelemetry>) => telemetryFrame(overrides).telemetry;
  expect(exteriorLampState(at({ brake: 0.05 })).brake).toBe(false);
  expect(exteriorLampState(at({ brake: 0.06 })).brake).toBe(true);
  expect(exteriorLampState(at({ gear: 'R' })).reverse).toBe(true);
  for (const gear of ['P', 'N', 'D'] as const) {
    expect(exteriorLampState(at({ gear })).reverse).toBe(false);
  }
  for (const simulationTimeS of [0.1, 0.4]) {
    const t = at({ indicator: 'left', simulationTimeS });
    expect(exteriorLampState(t).left).toBe(indicatorLit(t, 'left'));
    expect(exteriorLampState(t).right).toBe(false);
  }
  expect(exteriorLampState(at({ indicator: 'right', simulationTimeS: 0.1 })).right).toBe(true);
});

it('lights the rear lights with the headlights, whatever the engine and the brake do', () => {
  const rear = (overrides: Partial<VehicleTelemetry>) => exteriorLampState(telemetryFrame(overrides).telemetry).rear;
  expect(rear({ headlights: false })).toBe(false);
  expect(rear({ headlights: false, brake: 1, gear: 'R', hazard: true })).toBe(false);
  expect(rear({ headlights: true })).toBe(true);
  expect(rear({ headlights: true, brake: 1 })).toBe(true);
  // The beams on the road stay on without the engine too.
  expect(rear({ headlights: true, ignition: false })).toBe(true);
});

it('toggles the exterior lit lamp nodes from current telemetry and tolerates their absence', () => {
  const { assets, node } = cockpitAssets();
  for (const name of lampNodes) {
    const lamp = new Object3D();
    lamp.name = name;
    assets.vehicle.add(lamp);
  }
  const sceneContent = createAssetScene(assets, 'sedan');
  for (const name of lampNodes) expect(node(name).visible, name).toBe(false);
  const lightsOn = telemetryFrame({ headlights: true });
  sceneContent.apply({ previous: telemetryFrame({}), current: lightsOn, alpha: 0.5 });
  for (const name of lampNodes) expect(node(name).visible, name).toBe(name === 'RearLampsLit');
  const frame = telemetryFrame({ brake: 0.5, gear: 'R', indicator: 'left', simulationTimeS: 0.1 });
  sceneContent.apply({ previous: telemetryFrame({}), current: frame, alpha: 0.5 });
  expect(node('RearLampsLit').visible).toBe(false);
  expect(node('BrakeLampsLit').visible).toBe(true);
  expect(node('ReverseLampsLit').visible).toBe(true);
  expect(node('TurnSignalLeftLit').visible).toBe(true);
  expect(node('TurnSignalRightLit').visible).toBe(false);
  const idle = telemetryFrame({});
  sceneContent.apply({ previous: idle, current: idle, alpha: 1 });
  for (const name of lampNodes) expect(node(name).visible, name).toBe(false);
  const bare = cockpitAssets();
  const bareScene = createAssetScene(bare.assets, 'sedan');
  expect(() => bareScene.apply({ previous: frame, current: frame, alpha: 1 })).not.toThrow();
});

it('places DriverSeat at its authored position plus the seat offset and tolerates its absence', () => {
  const { assets, node } = cockpitAssets();
  const seat = new Object3D();
  seat.name = 'DriverSeat';
  seat.position.set(-0.31, 0.5, -0.6);
  assets.vehicle.add(seat);
  const sceneContent = createAssetScene(assets, 'sedan');
  sceneContent.setSeatOffset({ foreAftM: 0.1, heightM: 0.05 });
  expect(node('DriverSeat').position.x).toBeCloseTo(-0.31, 9);
  expect(node('DriverSeat').position.y).toBeCloseTo(0.55, 9);
  expect(node('DriverSeat').position.z).toBeCloseTo(-0.5, 9);
  // Offsets are absolute from the authored pose, not cumulative.
  sceneContent.setSeatOffset({ foreAftM: -0.1, heightM: -0.03 });
  expect(node('DriverSeat').position.toArray().map((v) => Number(v.toFixed(9)))).toEqual([-0.31, 0.47, -0.7]);
  const frame = telemetryFrame({ steeringWheelRad: 1 });
  sceneContent.apply({ previous: frame, current: frame, alpha: 1 });
  expect(node('DriverSeat').position.y).toBeCloseTo(0.47, 9);
  sceneContent.setSeatOffset({ foreAftM: 0, heightM: 0 });
  expect(node('DriverSeat').position.toArray()).toEqual([-0.31, 0.5, -0.6]);
  const bare = createAssetScene(cockpitAssets().assets, 'sedan');
  expect(() => bare.setSeatOffset({ foreAftM: 0.1, heightM: 0.05 })).not.toThrow();
});

const gearLamps = GATE_GEARS.map((gear) => `GearLamp${gear}`);

function shifterAssets() {
  const kit = cockpitAssets();
  const pivot = new Object3D();
  pivot.name = 'ShifterPivot';
  pivot.position.set(0.01, 0.43, -1.12);
  kit.assets.vehicle.add(pivot);
  for (const name of gearLamps) {
    const lamp = new Object3D();
    lamp.name = name;
    kit.assets.vehicle.add(lamp);
  }
  return kit;
}

it('places ShifterPivot from the shifter state and tolerates its absence', () => {
  expect([GATE_NOTCH_X, GATE_CHANNEL_X, GATE_ROW_PITCH_M]).toEqual([0, 0.03, 0.035]);
  expect(shifterOffset({ row: 0, seated: true })).toEqual([GATE_NOTCH_X, 0]);
  expect(shifterOffset({ row: 2, seated: false })).toEqual([GATE_CHANNEL_X, 2 * GATE_ROW_PITCH_M]);
  const { assets, node } = shifterAssets();
  const sceneContent = createAssetScene(assets, 'sedan');
  const at = () => node('ShifterPivot').position.toArray().map((v) => Number(v.toFixed(9)));
  const parked = telemetryFrame({ gear: 'P', shifter: { row: 0, seated: true } });
  sceneContent.apply({ previous: parked, current: parked, alpha: 1 });
  expect(at()).toEqual([0.01, 0.43, -1.12]);
  const channelD = telemetryFrame({ gear: 'N', shifter: { row: 3, seated: false } });
  sceneContent.apply({ previous: channelD, current: channelD, alpha: 1 });
  expect(at()).toEqual([Number((0.01 + GATE_CHANNEL_X).toFixed(9)), 0.43,
    Number((-1.12 + 3 * GATE_ROW_PITCH_M).toFixed(9))]);
  // Without telemetry.shifter the stick sits in the engaged gear's notch.
  sceneContent.apply({ previous: telemetryFrame({ gear: 'D' }), current: telemetryFrame({ gear: 'D' }), alpha: 1 });
  expect(at()).toEqual([0.01, 0.43, Number((-1.12 + 3 * GATE_ROW_PITCH_M).toFixed(9))]);
  const leaving = telemetryFrame({ gear: 'N', shifter: { row: 0, seated: false } });
  sceneContent.apply({ previous: parked, current: leaving, alpha: 0.5 });
  expect(at()).toEqual([Number((0.01 + GATE_CHANNEL_X / 2).toFixed(9)), 0.43, -1.12]);
  const bare = createAssetScene(cockpitAssets().assets, 'sedan');
  expect(() => bare.apply({ previous: parked, current: leaving, alpha: 0.5 })).not.toThrow();
});

it('lights the engaged gear lamp and blinks the stick row in transit', () => {
  const { assets, node } = shifterAssets();
  const sceneContent = createAssetScene(assets, 'sedan');
  for (const name of gearLamps) expect(node(name).visible, name).toBe(false);
  const drive = telemetryFrame({ gear: 'D', shifter: { row: 3, seated: true } });
  sceneContent.apply({ previous: drive, current: drive, alpha: 1 });
  expect(gearLamps.filter((name) => node(name).visible)).toEqual(['GearLampD']);
  for (const simulationTimeS of [0, 0.2, 0.34, 0.5, 0.67]) {
    const transit = telemetryFrame({ gear: 'N', shifter: { row: 1, seated: false }, simulationTimeS });
    sceneContent.apply({ previous: drive, current: transit, alpha: 1 });
    const blink = Math.floor(simulationTimeS * INDICATOR_FLASH_HZ * 2) % 2 === 0;
    expect(node('GearLampR').visible, String(simulationTimeS)).toBe(blink);
    expect(gearLampLit(transit.telemetry, 'R')).toBe(blink);
    for (const name of ['GearLampP', 'GearLampN', 'GearLampD']) expect(node(name).visible, name).toBe(false);
  }
  // Legacy telemetry without a shifter lights the engaged gear.
  expect(gearLampLit(telemetryFrame({ gear: 'R' }).telemetry, 'R')).toBe(true);
  expect(gearLampLit(telemetryFrame({ gear: 'R' }).telemetry, 'N')).toBe(false);
});

it('lifts any ParkingBrakeLever', () => {
  // The sedan (gated shifter, issue #32) also authors a console lever; it is driven like the CUV's.
  const { assets, node } = shifterAssets();
  const sceneContent = createAssetScene(assets, 'sedan');
  const applied = telemetryFrame({ vehicleId: 'sedan', parkingBrake: true });
  sceneContent.apply({ previous: applied, current: applied, alpha: 1 });
  expect(node('ParkingBrakeLever').rotation.x).toBeCloseTo(PARKING_LEVER_RAD);
  const released = telemetryFrame({ vehicleId: 'sedan', parkingBrake: false });
  sceneContent.apply({ previous: applied, current: released, alpha: 1 });
  expect(node('ParkingBrakeLever').rotation.x).toBe(0);
});

it('swaps scene materials to lit but keeps mirror surfaces basic', async () => {
  const { MeshBasicMaterial, MeshLambertMaterial, Mesh, BoxGeometry } = await import('three');
  const { vehicleTemplate } = await import('../test/vehicle-template');
  const vehicle = vehicleTemplate();
  const mirror = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
  mirror.name = 'MirrorSurfaceRear';
  vehicle.add(mirror);
  const wheels = vehicle.children.filter((c) => c.name.startsWith('Wheel')) as never;
  const sceneContent = createAssetScene({
    environment: new Group(), vehicle, wheelNodes: wheels, dispose: vi.fn(),
  } as unknown as SceneAssets, 'sedan');
  expect(mirror.material).toBeInstanceOf(MeshBasicMaterial);
  expect((vehicle.getObjectByName('Exterior') as InstanceType<typeof Mesh>).material)
    .toBeInstanceOf(MeshLambertMaterial);
  expect(typeof sceneContent.lit.setEmissiveFloor).toBe('function');
});

// Flash-on at t=0.1 (phase 0), flash-off at t=0.4 (phase 1).
const FLASH_ON_S = 0.1;
const FLASH_OFF_S = 0.4;

it('indicatorLit: hazard flashes both sides, a signal needs ignition, hazard does not', () => {
  const at = (overrides: Partial<VehicleTelemetry>) => telemetryFrame(overrides).telemetry;
  const both = (t: VehicleTelemetry) => [indicatorLit(t, 'left'), indicatorLit(t, 'right')];
  expect(both(at({ hazard: true, simulationTimeS: FLASH_ON_S }))).toEqual([true, true]);
  expect(both(at({ hazard: true, simulationTimeS: FLASH_OFF_S }))).toEqual([false, false]);
  expect(both(at({ hazard: true, indicator: 'left', simulationTimeS: FLASH_ON_S }))).toEqual([true, true]);
  expect(both(at({ indicator: 'left', simulationTimeS: FLASH_ON_S }))).toEqual([true, false]);
  expect(both(at({ hazard: false, indicator: 'left', simulationTimeS: FLASH_ON_S }))).toEqual([true, false]);
  expect(both(at({ indicator: 'left', ignition: false, simulationTimeS: FLASH_ON_S }))).toEqual([false, false]);
  expect(both(at({ hazard: true, ignition: false, simulationTimeS: FLASH_ON_S }))).toEqual([true, true]);
  const hazard = at({ hazard: true, simulationTimeS: FLASH_ON_S });
  expect(exteriorLampState(hazard)).toMatchObject({ left: true, right: true });
});

function secondaryAssets() {
  const built = cockpitAssets();
  for (const name of ['SeatbeltLamp', 'HazardLamp', 'HeadlightLamp', 'WiperLamp',
    ...GATE_GEARS.map((gear) => `GearLamp${gear}`)]) {
    const lamp = new Object3D();
    lamp.name = name;
    built.assets.vehicle.add(lamp);
  }
  return built;
}

it('SeatbeltLamp shows while unbuckled with ignition on; HazardLamp blinks with hazard', () => {
  const { assets, node } = secondaryAssets();
  const sceneContent = createAssetScene(assets, 'sedan');
  expect(node('SeatbeltLamp').visible).toBe(false);
  expect(node('HazardLamp').visible).toBe(false);
  const show = (overrides: Partial<VehicleTelemetry>) => {
    const frame = telemetryFrame(overrides);
    sceneContent.apply({ previous: frame, current: frame, alpha: 1 });
  };
  show({ seatbelt: false });
  expect(node('SeatbeltLamp').visible).toBe(true);
  show({ seatbelt: true });
  expect(node('SeatbeltLamp').visible).toBe(false);
  show({ hazard: true, simulationTimeS: FLASH_ON_S });
  expect(node('HazardLamp').visible).toBe(true);
  show({ hazard: true, simulationTimeS: FLASH_OFF_S });
  expect(node('HazardLamp').visible).toBe(false);
  show({ hazard: false, simulationTimeS: FLASH_ON_S });
  expect(node('HazardLamp').visible).toBe(false);
});

it('ignition off darkens the cluster, rests the needle, and keeps hazard flashing', () => {
  const { assets, node } = secondaryAssets();
  const sceneContent = createAssetScene(assets, 'sedan');
  const show = (overrides: Partial<VehicleTelemetry>) => {
    const frame = telemetryFrame({ ignition: false, parkingBrake: true, headlights: true, wipers: true,
      gear: 'D', indicator: 'left', signedSpeedMps: 5, simulationTimeS: FLASH_ON_S, ...overrides });
    sceneContent.apply({ previous: frame, current: frame, alpha: 1 });
  };
  show({});
  for (const name of ['ParkingBrakeLamp', 'HeadlightLamp', 'WiperLamp', 'SeatbeltLamp', 'HazardLamp',
    'IndicatorLeftLamp', 'IndicatorRightLamp', ...GATE_GEARS.map((gear) => `GearLamp${gear}`)]) {
    expect(node(name).visible, name).toBe(false);
  }
  expect(node('SpeedometerNeedle').rotation.z).toBeCloseTo(speedometerAngleRad(0));
  show({ hazard: true });
  expect(node('HazardLamp').visible).toBe(true);
  expect(node('IndicatorLeftLamp').visible).toBe(true);
  expect(node('IndicatorRightLamp').visible).toBe(true);
  expect(node('HeadlightLamp').visible).toBe(false);
  show({ ignition: true });
  for (const name of ['ParkingBrakeLamp', 'HeadlightLamp', 'WiperLamp', 'GearLampD']) {
    expect(node(name).visible, name).toBe(true);
  }
});

describe.each(['sedan', 'cuv'] as const)('the outside of the learner\'s %s', (id) => {
  async function outside() {
    const { assets } = cockpitAssets();
    const vehicle = (await parseGlb(buildGlb(id))) as Group;
    const wheels = ['WheelFL', 'WheelFR', 'WheelRL', 'WheelRR'].map((name) => vehicle.getObjectByName(name)!);
    const sceneContent = createAssetScene({ ...assets, vehicle, npcVehicles: { sedan: vehicle, cuv: vehicle },
      wheelNodes: wheels as never }, id);
    /** The meshes a render draws, without those of the cabin. */
    const drawn = (overrides: Partial<VehicleTelemetry>) => {
      const frame = telemetryFrame(overrides);
      sceneContent.apply({ previous: frame, current: frame, alpha: 1 });
      sceneContent.scene.updateMatrixWorld();
      const cabin = new Set<Object3D>();
      vehicle.getObjectByName('Cockpit')!.traverse((node) => { cabin.add(node); });
      const names: string[] = [];
      vehicle.traverseVisible((node) => {
        if (node instanceof Mesh && node.layers.mask !== 0 && !cabin.has(node)) names.push(node.name);
      });
      return names;
    };
    return { vehicle, drawn };
  }

  it('is drawn in one call more with any number of lamps lit', async () => {
    const { drawn } = await outside();
    const dark = drawn({});
    const more = (overrides: Partial<VehicleTelemetry>) => drawn(overrides).filter((name) => !dark.includes(name));
    expect(more({ headlights: true })).toEqual(['CarLampsLit']);
    expect(more({ headlights: true, brake: 1, gear: 'R', hazard: true, simulationTimeS: 0.1 })).toEqual(['CarLampsLit']);
    expect(drawn({})).toEqual(dark);
  });

  it('has the mirror housings in one mesh with the details, which pays for that call', async () => {
    const raw = (await parseGlb(buildGlb(id))) as Group;
    const { vehicle } = await outside();
    const housings = ['MirrorHousingRear', 'MirrorHousingLeft', 'MirrorHousingRight'];
    const corners = (root: Object3D, names: readonly string[]) => {
      root.position.set(0, 0, 0);
      root.updateMatrixWorld(true);
      return names.flatMap((name) => {
        const mesh = root.getObjectByName(name) as Mesh;
        const { position } = mesh.geometry.attributes;
        return Array.from({ length: position!.count }, (_, i) =>
          new Vector3().fromBufferAttribute(position!, i).applyMatrix4(mesh.matrixWorld));
      });
    };
    for (const name of housings) expect(vehicle.getObjectByName(name), name).toBeUndefined();
    const merged = corners(vehicle, ['ExteriorDetails']), separate = corners(raw, ['ExteriorDetails', ...housings]);
    expect(merged).toHaveLength(separate.length);
    expect(Math.max(...merged.map((at, i) => at.distanceTo(separate[i]!)))).toBeLessThan(1e-5);
  });
});
