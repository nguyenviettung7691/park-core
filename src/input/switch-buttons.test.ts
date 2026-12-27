import { describe, expect, it } from 'vitest';
import { claimedButtons } from './lamp-buttons';
import { calibrationForProfile } from './profiles';
import {
  CHORD_DIRECTIONS, CHORD_MODIFIER_BUTTON, switchBinding, VIEW_DIRECTIONS, VIEW_MODIFIER_BUTTON,
} from './switch-buttons';

const xbox = () => calibrationForProfile('xbox-series-x', 'pad');
const bind = (cal: ReturnType<typeof xbox>, standard = true) =>
  switchBinding(cal, standard, claimedButtons(cal));

describe('the view chord (#141)', () => {
  it('needs a standard pad without R/D and an unclaimed D-pad', () => {
    expect(bind(calibrationForProfile('logitech-g29', 'wheel'))).toMatchObject({ viewChord: false });
    expect(bind(xbox(), false)).toMatchObject({ viewChord: false });
    expect(bind({ ...xbox(), pauseButton: 12 })).toMatchObject({ viewChord: false });
  });

  it('Menu may select mirrors or be free, but not serve another control', () => {
    const { mirrorButton: _freed, ...rest } = xbox();
    expect(bind(rest)).toMatchObject({ viewChord: true });
    expect(bind({ ...rest, mirrorButton: 20 })).toMatchObject({ viewChord: true });
    expect(bind({ ...rest, wipersButton: 9 })).toMatchObject({ chord: true, viewChord: false });
  });

  it('stays when R3 is taken', () => {
    const { recenterButton: _freed, ...rest } = xbox();
    expect(bind({ ...rest, wipersButton: 11 })).toMatchObject({ chord: false, viewChord: true });
  });
});

describe('switch buttons (#100)', () => {
  it('the chord is R3 plus Left, Up, Right and Down', () => {
    expect(CHORD_MODIFIER_BUTTON).toBe(11);
    expect(CHORD_DIRECTIONS).toEqual({ 14: 'seatbelt', 12: 'hazard', 15: 'ignition', 13: 'acknowledge' });
  });

  it('the view chord is Menu plus every direction (#141)', () => {
    expect(VIEW_MODIFIER_BUTTON).toBe(9);
    expect(VIEW_DIRECTIONS).toEqual({ 12: 'cameraView', 15: 'camera360', 14: 'trajectory', 13: 'sensors' });
  });

  it('a standard Xbox pad uses the chord for every switch', () => {
    expect(bind(xbox())).toEqual({
      seatbelt: null, hazard: null, ignition: null, acknowledge: null,
      cameraView: null, camera360: null, reversingCamera: null, trajectory: null, sensors: null,
      chord: true, viewChord: true, reversingChord: true,
    });
  });

  it('calibrated buttons are returned as their indices and the chord stays for the rest', () => {
    const { lookBackButton: _freed, ...rest } = xbox();
    expect(bind({ ...rest, seatbeltButton: 3, ignitionButton: 20 }))
      .toMatchObject({ seatbelt: 3, hazard: null, ignition: 20, chord: true });
    expect(bind({ ...rest, acknowledgeButton: 3, cameraViewButton: 20, camera360Button: 21, trajectoryButton: 22, sensorsButton: 23 }))
      .toMatchObject({ acknowledge: 3, cameraView: 20, camera360: 21, trajectory: 22, sensors: 23, chord: true, viewChord: true });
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

  it('Menu + Y needs the Menu combinations, and Y free or looking back (#164)', () => {
    expect(bind(xbox())).toMatchObject({ reversingChord: true });
    const { lookBackButton: _freed, ...rest } = xbox();
    expect(bind(rest)).toMatchObject({ reversingChord: true });
    expect(bind({ ...rest, wipersButton: 3 })).toMatchObject({ viewChord: true, reversingChord: false });
    const { mirrorButton: _mirror, ...noMenu } = xbox();
    expect(bind({ ...noMenu, wipersButton: 9 })).toMatchObject({ viewChord: false, reversingChord: false });
    expect(bind({ ...xbox(), reversingCameraButton: 20 })).toMatchObject({ reversingCamera: 20 });
    expect(bind(calibrationForProfile('logitech-g29', 'wheel'))).toMatchObject({ reversingCamera: null, reversingChord: false });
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
