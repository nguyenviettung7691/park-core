import { describe, expect, it } from 'vitest';
import { claimedButtons } from './lamp-buttons';
import { calibrationForProfile } from './profiles';
import { CHORD_DIRECTIONS, CHORD_MODIFIER_BUTTON, switchBinding } from './switch-buttons';

const xbox = () => calibrationForProfile('xbox-series-x', 'pad');
const bind = (cal: ReturnType<typeof xbox>, standard = true) =>
  switchBinding(cal, standard, claimedButtons(cal));

describe('switch buttons (#100)', () => {
  it('the chord is R3 plus Left, Up and Right', () => {
    expect(CHORD_MODIFIER_BUTTON).toBe(11);
    expect(CHORD_DIRECTIONS).toEqual({ 14: 'seatbelt', 12: 'hazard', 15: 'ignition' });
  });

  it('a standard Xbox pad uses the chord for every switch', () => {
    expect(bind(xbox())).toEqual({ seatbelt: null, hazard: null, ignition: null, chord: true });
  });

  it('calibrated buttons are returned as their indices and the chord stays for the rest', () => {
    const { lookBackButton: _freed, ...rest } = xbox();
    expect(bind({ ...rest, seatbeltButton: 3, ignitionButton: 20 }))
      .toEqual({ seatbelt: 3, hazard: null, ignition: 20, chord: true });
  });

  it('no chord on a wheel (R/D bound), a non-standard mapping, or a claimed D-pad', () => {
    expect(bind(calibrationForProfile('logitech-g29', 'wheel'))).toMatchObject({ chord: false });
    expect(bind(xbox(), false)).toMatchObject({ chord: false });
    expect(bind({ ...xbox(), pauseButton: 12 })).toMatchObject({ chord: false });
    for (const index of [12, 13, 14, 15]) {
      const { mirrorButton: _freed, ...rest } = xbox();
      expect(bind({ ...rest, mirrorButton: index }), `D-pad ${index}`).toMatchObject({ chord: false });
    }
  });

  it('R3 may be claimed by recenter but not by another control', () => {
    expect(bind(xbox())).toMatchObject({ chord: true });
    const { recenterButton: _freed, ...rest } = xbox();
    expect(bind(rest)).toMatchObject({ chord: true });
    expect(bind({ ...rest, recenterButton: 3 })).toMatchObject({ chord: true });
    const { pauseButton: _pause, ...others } = rest;
    expect(bind({ ...others, pauseButton: 11 })).toMatchObject({ chord: false });
  });
});
