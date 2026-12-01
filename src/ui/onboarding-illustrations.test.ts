// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';
import { vi } from '../messages';
import { createParkingIllustration } from './illustrations';
import {
  createGamepadIllustration, createGoalIllustration, createKeyboardIllustration, createReadyIllustration,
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

it('gamepad map uses the real bindings', () => {
  const svg = createGamepadIllustration();
  expect(svg.getAttribute('aria-label')).toBe(vi.tutorialGamepadStage);
  for (const text of ['D-pad', 'Phanh tay', 'Xi-nhan', 'Xác nhận']) expect(svg.textContent).toContain(text);
  const gears = [...svg.querySelectorAll('text')].map((node) => node.textContent);
  for (const gear of ['P', 'R', 'N', 'D']) expect(gears).toContain(gear);
  expect(svg.textContent).not.toMatch(/Camera|Góc nhìn/);
});

it('ready diagram promises no timer', () => {
  const svg = createReadyIllustration();
  expect(svg.getAttribute('aria-label')).toBe(vi.tutorialReadyStage);
  for (const text of [vi.tutorialReadyStarts, vi.tutorialPauseTitle, 'ESC']) expect(svg.textContent).toContain(text);
  expect(svg.textContent).not.toMatch(/00:00|Đồng hồ|CHỜ LỆNH/);
});

it('ids do not collide with each other or the lesson illustration', () => {
  document.body.append(createGoalIllustration(), createKeyboardIllustration(), createGamepadIllustration(),
    createReadyIllustration(), createParkingIllustration(1));
  const ids = [...document.querySelectorAll('[id]')].map((node) => node.id);
  expect(new Set(ids).size).toBe(ids.length);
});
