// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { vi } from '../messages';
import { formatControls } from './control-text';
import { renderControlsFor, renderControlsGuide } from './controls-guide';

describe('controls guide', () => {
  it('keycaps the controls help', () => {
    const list = renderControlsGuide(vi.controlsHelp);
    expect(list.className).toBe('controls-guide-list');
    expect(list.textContent).toBe(formatControls(vi.controlsHelp));
    const caps = [...list.querySelectorAll('kbd.keycap')].map((kbd) => kbd.textContent);
    for (const key of ['W', 'S', 'A', 'D', 'Space', 'Q', 'E', 'F', 'M', 'Escape', '→', '↓', '←']) {
      expect(caps).toContain(key);
    }
    for (const key of ['B', 'H', 'I']) expect(caps).toContain(key);
    expect(vi.controlsHelp).toContain('{seatbelt}: dây an toàn; {hazard}: đèn khẩn cấp; {ignition}: khởi động/tắt động cơ');
    const accent = list.querySelectorAll('kbd.keycap--accent');
    expect(accent).toHaveLength(1);
    expect(accent[0]!.textContent).toBe('P→D');
    expect(caps).not.toContain('P');
  });

  it('controls guide renders quick-settings keys as keycaps', () => {
    expect(vi.controlsHelp).toContain(
      '{cameraView}: đổi góc nhìn; {camera360}: bật/tắt camera 360°; {reversingCamera}: bật/tắt camera lùi; {trajectory}: bật/tắt quỹ đạo; {sound}: tắt/bật âm thanh; {sensors}: bật/tắt cảm biến; {fullscreen}: bật/tắt toàn màn hình; {pause}: tạm dừng.',
    );
    const list = renderControlsGuide(vi.controlsHelp);
    const caps = [...list.querySelectorAll('kbd.keycap')].map((kbd) => kbd.textContent);
    for (const key of ['C', 'O', 'U', 'T', 'N']) {
      expect(caps).toContain(key);
    }
    // Letters inside Vietnamese words are not keycapped.
    const plain = renderControlsGuide('Ô tô: Cam; Cam 360° và Ôn.');
    expect(plain.querySelectorAll('kbd')).toHaveLength(0);
  });

  it('splits clauses into lines', () => {
    const items = renderControlsGuide(vi.controlsHelp).querySelectorAll('li');
    expect(items.length).toBeGreaterThan(8);
    expect(items[0]!.textContent!.startsWith('W: ga;')).toBe(true);
  });

  it('unknown text stays plain and textContent round-trips', () => {
    for (const text of ['Z: bay; . ; P', '', 'W']) {
      expect(renderControlsGuide(text).textContent).toBe(text);
    }
  });
});

it('each guide lists its own controls for confirming, the views and the mirrors (#141)', () => {
  const lines = (guide: HTMLElement) => [...guide.querySelectorAll('li')].map((li) => li.textContent!.trim());
  const caps = (guide: HTMLElement) => [...guide.querySelectorAll('kbd.keycap')].map((kbd) => kbd.textContent);
  for (const key of ['Escape', 'F', 'C', 'O', 'T', 'R', 'N', 'V']) expect(caps(renderControlsFor('keyboard')), key).toContain(key);
  const pad = renderControlsFor('gamepad');
  expect(lines(pad)).toEqual(expect.arrayContaining([
    'R3 + D-pad Xuống: xác nhận khi đã dừng hẳn (khi lái tự do: chọn ô để tập đỗ);', 'Menu + D-pad Lên: đổi góc nhìn;',
    'Menu + D-pad Phải: camera 360°;', 'Menu + D-pad Trái: quỹ đạo;', 'Menu + D-pad Xuống: cảm biến.',
  ]));
  for (const key of ['Escape', 'N', 'V']) expect(caps(pad), key).toContain(key);
  for (const key of ['F', 'C', 'O', 'T', 'R']) expect(caps(pad), key).not.toContain(key);
  // A wheel that has not been given these buttons still needs the keys.
  expect(lines(renderControlsFor('gamepad', 'wheel'))).toContain('F (bàn phím): xác nhận khi đã dừng hẳn (khi lái tự do: chọn ô để tập đỗ);');
  // Keyboard selects mirrors with M; the gamepad with Menu.
  expect([...renderControlsFor('keyboard').querySelectorAll('kbd.keycap')].map((kbd) => kbd.textContent)).toContain('M');
  expect([...renderControlsFor('gamepad').querySelectorAll('kbd.keycap')].map((kbd) => kbd.textContent)).toContain('Menu');
});

it('keyboard guide mentions mouse look', () => {
  expect(vi.controlsHelp).toMatch(/[Cc]huột: nhìn quanh/);
});

it('source switch picks the guide', () => {
  const keyboard = renderControlsFor('keyboard');
  expect(keyboard.matches('ul.controls-guide-list')).toBe(true);
  expect(keyboard.textContent).toBe(formatControls(vi.controlsHelp));
  const pad = renderControlsFor('gamepad', 'wheel');
  expect(pad.matches('.gamepad-guide')).toBe(true);
  expect(pad.querySelector('svg[data-controller-kind="wheel"]')).not.toBeNull();
  expect(renderControlsFor('gamepad').querySelector('svg[data-controller-kind="gamepad"]')).not.toBeNull();
});

it('keyboard guide lists the sensors and full-screen keys as keycaps', () => {
  const caps = [...renderControlsFor('keyboard').querySelectorAll('kbd.keycap')].map((kbd) => kbd.textContent);
  expect(caps).toContain('R');
  expect(caps).toContain('V');
});
