// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { calibrationForProfile } from '../input/profiles';
import { controlTokens } from './control-text';
import { renderControlsFor } from './controls-guide';
import { controlsTemplate, guideContext } from './controls-lines';
import { renderGamepadControls } from './gamepad-guide';

const caps = (root: HTMLElement) => [...root.querySelectorAll('kbd.keycap')].map((k) => k.textContent);

it('every device template uses only known actions and covers the switches', () => {
  for (const device of ['keyboard', 'gamepad', 'wheel'] as const) {
    const tokens = controlTokens(controlsTemplate(device));
    for (const action of ['seatbelt', 'hazard', 'ignition', 'mirror', 'pause', 'handbrake', 'acknowledge',
      'cameraView', 'camera360', 'reversingCamera', 'trajectory', 'sensors']) {
      expect(tokens, `${device} ${action}`).toContain(action);
    }
  }
});

it('each device guide names its own controls', () => {
  expect(caps(renderControlsFor('keyboard'))).toEqual(expect.arrayContaining(['B', 'H', 'I', 'W', 'S', 'A', 'D', 'P→D']));
  expect(caps(renderControlsFor('gamepad', 'gamepad'))).toEqual(expect.arrayContaining(['R3', 'LT', 'RT', 'A']));
  const calibration = { ...calibrationForProfile('logitech-g29', 'g29'), seatbeltButton: 12 };
  const wheel = renderGamepadControls(controlsTemplate('wheel'), { ...guideContext('gamepad', 'wheel'), calibration });
  expect(caps(wheel)).toContain('nút 12');
});
