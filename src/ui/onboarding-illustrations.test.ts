// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { vi } from '../messages';
import { createLessonIllustration } from './lesson-illustrations';
import {
  createGamepadIllustration, createGoalIllustration, createKeyboardIllustration, createReadyIllustration,
  createWheelIllustration,
} from './onboarding-illustrations';

afterEach(() => document.body.replaceChildren());

it('goal diagram shows the three completion conditions', () => {
  const svg = createGoalIllustration();
  expect(svg.getAttribute('role')).toBe('img');
  expect(svg.getAttribute('aria-label')).toBe(vi.goalDiagram);
  for (const text of [vi.tutorialGoalInside, vi.tutorialGoalStopP, vi.tutorialGoalBrake]) {
    expect(svg.textContent).toContain(text);
  }
});

it('keyboard map uses the real bindings', () => {
  const svg = createKeyboardIllustration();
  expect(svg.getAttribute('aria-label')).toBe(vi.tutorialKeyboardStage);
  for (const text of ['Xi-nhan', 'Xác nhận', 'Gương', 'Phanh tay', 'không phải lùi', '→ ↓ ↓ ↓ ←']) {
    expect(svg.textContent).toContain(text);
  }
  expect(svg.textContent).not.toMatch(/Camera|Góc nhìn/);
});

it('gear gate is a comb: four notches in one column left of a single channel', () => {
  const svg = createKeyboardIllustration();
  const gate = svg.querySelector('[data-gate]')!;
  const notches = [...gate.querySelectorAll('circle[data-notch]')];
  expect(notches.map((node) => node.getAttribute('data-notch'))).toEqual(['P', 'R', 'N', 'D']);
  const xs = new Set(notches.map((node) => node.getAttribute('cx')));
  expect(xs.size).toBe(1);
  const ys = notches.map((node) => Number(node.getAttribute('cy')));
  expect(ys).toEqual([...ys].sort((a, b) => a - b));
  const channel = gate.querySelector('[data-channel]')!;
  expect(Number(channel.getAttribute('x1'))).toBe(Number(channel.getAttribute('x2')));
  expect(Number(channel.getAttribute('x1'))).toBeGreaterThan(Number([...xs][0]));
  expect(gate.querySelectorAll('[data-stub]')).toHaveLength(4);
});

it('createWheelIllustration keeps the wheel card', () => {
  const svg = createWheelIllustration();
  expect(svg.getAttribute('aria-label')).toBe(vi.tutorialWheelArt);
  expect(svg.textContent).toContain('VÔ LĂNG');
  expect(svg.textContent).toContain('Nút 0: Phanh tay');
  expect(svg.textContent).toContain('VÔ LĂNG · NÚT SỐ R / D');
  expect(svg.textContent).toContain('R / D: Gạt số');
  // Wheels shift with R / D buttons; the D-pad never shifts on a wheel.
  expect(svg.textContent).not.toContain('D-pad');
  for (const text of ['Phanh tay', 'Xi-nhan', 'Xác nhận']) expect(svg.textContent).toContain(text);
  const labels = [...svg.querySelectorAll('text')].map((node) => node.textContent);
  // The keyboard fallback is the arrow keys; P/R/N/D keycaps would teach wrong keys (N mutes, D steers).
  for (const arrow of ['←', '↑', '↓', '→']) expect(labels).toContain(arrow);
  for (const letter of ['P', 'N']) expect(labels).not.toContain(letter);
  expect(svg.textContent).toContain('[ESC] Tạm dừng');
  expect(svg.textContent).not.toMatch(/Camera|Góc nhìn/);
});

it('createGamepadIllustration draws the Xbox pad', () => {
  const svg = createGamepadIllustration();
  expect(svg.getAttribute('aria-label')).toBe(vi.tutorialGamepadArt);
  for (const label of [
    'TAY CẦM · BỐ CỤC XBOX', 'LB / RB: Xi-nhan', 'X / Y / B: Liếc trái / sau / phải', 'R3: Về giữa',
    'View: Tạm dừng', 'Menu: Gương (D-pad chỉnh)', 'A: Phanh tay', 'LT: Phanh · RT: Ga', 'L3: Đèn pha · giữ: Gạt mưa',
    'R3 + D-pad ↓: Xác nhận',
  ]) expect(svg.textContent).toContain(label);
  expect(svg.textContent).not.toContain('VÔ LĂNG');
});

it('ready diagram promises no timer', () => {
  const svg = createReadyIllustration();
  expect(svg.getAttribute('aria-label')).toBe(vi.tutorialReadyStage);
  for (const text of [vi.tutorialReadyStarts, vi.tutorialPauseTitle, 'ESC']) expect(svg.textContent).toContain(text);
  expect(svg.textContent).not.toMatch(/00:00|Đồng hồ|CHỜ LỆNH/);
});

it('ids do not collide with each other or the lesson illustration', () => {
  document.body.append(createGoalIllustration(), createKeyboardIllustration(), createGamepadIllustration(),
    createWheelIllustration(), createReadyIllustration(), createLessonIllustration(1, 'sedan'));
  const ids = [...document.querySelectorAll('[id]')].map((node) => node.id);
  expect(new Set(ids).size).toBe(ids.length);
});
