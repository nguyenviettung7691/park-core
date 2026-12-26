// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type {
  Checkpoint, ControllerCalibration, InputAction, ObservationTarget,
} from '../contracts';
import { LOOK_TARGETS } from '../lessons/observation-looks';
import { scenarios } from '../lessons/scenarios';
import { STAGE_IDS } from '../lessons/stage-ids';
import { testGamepad } from '../test/gamepad';
import { controlLabel, type ControlAction, type DeviceContext } from './bindings';
import { createInputController, type InputController } from './controller';
import { calibrationForProfile } from './profiles';

/*
 * "All nine lessons can be finished with a gamepad and no keyboard" (#141): every control a lesson
 * can ask for is on the pad, by its label and by what the controller does with the press.
 */

type Of<K extends Checkpoint['kind']> = Extract<Checkpoint, { kind: K }>;
/** Typed over the kinds, so a new kind of checkpoint does not compile until it has a control. */
const CONTROLS: { readonly [K in Checkpoint['kind']]: (checkpoint: Of<K>) => readonly ControlAction[] } = {
  region: () => ['throttle', 'brake', 'steer'],
  heading: () => ['steer'],
  stopped: () => ['brake'],
  gear: () => ['gearShift', 'brake'],
  'parking-brake': () => ['handbrake'],
  indicator: ({ value }) => value === 'left' ? ['indicatorLeft'] : value === 'right' ? ['indicatorRight']
    : ['indicatorLeft', 'indicatorRight'],
  seatbelt: () => ['seatbelt'],
  hazard: () => ['hazard'],
  ignition: () => ['ignition'],
  acknowledgement: () => ['acknowledge'],
};
const LOOKS: Readonly<Record<ObservationTarget, ControlAction>> = {
  'mirror-rear': 'lookRight', 'mirror-left': 'lookLeft', 'mirror-right': 'lookRight',
  'shoulder-left': 'lookLeft', 'shoulder-right': 'lookRight', 'rear-window': 'lookBack',
};

function controlsOf(checkpoint: Checkpoint): readonly ControlAction[] {
  return (CONTROLS[checkpoint.kind] as (value: Checkpoint) => readonly ControlAction[])(checkpoint);
}
function neededBy(stageId: typeof STAGE_IDS[number]): Set<ControlAction> {
  return new Set([
    ...scenarios[stageId].steps.flatMap((step) => step.required.flatMap(controlsOf)),
    ...LOOK_TARGETS.map((target) => LOOKS[target]),
  ]);
}

const context = (calibration: ControllerCalibration | null): DeviceContext =>
  ({ source: 'gamepad', kind: 'gamepad', calibration, lamps: null, switches: null });

describe('a gamepad alone can finish every lesson (#141)', () => {
  let controller: InputController | undefined;
  afterEach(() => { controller?.dispose(); document.body.replaceChildren(); });

  it.each(STAGE_IDS)('lesson %i asks for nothing that only the keyboard has', (stageId) => {
    const pads = [null, ...(['xbox-series-x', '8bitdo-ultimate-2c'] as const).map((id) => calibrationForProfile(id, 'pad'))];
    const needed = neededBy(stageId);
    expect(needed.size).toBeGreaterThan(4);
    for (const calibration of pads) {
      const onKeyboard = [...needed].filter((action) => controlLabel(action, context(calibration)).keyboardOnly);
      expect(onKeyboard, calibration?.deviceId ?? 'not calibrated').toEqual([]);
    }
  });

  it('covers the lessons that ask for a confirmation', () => {
    expect(STAGE_IDS.filter((id) => neededBy(id).has('acknowledge'))).toEqual([2, 4, 5, 8, 9]);
  });

  it('the pad does what each label says', () => {
    const pad = { ...testGamepad(), id: 'pad', axes: [0, 0, 0, 0] };
    const target = document.createElement('div');
    document.body.append(target);
    controller = createInputController(target, () => [pad as unknown as Gamepad]);
    controller.selectSource('gamepad', 0);
    controller.setCalibration(calibrationForProfile('xbox-series-x', 'pad'));
    const press = (...pressed: number[]) => {
      pad.buttons.forEach((_, index) => {
        const down = pressed.includes(index);
        pad.buttons[index] = { value: Number(down), pressed: down, touched: down };
      });
      return controller!.poll();
    };
    press();
    const R3 = 11;
    const presses: readonly [ControlAction, readonly number[], readonly InputAction[]][] = [
      ['seatbelt', [R3, 14], [{ type: 'toggle-seatbelt' }]],
      ['hazard', [R3, 12], [{ type: 'toggle-hazard' }]],
      ['ignition', [R3, 15], [{ type: 'toggle-ignition' }]],
      ['acknowledge', [R3, 13], [{ type: 'acknowledge-step' }]],
      ['handbrake', [0], [{ type: 'toggle-parking-brake' }]],
      ['indicatorLeft', [4], [{ type: 'set-indicator', indicator: 'left' }]],
      ['indicatorRight', [5], [{ type: 'set-indicator', indicator: 'right' }]],
      ['gearShift', [13], [{ type: 'shift', move: 'down' }]],
    ];
    for (const [action, buttons, actions] of presses) {
      expect(press(...buttons).actions, action).toEqual(actions);
      press();
    }
    for (const [action, button, glance] of [['lookLeft', 2, 'left'], ['lookRight', 1, 'right'], ['lookBack', 3, 'back']] as const) {
      press(button);
      expect(controller.lookInput().glance, action).toBe(glance);
      press();
    }
    expect(press(7).frame.throttle).toBe(1);
    expect(press(6).frame.brake).toBe(1);
    press();
    pad.axes[0] = -1;
    expect(controller.poll().frame.steering).toBe(1);
    // Nothing a lesson can ask for is left out of the presses above.
    const tried = new Set<ControlAction>([...presses.map(([action]) => action),
      'lookLeft', 'lookRight', 'lookBack', 'throttle', 'brake', 'steer']);
    expect(STAGE_IDS.flatMap((id) => [...neededBy(id)]).filter((action) => !tried.has(action))).toEqual([]);
  });
});
