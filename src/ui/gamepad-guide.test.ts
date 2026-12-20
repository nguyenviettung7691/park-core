// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { ControllerCalibration } from '../contracts';
import { calibrationForProfile } from '../input/profiles';
import { vi } from '../messages';
import { formatControls } from './control-text';
import { controlsTemplate, guideContext } from './controls-lines';
import { guideKindFor, renderGamepadControls, renderGamepadGuide } from './gamepad-guide';

const chips = (root: HTMLElement) => [...root.querySelectorAll('kbd.keycap')].map((k) => k.textContent);
const padGuide = () => renderGamepadControls(controlsTemplate('gamepad'), guideContext('gamepad', 'gamepad'));

it('list text equals the formatted gamepad template', () => {
  expect(renderGamepadGuide('gamepad').querySelector('ul')!.textContent)
    .toBe(formatControls(controlsTemplate('gamepad'), guideContext('gamepad', 'gamepad')));
});

it('teaches the R3 chord and the keyboard keys for the switches (#100)', () => {
  const found = chips(padGuide());
  expect(found).toEqual(expect.arrayContaining(['R3', 'D-pad Trái', 'D-pad Lên', 'D-pad Phải', 'F']));
  for (const caption of [vi.wheelGuideCaption, vi.guideWheelExtras]) {
    expect(caption).toMatch(/dây an toàn/);
    expect(caption).toMatch(/đèn khẩn cấp/);
    expect(caption).toMatch(/khởi động/);
  }
});

it('keycaps the Xbox buttons', () => {
  const found = chips(padGuide());
  for (const token of ['LB', 'RB', 'X', 'Y', 'B', 'A', 'R3', 'LT', 'RT', 'View', 'Menu', 'D-pad']) {
    expect(found).toContain(token);
  }
});

it('wheel guide names the assigned buttons and R / D', () => {
  const calibration = { ...calibrationForProfile('logitech-g29', 'g29'), indicatorLeftButton: 3 };
  const ctx = { ...guideContext('gamepad', 'wheel'), calibration };
  const found = chips(renderGamepadControls(controlsTemplate('wheel'), ctx));
  expect(found).toContain('nút R / D');
  expect(found).toContain('nút 3');
});

it('arrows reach every gear and no on-screen gear buttons are mentioned', () => {
  for (const text of [vi.guideIntroGamepad, vi.tutorialGamepadCaption]) {
    expect(text).not.toMatch(/P \/ R \/ N \/ D|trên màn hình/);
  }
  expect(vi.guideIntroGamepad).toContain('giữ phanh và dùng phím mũi tên');
});

it('draws the requested kind with labels', () => {
  const guide = renderGamepadGuide('wheel');
  expect(guide.querySelector('svg[data-controller-kind="wheel"]')).not.toBeNull();
  expect(guide.querySelector('[data-guide-label]')).not.toBeNull();
  expect(guide.querySelector('figcaption')?.textContent).toBe(vi.wheelGuideCaption);
  expect(renderGamepadGuide('gamepad').querySelector('svg[data-controller-kind="gamepad"]')).not.toBeNull();
});

it('guide switch swaps the controller figure', () => {
  const guide = renderGamepadGuide('wheel');
  const kind = () => guide.querySelector('svg[data-controller-kind]')?.getAttribute('data-controller-kind');
  expect(kind()).toBe('wheel');
  guide.querySelector<HTMLButtonElement>('[data-guide-kind="gamepad"]')!.click();
  expect(kind()).toBe('gamepad');
  expect(guide.querySelector('[data-guide-kind="gamepad"]')!.getAttribute('aria-pressed')).toBe('true');
  expect(guide.querySelector('[data-guide-kind="wheel"]')!.getAttribute('aria-pressed')).toBe('false');
  expect(guide.querySelectorAll('svg[data-controller-kind]')).toHaveLength(1);
  expect(guide.querySelector('figcaption')?.textContent).toBe(vi.gamepadGuideCaption);
});

const calibration = (kind: 'axis' | 'button') => ({
  throttle: kind === 'axis'
    ? { kind: 'axis', index: 1, released: -1, pressed: 1 }
    : { kind: 'button', index: 7, released: 0, pressed: 1 },
}) as unknown as ControllerCalibration;

it('guideKindFor prefers the profile, then the throttle binding', () => {
  expect(guideKindFor('wheel', undefined)).toBe('wheel');
  expect(guideKindFor(undefined, calibration('axis'))).toBe('wheel');
  expect(guideKindFor(undefined, calibration('button'))).toBe('gamepad');
  expect(guideKindFor(undefined, undefined)).toBe('gamepad');
  expect(guideKindFor('gamepad', calibration('axis'))).toBe('gamepad');
});

it('caption follows the gamepad / wheel switch', () => {
  const guide = renderGamepadGuide('gamepad');
  const caption = () => guide.querySelector('figcaption')?.textContent;
  expect(caption()).toBe(vi.gamepadGuideCaption);
  guide.querySelector<HTMLButtonElement>('[data-guide-kind="wheel"]')!.click();
  expect(caption()).toBe(vi.wheelGuideCaption);
  guide.querySelector<HTMLButtonElement>('[data-guide-kind="gamepad"]')!.click();
  expect(caption()).toBe(vi.gamepadGuideCaption);
});

it('lists L3 for the headlights and holding it for the wipers', () => {
  const found = chips(padGuide());
  for (const token of ['L3', 'giữ L3']) expect(found).toContain(token);
});

it('the list follows the gamepad / wheel switch', () => {
  const guide = renderGamepadGuide('gamepad');
  expect(chips(guide)).toContain('LT');
  guide.querySelector<HTMLButtonElement>('[data-guide-kind="wheel"]')!.click();
  expect(chips(guide)).not.toContain('LT');
  expect(guide.querySelectorAll('ul.controls-guide-list')).toHaveLength(1);
});
