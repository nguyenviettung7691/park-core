import '../../../src/ui/theme.css';
import '../../../src/style.css';
import '../../../src/views/picture-frames.css';
import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import type { ControllerCalibration, InputSource, MessageKey, SensorId, VehicleTelemetry } from '../../../src/contracts';
import { switchBinding } from '../../../src/input/switch-buttons';
import { calibrationForProfile } from '../../../src/input/profiles';
import { claimedButtons } from '../../../src/input/lamp-buttons';
import { requiredTargets } from '../../../src/lessons/observation';
import { PARKING_HINT_MESSAGES, type ParkingHint } from '../../../src/lessons/parking-hints';
import { scenarios } from '../../../src/lessons/scenarios';
import { CUE_ACTION_MESSAGES, CUE_WATCH_MESSAGES, type SteeringCue } from '../../../src/lessons/steering-cues';
import { vi } from '../../../src/messages';
import type { SettingsSaveV1 } from '../../../src/runtime-types';
import { formatControls, setDeviceContext } from '../../../src/ui/control-text';
import { mountHud } from '../../../src/ui/hud';
import { deriveVehicleAssetContract } from '../../../src/vehicle/asset-contract';
import { profiles } from '../../../src/vehicle/profiles';
import {
  createDefaultGraphicsSettings, DEFAULT_GRAPHICS_CAPABILITIES,
} from '../../../src/views/graphics-settings';
import { getPictureLayout } from '../../../src/views/layout';
import { mountPictureFrames } from '../../../src/views/picture-frames';

// The app's own driving screen without the drive behind it, so that every lesson step can be held
// at its fullest (#164): the longest words of each kind, beside both pictures, or with the camera screen of the
// car behind them (#201).

const longest = <K extends string>(messages: Readonly<Record<K, MessageKey>>): K[] =>
  (Object.keys(messages) as K[]).sort((a, b) => vi[messages[b]].length - vi[messages[a]].length);

const root = document.querySelector<HTMLElement>('#app')!;
const settings: SettingsSaveV1 = {
  ...createDefaultGraphicsSettings(DEFAULT_GRAPHICS_CAPABILITIES), version: 1, volume: 0, muted: true,
  driverFovDeg: 60, inputSource: 'keyboard', cameraMode: 'driver', overhead: true, reversingCamera: true, trajectory: true,
};
const telemetry: VehicleTelemetry = {
  simulationTimeS: 0, vehicleId: 'sedan', headingRad: 0, signedSpeedMps: -9, totalSpeedMps: 9, angularSpeedRadps: 0,
  pose: { positionM: [0, 0, 0], rotation: [0, 0, 0, 1] }, steeringWheelRad: 0, frontWheelAnglesRad: [0, 0],
  gear: 'R', parkingBrake: false, headlights: true, wipers: true, ignition: true, seatbelt: true, hazard: true,
  indicator: 'left', brake: 1,
};
const sensorIds: readonly SensorId[] = [
  'front-left-outer', 'front-left', 'front-center', 'front-right', 'front-right-outer',
  'rear-left-outer', 'rear-left', 'rear-center', 'rear-right', 'rear-right-outer',
];
/** What the drive can say in the middle of the screen, and what stays there when the storage fails. */
const notices: readonly string[] = [
  '',
  ...([
    'mirrorAdjustRear', 'mirrorAdjustRight', 'mirrorAdjustBlocked', 'gearRejected', 'curbTouchWarning', 'audioUnavailable',
  ] as const).map((key) => vi[key]),
  `${vi.calibrationRecord}: ${vi.sessionOnlyNotice}`,
];

const hud = mountHud(root, () => undefined);
hud.updateSettings(settings);
hud.setSession('running');
const frames = mountPictureFrames(root, profiles.sedan);
const status = document.querySelector<HTMLElement>('#status-message')!;

function useDevice(source: InputSource, calibration: ControllerCalibration | null, kind: 'gamepad' | 'wheel') {
  setDeviceContext({
    source, kind, calibration, lamps: null,
    switches: calibration ? switchBinding(calibration, kind === 'gamepad', claimedButtons(calibration)) : null,
  });
  hud.updateSettings({ ...settings, inputSource: source });
  hud.update(telemetry, source);
}

const cue: SteeringCue = {
  action: longest(CUE_ACTION_MESSAGES)[0]!, go: 'D', watch: longest(CUE_WATCH_MESSAGES)[0]!,
};
const wrong: ParkingHint[] = longest(PARKING_HINT_MESSAGES).slice(0, 4);

export interface LayoutReport {
  /** How many screens were looked at. */
  readonly screens: number;
  /** What covers a picture, or is pushed out of the window by it: where, and by how many pixels. */
  readonly covered: readonly string[];
  readonly pictures: Readonly<Partial<Record<'overhead' | 'reversing' | 'screen', PageBox>>>;
}

interface PageBox { readonly x: number; readonly y: number; readonly right: number; readonly bottom: number }

/** Where the window shows the camera screen, from the default seat: the same in both cars. */
function screenBox(): PageBox {
  const { driverEyeLocalM, cameraScreen: { positionM, rotation, halfSizeM } } = deriveVehicleAssetContract(profiles.sedan);
  const camera = new PerspectiveCamera(settings.driverFovDeg, innerWidth / innerHeight, 0.1, 100);
  camera.position.set(...driverEyeLocalM);
  camera.updateMatrixWorld(true);
  const corners = ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([x, y]) =>
    new Vector3(x * halfSizeM[0], y * halfSizeM[1], 0).applyQuaternion(new Quaternion(...rotation))
      .add(new Vector3(...positionM)).project(camera));
  const across = corners.map(({ x }) => (x + 1) / 2 * innerWidth), down = corners.map(({ y }) => (1 - y) / 2 * innerHeight);
  return { x: Math.min(...across), y: Math.min(...down), right: Math.max(...across), bottom: Math.max(...down) };
}

/** Each picture is larger when the other one is switched off. Without them, the camera screen of the car is looked at. */
function check(on: { readonly overhead: boolean; readonly reversing: boolean }): LayoutReport {
  frames.show(on);
  frames.place(getPictureLayout(innerWidth, innerHeight, on));
  const boxOf = (id: 'overhead' | 'reversing') => {
    const frame = document.querySelector(`#${id}-frame`)!;
    const name = frame.querySelector('.picture-name')!.getBoundingClientRect();
    const { left, right, bottom } = frame.getBoundingClientRect();
    return { x: left, y: name.top, right, bottom };
  };
  const pictures = !on.overhead && !on.reversing ? { screen: screenBox() } : {
    ...(on.overhead ? { overhead: boxOf('overhead') } : {}), ...(on.reversing ? { reversing: boxOf('reversing') } : {}),
  };
  const covered = new Set<string>();
  let screens = 0;
  const look = (where: string) => {
    screens++;
    for (const node of root.querySelectorAll<HTMLElement>(
      '#lesson-strip, #observation-checklist, #weather-hint, #proximity, #telemetry, #status-message, #session-controls')) {
      if (!node.checkVisibility()) continue;
      const box = node.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      for (const [id, picture] of Object.entries(pictures)) {
        const across = Math.min(box.right, picture.right) - Math.max(box.left, picture.x);
        const down = Math.min(box.bottom, picture.bottom) - Math.max(box.top, picture.y);
        if (across > 0 && down > 0) covered.add(`${where}: ${node.id} over ${id} by ${Math.ceil(across)}x${Math.ceil(down)}`);
      }
    }
  };
  const devices = [
    ['keyboard', () => useDevice('keyboard', null, 'gamepad')],
    ['pad', () => useDevice('gamepad', calibrationForProfile('xbox-series-x', 'pad'), 'gamepad')],
    ['wheel', () => useDevice('gamepad', calibrationForProfile('logitech-g29', 'wheel'), 'wheel')],
  ] as const;
  hud.updateSensors({
    sampledAtS: 0, readings: sensorIds.map((id) => ({ id, distanceM: 1.25, obstacleId: 'kerb', band: 'red' })),
  });
  hud.updateWeatherHint('headlightsHint');
  for (const [device, choose] of devices) {
    choose();
    for (const scenario of [null, ...Object.values(scenarios)]) {
      const steps = scenario ? scenario.steps.length + 1 : 1;
      for (let stepIndex = 0; stepIndex < steps; stepIndex++) {
        hud.updateLesson(scenario && { stageId: scenario.stageId, stepIndex, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] });
        for (const helped of scenario ? [false, true] : [false]) {
          hud.updateSteeringCue(helped ? cue : null);
          hud.updateParkingHints(helped ? wrong : []);
          const [moment, side] = helped ? ['signal-right', 'right'] as const : ['reverse', null] as const;
          hud.updateObservation(scenario && { moment, side, required: requiredTargets(moment, side), done: [] },
            scenario?.guidance ?? 'full');
          for (const [index, text] of notices.entries()) {
            status.textContent = formatControls(text);
            look(`${device}, ${scenario ? `lesson ${scenario.stageId} step ${stepIndex + 1}` : 'free drive'}${helped ? ' with help' : ''}, notice ${index}`);
          }
        }
      }
    }
  }
  return { screens, covered: [...covered], pictures };
}

declare global {
  interface Window { hudLayout?: { check: typeof check } }
}
window.hudLayout = { check };
