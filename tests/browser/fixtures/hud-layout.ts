import '../../../src/ui/theme.css';
import '../../../src/style.css';
import '../../../src/views/picture-frames.css';
import { Box3, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type {
  ControllerCalibration, InputSource, MessageKey, SensorId, SensorSnapshot, VehicleId, VehicleTelemetry,
} from '../../../src/contracts';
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
import { deriveVehicleAssetContract, MIRROR_HOUSING } from '../../../src/vehicle/asset-contract';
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
/** With nothing in range the sensors show their longest text. */
const SENSORS = {
  off: null,
  clear: { sampledAtS: 0, readings: [] },
  near: {
    sampledAtS: 0, readings: sensorIds.map((id) => ({ id, distanceM: 0.55, obstacleId: 'kerb', band: 'red' })),
  },
} as const satisfies Readonly<Record<string, SensorSnapshot | null>>;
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
  /** Panels that cover each other or reach out of the window: where. */
  readonly misplaced: readonly string[];
  readonly pictures: Readonly<Partial<Record<'overhead' | 'reversing' | 'screen', PageBox>>>;
}

export interface PageBox { readonly x: number; readonly y: number; readonly right: number; readonly bottom: number }

/** Where the window shows these points, from an eye that looks straight ahead. */
function boxOnScreen(eye: Vector3, fovDeg: number, points: readonly Vector3[]): PageBox {
  const camera = new PerspectiveCamera(fovDeg, innerWidth / innerHeight, 0.1, 100);
  camera.position.copy(eye);
  camera.updateMatrixWorld(true);
  const shown = points.map((point) => point.clone().project(camera));
  const across = shown.map(({ x }) => (x + 1) / 2 * innerWidth), down = shown.map(({ y }) => (1 - y) / 2 * innerHeight);
  return { x: Math.min(...across), y: Math.min(...down), right: Math.max(...across), bottom: Math.max(...down) };
}

/** The corners of a flat part of the car that faces the driver, such as a mirror, with this much round it. */
const cornersOf = ({ positionM, rotation, halfSizeM }: ReturnType<typeof deriveVehicleAssetContract>['cameraScreen'], rimM = 0) =>
  ([[-1, -1], [1, -1], [-1, 1], [1, 1]] as const).map(([x, y]) =>
    new Vector3(x * (halfSizeM[0] + rimM), y * (halfSizeM[1] + rimM), 0).applyQuaternion(new Quaternion(...rotation))
      .add(new Vector3(...positionM)));

/** Where the window shows the camera screen, from the default seat: the same in both cars. */
function screenBox(): PageBox {
  const { driverEyeLocalM, cameraScreen } = deriveVehicleAssetContract(profiles.sedan);
  return boxOnScreen(new Vector3(...driverEyeLocalM), settings.driverFovDeg, cornersOf(cameraScreen));
}

/** Everything that the gauges can show, in the car's model. */
const GAUGES = [
  'SpeedometerNeedle', 'IndicatorLeftLamp', 'IndicatorRightLamp', 'ParkingBrakeLamp', 'HeadlightLamp', 'WiperLamp',
  'SeatbeltLamp', 'HazardLamp', 'GearLampP', 'GearLampR', 'GearLampN', 'GearLampD',
] as const;
const CARS = ['sedan', 'cuv'] as const;
/** The corners of each gauge and the driver's eye, as the model has them. */
const gauges = new Map<VehicleId, { readonly eye: Vector3; readonly corners: readonly Vector3[] }>();

async function loadGauges(): Promise<void> {
  for (const car of CARS) {
    const { scene } = await new GLTFLoader().loadAsync(`/assets/vehicles/${car}.glb`);
    scene.updateMatrixWorld(true);
    const part = (name: string) => {
      const node = scene.getObjectByName(name);
      if (!node) throw new Error(`${car} has no ${name}`);
      return node;
    };
    gauges.set(car, {
      eye: part('DriverEye').getWorldPosition(new Vector3()),
      corners: GAUGES.flatMap((name) => {
        const { min, max } = new Box3().setFromObject(part(name), true);
        return [min.x, max.x].flatMap((x) => [min.y, max.y].flatMap((y) => [min.z, max.z].map((z) => new Vector3(x, y, z))));
      }),
    });
  }
}

/** Where the window shows the left mirror, housing included, and the gauges, from the default seat of each car. */
const inTheCar = (fovDeg: number) => CARS.map((car) => {
  const { driverEyeLocalM, mirrors } = deriveVehicleAssetContract(profiles[car]);
  const { eye, corners } = gauges.get(car)!;
  return {
    car,
    mirror: boxOnScreen(new Vector3(...driverEyeLocalM), fovDeg, cornersOf(mirrors.left, MIRROR_HOUSING.rimM)),
    gauges: boxOnScreen(eye, fovDeg, corners),
  };
});

export interface PanelBoxes {
  readonly speed: PageBox;
  readonly sensors: PageBox | null;
  readonly hint: PageBox | null;
  /** Panels whose contents do not fit in them. */
  readonly clipped: readonly string[];
}

/** The speed and gear panel in a free drive, and the distance sensors and the hint about the weather when they are on. */
function panels(on: { readonly sensors: keyof typeof SENSORS; readonly hint: boolean }): PanelBoxes {
  useDevice('keyboard', null, 'gamepad');
  hud.updateLesson(null);
  hud.updateObservation(null, 'full');
  hud.updateSteeringCue(null);
  hud.updateParkingHints([]);
  status.textContent = '';
  hud.updateSensors(SENSORS[on.sensors]);
  hud.updateWeatherHint(on.hint ? 'headlightsHint' : null);
  const shown = ['telemetry', 'proximity', 'weather-hint'].map((id) => document.getElementById(id)!)
    .filter((node) => node.checkVisibility());
  const boxOf = (id: string): PageBox | null => {
    const node = shown.find((panel) => panel.id === id);
    if (!node) return null;
    const { x, y, right, bottom } = node.getBoundingClientRect();
    return { x, y, right, bottom };
  };
  return {
    speed: boxOf('telemetry')!, sensors: boxOf('proximity'), hint: boxOf('weather-hint'),
    clipped: shown.filter((node) => node.scrollWidth > node.clientWidth || node.scrollHeight > node.clientHeight)
      .map(({ id }) => id),
  };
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
  const covered = new Set<string>(), misplaced = new Set<string>();
  let screens = 0;
  const look = (where: string) => {
    screens++;
    const panels: { readonly id: string; readonly box: DOMRect }[] = [];
    for (const node of root.querySelectorAll<HTMLElement>(
      '#lesson-strip, #observation-checklist, #weather-hint, #proximity, #telemetry, #status-message, #session-controls')) {
      if (!node.checkVisibility()) continue;
      const box = node.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight) {
        misplaced.add(`${where}: ${node.id} out of the window`);
      }
      for (const { id, box: other } of panels) {
        if (box.right > other.left && other.right > box.left && box.bottom > other.top && other.bottom > box.top) {
          misplaced.add(`${where}: ${node.id} over ${id}`);
        }
      }
      panels.push({ id: node.id, box });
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
  hud.updateSensors(SENSORS.clear);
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
  return { screens, covered: [...covered], misplaced: [...misplaced], pictures };
}

declare global {
  interface Window { hudLayout?: { check: typeof check; panels: typeof panels; inTheCar: typeof inTheCar } }
}
await loadGauges();
window.hudLayout = { check, panels, inTheCar };
