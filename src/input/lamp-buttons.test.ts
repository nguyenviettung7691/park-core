import { describe, expect, it } from 'vitest';
import { LAMP_PRESS_IDLE, claimedButtons, lampBinding, stepLampPress } from './lamp-buttons';
import { calibrationForProfile } from './profiles';

describe('lamp buttons', () => {
  it('claims the seatbelt, hazard and ignition buttons (#100)', () => {
    const cal = { ...calibrationForProfile('xbox-series-x', 'pad'),
      seatbeltButton: 20, hazardButton: 21, ignitionButton: 22 };
    for (const index of [20, 21, 22]) expect(claimedButtons(cal).has(index)).toBe(true);
    expect(claimedButtons(calibrationForProfile('xbox-series-x', 'pad')).has(20)).toBe(false);
  });
  it('tap under 0.5 s toggles the headlights on release', () => {
    let s = LAMP_PRESS_IDLE;
    expect(stepLampPress(s, true, 0, true).action).toBeNull();
    s = stepLampPress(s, true, 0, true).state;
    expect(stepLampPress(s, false, 0.3, true).action).toBe('toggle-headlights');
  });
  it('holding 0.5 s toggles the wipers once, at the threshold', () => {
    let s = stepLampPress(LAMP_PRESS_IDLE, true, 0, true).state;
    const r1 = stepLampPress(s, true, 0.49, true); expect(r1.action).toBeNull(); s = r1.state;
    const r2 = stepLampPress(s, true, 0.5, true); expect(r2.action).toBe('toggle-wipers'); s = r2.state;
    const r3 = stepLampPress(s, true, 2, true); expect(r3.action).toBeNull(); s = r3.state;
    expect(stepLampPress(s, false, 2.1, true).action).toBeNull();
  });
  it('a hold first seen on release past 0.5 s toggles the wipers', () => {
    const s = stepLampPress(LAMP_PRESS_IDLE, true, 0, true).state;
    expect(stepLampPress(s, false, 0.8, true).action).toBe('toggle-wipers');
  });
  it('without hold-for-wipers a press toggles the headlights immediately', () => {
    const r = stepLampPress(LAMP_PRESS_IDLE, true, 0, false);
    expect(r.action).toBe('toggle-headlights');
    expect(stepLampPress(r.state, true, 1, false).action).toBeNull();
    expect(stepLampPress(r.state, false, 1, false).action).toBeNull();
  });
  it('a blocked press stays inert until released', () => {
    const blocked = { downS: null, fired: false, blocked: true };
    const r = stepLampPress(blocked, true, 5, true);
    expect(r.action).toBeNull();
    expect(stepLampPress(r.state, true, 9, true).action).toBeNull();
    const released = stepLampPress(r.state, false, 9.1, true);
    expect(released.action).toBeNull();
    expect(released.state).toEqual(LAMP_PRESS_IDLE);
  });
  it('gamepad without lamp keys falls back to L3 with hold-for-wipers', () => {
    const { headlightsButton: _, ...cal } = calibrationForProfile('xbox-series-x', 'x');
    expect(lampBinding(cal, true, new Set()))
      .toEqual({ headlights: 10, wipers: null, holdForWipers: true });
  });
  it('fallback L3 is ignored when another binding claims it', () => {
    const { headlightsButton: _, ...cal } = calibrationForProfile('xbox-series-x', 'x');
    expect(lampBinding(cal, true, new Set([10])).headlights).toBeNull();
  });
  it('records with reverse/drive buttons get no lamp fallback', () => {
    expect(lampBinding(calibrationForProfile('logitech-g29', 'g'), true, new Set()).headlights).toBeNull();
  });
  it('non-standard pads get no lamp fallback', () => {
    const { headlightsButton: _, ...cal } = calibrationForProfile('xbox-series-x', 'x');
    expect(lampBinding(cal, false, new Set()).headlights).toBeNull();
  });
  it('a bound wiper button turns off hold-for-wipers', () => {
    const cal = { ...calibrationForProfile('xbox-series-x', 'x'), wipersButton: 3 };
    expect(lampBinding(cal, true, new Set())).toEqual({ headlights: 10, wipers: 3, holdForWipers: false });
  });
});
