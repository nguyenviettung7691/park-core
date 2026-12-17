// @vitest-environment jsdom
import { expect, it } from 'vitest';
import type { ControllerCalibration } from '../contracts';
import { vi } from '../messages';
import { guideKindFor, renderGamepadControls, renderGamepadGuide } from './gamepad-guide';

const chips = (root: HTMLElement) => [...root.querySelectorAll('kbd.keycap')].map((k) => k.textContent);
const count = (text: string, token: string) => text.split(token).length - 1;

it('list text equals gamepadControls', () => {
  expect(renderGamepadGuide('gamepad').querySelector('ul')!.textContent).toBe(vi.gamepadControls);
});

it('teaches the R3 chord, the calibrated buttons and the keyboard keys for the switches (#100)', () => {
  expect(vi.gamepadControls).toContain('Giữ R3 rồi bấm D-pad Trái / Lên / Phải');
  expect(vi.gamepadControls).toContain('dây an toàn / đèn khẩn cấp / khởi động hoặc tắt động cơ');
  expect(vi.gamepadControls).toContain('B: dây an toàn; H: đèn khẩn cấp; I: khởi động/tắt động cơ');
  expect(chips(renderGamepadControls())).toEqual(expect.arrayContaining(['R3', 'B', 'H', 'I']));
  for (const caption of [vi.wheelGuideCaption, vi.gamepadGuideCaption, vi.guideWheelExtras]) {
    expect(caption).toMatch(/dây an toàn/);
    expect(caption).toMatch(/đèn khẩn cấp/);
    expect(caption).toMatch(/khởi động/);
  }
  expect(vi.gamepadGuideCaption).toContain('R3');
});

it('keycaps the Xbox tokens', () => {
  const found = chips(renderGamepadControls());
  for (const token of ['LB / RB', 'X / Y / B', 'A', 'R3', 'LT', 'RT', 'View', 'Menu', 'D-pad']) {
    expect(found).toContain(token);
  }
});

it('chips the control tokens', () => {
  const found = chips(renderGamepadGuide('gamepad'));
  for (const token of ['D-pad', 'R / D', 'F']) {
    expect(found).toContain(token);
  }
  expect(found.filter((t) => t === 'R / D')).toHaveLength(count(vi.gamepadControls, 'R / D'));
});

it('no longer points at on-screen gear buttons; arrows reach every gear', () => {
  for (const text of [vi.gamepadControls, vi.tutorialGamepadCaption]) {
    expect(text).not.toMatch(/P \/ R \/ N \/ D|trên màn hình/);
  }
  expect(vi.gamepadControls).toContain('giữ phanh và dùng phím mũi tên');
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

it('lists L3 for the headlights and the L / K keys', () => {
  expect(vi.gamepadControls).toContain('L3: bật/tắt đèn pha (giữ L3: gạt mưa)');
  expect(vi.gamepadControls).toContain('L: đèn pha; K: gạt mưa');
  const found = chips(renderGamepadControls());
  for (const token of ['L3', 'L', 'K']) expect(found).toContain(token);
});
