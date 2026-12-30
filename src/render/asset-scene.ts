import { Color, Quaternion, Scene, Vector3, type Object3D } from 'three';
import type { BodyPose, Gear, VehicleId, VehicleTelemetry } from '../contracts';
import type { RenderFrame, SceneAssets } from '../runtime-types';
import type { SeatOffset } from '../views/head-pose';
import { GATE_CHANNEL_X, GATE_NOTCH_X, GATE_ROW_PITCH_M } from '../vehicle/asset-contract';
import { addHeadlamps, joinLamps } from './car-lamps';
import { makeLit, type LitMaterials } from './lit-materials';
import { mergeNamed } from './merge-shell';
import { GATE_GEARS, shifterOf, type ShifterState } from '../vehicle/shifter';

export { GATE_CHANNEL_X, GATE_NOTCH_X, GATE_ROW_PITCH_M };

export const SPEEDOMETER_MAX_KMH = 120;
const SPEEDOMETER_ZERO_RAD = 120 * Math.PI / 180;
const SPEEDOMETER_SWEEP_RAD = 240 * Math.PI / 180;
export const PEDAL_TRAVEL_RAD = 0.3;
/** Hand lever lift while the parking brake is applied (CUV console lever). */
export const PARKING_LEVER_RAD = 0.35;
/** Indicator lamps flash at 1.5 Hz (90 per minute), lit for the first half of each period. */
export const INDICATOR_FLASH_HZ = 1.5;

/** Needle rotation about the dial normal: +120 degrees at rest, clockwise to -120 at full scale. */
export function speedometerAngleRad(speedMps: number): number {
  const fraction = Math.min(1, Math.max(0, Math.abs(speedMps) * 3.6 / SPEEDOMETER_MAX_KMH));
  return SPEEDOMETER_ZERO_RAD - fraction * SPEEDOMETER_SWEEP_RAD;
}

/** The shared flash phase of every blinking lamp: lit for the first half of each period. */
export function flashOn(telemetry: VehicleTelemetry): boolean {
  return Math.floor(telemetry.simulationTimeS * INDICATOR_FLASH_HZ * 2) % 2 === 0;
}

/**
 * Hazard flashes both sides, with or without ignition. A signal flashes only with ignition on,
 * as in a real car.
 */
export function indicatorLit(telemetry: VehicleTelemetry, side: 'left' | 'right'): boolean {
  return flashOn(telemetry) && (telemetry.hazard || (telemetry.ignition && telemetry.indicator === side));
}

/** `ShifterPivot` offset [x, z] from its authored P notch: notch or channel column, row rearward. */
export function shifterOffset(s: ShifterState): [x: number, z: number] {
  return [s.seated ? GATE_NOTCH_X : GATE_CHANNEL_X, s.row * GATE_ROW_PITCH_M];
}

/**
 * The cluster lights the engaged gear. In the channel nothing is engaged, so the stick's row
 * blinks at the indicator rate instead.
 */
export function gearLampLit(t: VehicleTelemetry, gear: Gear): boolean {
  const s = shifterOf(t);
  if (GATE_GEARS[s.row] !== gear) return false;
  return s.seated || flashOn(t);
}

/** Brake lamps light once the brake telemetry exceeds this (above pedal noise). */
export const BRAKE_LAMP_THRESHOLD = 0.05;

export function exteriorLampState(telemetry: VehicleTelemetry):
{ head: boolean; rear: boolean; brake: boolean; reverse: boolean; left: boolean; right: boolean } {
  return {
    // With the beams (weather-scene.ts), so whatever the ignition.
    head: telemetry.headlights,
    rear: telemetry.headlights,
    brake: telemetry.brake > BRAKE_LAMP_THRESHOLD,
    reverse: telemetry.gear === 'R',
    left: indicatorLit(telemetry, 'left'),
    right: indicatorLit(telemetry, 'right'),
  };
}

// Optional named cockpit controls; vehicles without a node are left untouched.
function cockpitControls(vehicle: Object3D) {
  const find = (name: string) => vehicle.getObjectByName(name) ?? null;
  const controls = {
    steering: find('SteeringWheelPivot'),
    needle: find('SpeedometerNeedle'),
    left: find('IndicatorLeftLamp'),
    right: find('IndicatorRightLamp'),
    parking: find('ParkingBrakeLamp'),
    headlight: find('HeadlightLamp'),
    wiper: find('WiperLamp'),
    seatbelt: find('SeatbeltLamp'),
    hazard: find('HazardLamp'),
    brake: find('BrakePedal'),
    accelerator: find('AcceleratorPedal'),
    lever: find('ParkingBrakeLever'),
    rearLit: find('RearLampsLit'),
    brakeLit: find('BrakeLampsLit'),
    reverseLit: find('ReverseLampsLit'),
    leftLit: find('TurnSignalLeftLit'),
    rightLit: find('TurnSignalRightLit'),
    driverSeat: find('DriverSeat'),
    shifter: find('ShifterPivot'),
    gearLamps: GATE_GEARS.map((gear) => [gear, find(`GearLamp${gear}`)] as const),
  };
  for (const lamp of [controls.left, controls.right, controls.parking, controls.headlight, controls.wiper, controls.seatbelt, controls.hazard, controls.rearLit, controls.brakeLit,
    controls.reverseLit, controls.leftLit, controls.rightLit, ...controls.gearLamps.map(([, node]) => node)]) {
    if (lamp) lamp.visible = false;
  }
  return controls;
}

export interface AssetScene {
  readonly scene: Scene;
  apply(frame: RenderFrame): void;
  /** Moves the optional `DriverSeat` to its authored position plus the seat offset. */
  setSeatOffset(seat: SeatOffset): void;
  /** Lit-material controls for the swapped asset materials. */
  readonly lit: LitMaterials;
  dispose(): void;
}

export function createAssetScene(assets: SceneAssets, vehicleId: VehicleId): AssetScene {
  const scene = new Scene();
  scene.background = new Color('#151318');
  const environmentLit = makeLit(assets.environment);
  const vehicleLit = makeLit(assets.vehicle);
  const lit: LitMaterials = {
    setEmissiveFloor(fraction) {
      environmentLit.setEmissiveFloor(fraction);
      vehicleLit.setEmissiveFloor(fraction);
    },
  };
  scene.add(assets.environment, assets.vehicle);
  const currentPosition = new Vector3();
  const worldPosition = new Vector3();
  const previousRotation = new Quaternion();
  const currentRotation = new Quaternion();
  const parentRotation = new Quaternion();
  const controls = cockpitControls(assets.vehicle);
  const headlamps = addHeadlamps(assets.vehicle, vehicleId);
  joinLamps(assets.vehicle);
  // Pays for the draw call of the rear lights. The housings never move: the glass turns in them.
  mergeNamed(assets.vehicle, ['MirrorHousingRear', 'MirrorHousingLeft', 'MirrorHousingRight'], 'ExteriorDetails');
  const authoredSeat = controls.driverSeat?.position.clone() ?? null;
  const authoredShifter = controls.shifter?.position.clone() ?? null;
  let disposed = false;

  function interpolate(node: { position: Vector3; quaternion: Quaternion },
    previous: BodyPose, current: BodyPose, alpha: number) {
    node.position.set(...previous.positionM).lerp(currentPosition.set(...current.positionM), alpha);
    node.quaternion.set(...previous.rotation)
      .slerp(currentRotation.set(...current.rotation), alpha);
  }

  return {
    scene,
    lit,
    apply(frame) {
      if (disposed) return;
      const { previous, current, alpha } = frame;
      interpolate(assets.vehicle, previous.telemetry.pose, current.telemetry.pose, alpha);
      assets.vehicle.updateMatrixWorld(true);
      for (let index = 0; index < assets.wheelNodes.length; index++) {
        const wheel = assets.wheelNodes[index]!;
        const before = previous.wheelPoses[index]!;
        const after = current.wheelPoses[index]!;
        worldPosition.set(...before.positionM).lerp(currentPosition.set(...after.positionM), alpha);
        const worldRotation = previousRotation.set(...before.rotation)
          .slerp(currentRotation.set(...after.rotation), alpha);
        const parent = wheel.parent;
        if (!parent) throw new Error(`Wheel node ${wheel.name} has no parent`);
        parent.updateWorldMatrix(true, false);
        wheel.position.copy(parent.worldToLocal(worldPosition));
        parent.getWorldQuaternion(parentRotation);
        wheel.quaternion.copy(parentRotation.invert().multiply(worldRotation));
      }
      const was = previous.telemetry, now = current.telemetry;
      const mix = (a: number, b: number) => a + (b - a) * alpha;
      // Positive steering is a left turn: counter-clockwise from the driver's seat.
      controls.steering?.rotation.set(0, 0, mix(was.steeringWheelRad, now.steeringWheelRad));
      // With the ignition off the cluster is dark: only the hazard flash still lights the arrows.
      controls.needle?.rotation.set(0, 0,
        speedometerAngleRad(now.ignition ? mix(was.signedSpeedMps, now.signedSpeedMps) : 0));
      if (controls.left) controls.left.visible = indicatorLit(now, 'left');
      if (controls.right) controls.right.visible = indicatorLit(now, 'right');
      if (controls.parking) controls.parking.visible = now.ignition && now.parkingBrake;
      if (controls.headlight) controls.headlight.visible = now.ignition && now.headlights;
      if (controls.wiper) controls.wiper.visible = now.ignition && now.wipers;
      if (controls.seatbelt) controls.seatbelt.visible = now.ignition && !now.seatbelt;
      if (controls.hazard) controls.hazard.visible = now.hazard && flashOn(now);
      const lamps = exteriorLampState(now);
      headlamps.visible = lamps.head;
      if (controls.rearLit) controls.rearLit.visible = lamps.rear;
      if (controls.brakeLit) controls.brakeLit.visible = lamps.brake;
      if (controls.reverseLit) controls.reverseLit.visible = lamps.reverse;
      if (controls.leftLit) controls.leftLit.visible = lamps.left;
      if (controls.rightLit) controls.rightLit.visible = lamps.right;
      controls.lever?.rotation.set(now.parkingBrake ? PARKING_LEVER_RAD : 0, 0, 0);
      for (const [gear, lamp] of controls.gearLamps) {
        if (lamp) lamp.visible = now.ignition && gearLampLit(now, gear);
      }
      if (controls.shifter && authoredShifter) {
        // The pivot moves in its (unrotated) parent frame: +X toward the channel, +Z rearward.
        const [wasX, wasZ] = shifterOffset(shifterOf(was));
        const [nowX, nowZ] = shifterOffset(shifterOf(now));
        controls.shifter.position.set(authoredShifter.x + mix(wasX, nowX), authoredShifter.y,
          authoredShifter.z + mix(wasZ, nowZ));
      }
      controls.brake?.rotation.set(PEDAL_TRAVEL_RAD * mix(was.brake, now.brake), 0, 0);
      controls.accelerator?.rotation.set(
        PEDAL_TRAVEL_RAD * mix(was.throttle ?? 0, now.throttle ?? 0), 0, 0);
    },
    setSeatOffset(seat) {
      if (!controls.driverSeat || !authoredSeat) return;
      // Seat +Z is rearward and height adds to Y, in the seat's (unrotated) parent frame.
      controls.driverSeat.position.set(authoredSeat.x, authoredSeat.y + seat.heightM,
        authoredSeat.z + seat.foreAftM);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.clear();
      assets.dispose();
    },
  };
}
