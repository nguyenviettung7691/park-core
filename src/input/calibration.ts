import type { ControllerCalibration, PedalBinding } from '../contracts';
import { findControllerProfile, XBOX_BUTTONS } from './profiles';

const STEERING_DEAD_ZONE = 0.02;
const MIN_PEDAL_SPAN = 0.1;
const MAX_INDEX = 63;

function checkSample(raw: number): void {
  if (!Number.isFinite(raw) || Math.abs(raw) > 1) {
    throw new RangeError(`Input sample out of range: ${raw}`);
  }
}

export function normalizePedal(raw: number, binding: PedalBinding): number {
  checkSample(raw);
  const span = binding.pressed - binding.released;
  if (!Number.isFinite(span) || span === 0) throw new RangeError('Pedal endpoints are not distinct');
  return Math.min(1, Math.max(0, (raw - binding.released) / span));
}

export function normalizeSteering(raw: number, calibration: ControllerCalibration): number {
  checkSample(raw);
  const { steeringCenter: centre, steeringLeft: left, steeringRight: right } = calibration;
  const offset = raw - centre;
  const leftSpan = left - centre;
  const rightSpan = right - centre;
  if (!(leftSpan * rightSpan < 0)) throw new RangeError('Steering endpoints must straddle the centre');
  const signed = offset * leftSpan > 0 ? offset / leftSpan : -offset / rightSpan;
  const clamped = Math.min(1, Math.max(-1, signed));
  const magnitude = Math.abs(clamped);
  if (magnitude <= STEERING_DEAD_ZONE) return 0;
  return Math.sign(clamped) * (magnitude - STEERING_DEAD_ZONE) / (1 - STEERING_DEAD_ZONE);
}

function isIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_INDEX;
}

function isUnit(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= -1 && value <= 1;
}

function validatePedal(value: unknown): PedalBinding | null {
  if (typeof value !== 'object' || value === null) return null;
  const { kind, index, released, pressed } = value as Record<string, unknown>;
  if ((kind !== 'axis' && kind !== 'button') || !isIndex(index)) return null;
  if (!isUnit(released) || !isUnit(pressed)) return null;
  if (kind === 'button' && (released < 0 || pressed < 0)) return null;
  if (Math.abs(pressed - released) < MIN_PEDAL_SPAN) return null;
  return { kind, index, released, pressed };
}

export const OPTIONAL_BUTTON_KEYS = ['indicatorLeftButton', 'indicatorRightButton',
  'lookLeftButton', 'lookRightButton', 'lookBackButton', 'recenterButton', 'pauseButton',
  'mirrorButton', 'headlightsButton', 'wipersButton', 'seatbeltButton', 'hazardButton',
  'ignitionButton', 'acknowledgeButton', 'cameraViewButton', 'camera360Button', 'trajectoryButton',
  // Last, so that a button an older setup already uses keeps its job.
  'sensorsButton', 'reversingCameraButton'] as const;
export type OptionalButtonKey = typeof OPTIONAL_BUTTON_KEYS[number];

function isButtonPedal(value: unknown, index: number): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const pedal = value as Record<string, unknown>;
  return pedal.kind === 'button' && pedal.index === index;
}

/** Old v1/v2 Xbox-style records with default R/D move to the v3 layout: R/D dropped, defaults filled. */
function isLegacyGamepadDefault(v: Record<string, unknown>): boolean {
  if (v.version !== 1 && v.version !== 2) return false;
  if (typeof v.deviceId !== 'string') return false;
  if (findControllerProfile({ id: v.deviceId, mapping: 'standard' })?.kind !== 'gamepad') return false;
  return isButtonPedal(v.throttle, 7) && isButtonPedal(v.brake, 6)
    && v.reverseButton === 4 && v.driveButton === 5;
}

function validateLookStick(
  value: unknown, steeringAxis: number, throttle: PedalBinding, brake: PedalBinding,
): { xAxis: number; yAxis: number } | null {
  if (typeof value !== 'object' || value === null) return null;
  const { xAxis, yAxis } = value as Record<string, unknown>;
  if (!isIndex(xAxis) || !isIndex(yAxis) || xAxis === yAxis) return null;
  const used = new Set<number>([steeringAxis]);
  for (const pedal of [throttle, brake]) if (pedal.kind === 'axis') used.add(pedal.index);
  if (used.has(xAxis) || used.has(yAxis)) return null;
  return { xAxis, yAxis };
}

export function validateCalibration(value: unknown): ControllerCalibration | null {
  try {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    const v = value as Record<string, unknown>;
    if ((v.version !== 1 && v.version !== 2 && v.version !== 3)
      || typeof v.deviceId !== 'string' || v.deviceId === '') return null;
    const migrate = isLegacyGamepadDefault(v);
    const { steeringAxis, steeringLeft, steeringCenter, steeringRight } = v;
    if (!isIndex(steeringAxis)) return null;
    const rawR = migrate ? undefined : v.reverseButton;
    const rawD = migrate ? undefined : v.driveButton;
    if ((rawR === undefined) !== (rawD === undefined)) return null;
    let gears: { reverseButton: number; driveButton: number } | null = null;
    if (rawR !== undefined && rawD !== undefined) {
      if (!isIndex(rawR) || !isIndex(rawD) || rawR === rawD) return null;
      gears = { reverseButton: rawR, driveButton: rawD };
    }
    if (!isUnit(steeringLeft) || !isUnit(steeringCenter) || !isUnit(steeringRight)) return null;
    const between = (steeringLeft < steeringCenter && steeringCenter < steeringRight)
      || (steeringRight < steeringCenter && steeringCenter < steeringLeft);
    if (!between) return null;
    const throttle = validatePedal(v.throttle);
    const brake = validatePedal(v.brake);
    if (!throttle || !brake) return null;
    const taken = new Set<number>([0]);
    if (gears) { taken.add(gears.reverseButton); taken.add(gears.driveButton); }
    for (const pedal of [throttle, brake]) if (pedal.kind === 'button') taken.add(pedal.index);
    const source: Record<string, unknown> = { ...v };
    if (migrate) {
      const used = new Set<unknown>(OPTIONAL_BUTTON_KEYS.map((key) => v[key]));
      for (const [key, index] of Object.entries(XBOX_BUTTONS)) {
        if (source[key] !== undefined || used.has(index)) continue;
        source[key] = index;
        used.add(index);
      }
    }
    const optional: { -readonly [K in OptionalButtonKey]?: number } = {};
    for (const key of OPTIONAL_BUTTON_KEYS) {
      const button = source[key];
      if (!isIndex(button) || taken.has(button)) continue;
      taken.add(button);
      optional[key] = button;
    }
    const lookStick = validateLookStick(v.lookStick, steeringAxis, throttle, brake);
    return { version: 3, deviceId: v.deviceId, steeringAxis, steeringLeft, steeringCenter,
      steeringRight, throttle, brake,
      ...(gears ?? {}), ...optional,
      ...(lookStick ? { lookStick } : {}) };
  } catch {
    return null;
  }
}
