import type { Gear } from '../../contracts';
import type { DrivingEvent } from '../driving-events';
import {
  GEAR_PEAK_GAIN, HANDBRAKE_PEAK_GAIN, HAZARD_BUTTON_PEAK_GAIN, HEADLIGHT_PEAK_GAIN,
  SEATBELT_PEAK_GAIN, STALK_PEAK_GAIN,
} from '../mix';
import type { VoiceKit } from './core';

export type SwitchEvent =
  | Extract<DrivingEvent, { kind: 'gear' | 'parking-brake' | 'stalk' }>
  | (Extract<DrivingEvent, { on: boolean }> & { kind: 'headlights' | 'seatbelt' | 'hazard' });

const SWITCH_KINDS: ReadonlySet<DrivingEvent['kind']> = new Set([
  'gear', 'parking-brake', 'stalk', 'headlights', 'seatbelt', 'hazard',
]);

export function isSwitchEvent(event: DrivingEvent): event is SwitchEvent {
  return SWITCH_KINDS.has(event.kind);
}

const RATCHET_CLICKS = 5;
const RATCHET_CLICK_S = 0.012;
const RATCHET_SPACING_S = 0.025;
const RATCHET_START_HZ = 2800;
const RATCHET_END_HZ = 1800;
const HANDBRAKE_RELEASE_S = 0.09;
const HANDBRAKE_RELEASE_HZ = 220;
const HANDBRAKE_RELEASE_BODY_HZ = 80;

const HEADLIGHT_DURATION_S = 0.05;
const HEADLIGHT_ON_HZ = 1600;
const HEADLIGHT_OFF_HZ = 1100;
const HEADLIGHT_BODY_HZ = 140;

const GEAR_CLUNK_S = 0.08;
const GEAR_CLUNK_HZ = 260;
const GEAR_CLUNK_BODY_HZ = 90;
const GEAR_TICK_S = 0.01;
const GEAR_TICK_HZ = 2400;
/** D is the lightest gear; P and R seat with a heavier clunk (GEAR_PEAK_GAIN is their peak). */
const GEAR_D_SCALE = 1 / 1.5;
const GEAR_TICK_SCALE = 0.5;

const STALK_S = 0.01;
const STALK_HZ = 2200;

const BELT_SNAP_S = 0.015;
const BELT_SNAP_HZ = 3200;
const BELT_SNAP2_S = 0.012;
const BELT_SNAP2_HZ = 4200;
const BELT_SNAP2_DELAY_S = 0.04;
const BELT_RELEASE_S = 0.02;
const BELT_RELEASE_HZ = 2400;

const HAZARD_BUTTON_S = 0.015;
const HAZARD_BUTTON_HZ = 1800;

function handbrake(kit: VoiceKit, on: boolean) {
  if (!on) {
    kit.burst({
      durationS: HANDBRAKE_RELEASE_S, peak: HANDBRAKE_PEAK_GAIN * 0.8, filter: 'lowpass',
      cutoffHz: HANDBRAKE_RELEASE_HZ, bodyHz: HANDBRAKE_RELEASE_BODY_HZ,
    });
    return;
  }
  for (let i = 0; i < RATCHET_CLICKS; i += 1) {
    const t = i / (RATCHET_CLICKS - 1);
    kit.burst({
      durationS: RATCHET_CLICK_S, peak: HANDBRAKE_PEAK_GAIN, filter: 'highpass',
      cutoffHz: RATCHET_START_HZ + (RATCHET_END_HZ - RATCHET_START_HZ) * t,
      delayS: i * RATCHET_SPACING_S,
    });
  }
}

function gearShift(kit: VoiceKit, gear: Gear) {
  const heavy = gear === 'P' || gear === 'R';
  const peak = GEAR_PEAK_GAIN * (heavy ? 1 : GEAR_D_SCALE);
  kit.burst({
    durationS: GEAR_CLUNK_S, peak, filter: 'lowpass', cutoffHz: GEAR_CLUNK_HZ,
    bodyHz: GEAR_CLUNK_BODY_HZ,
  });
  kit.burst({
    durationS: GEAR_TICK_S, peak: peak * GEAR_TICK_SCALE, filter: 'highpass',
    cutoffHz: GEAR_TICK_HZ,
  });
}

export function playSwitch(kit: VoiceKit, event: SwitchEvent, gear: Gear): void {
  switch (event.kind) {
    case 'parking-brake':
      handbrake(kit, event.on);
      break;
    case 'headlights':
      kit.burst({
        durationS: HEADLIGHT_DURATION_S, peak: HEADLIGHT_PEAK_GAIN, filter: 'bandpass',
        cutoffHz: event.on ? HEADLIGHT_ON_HZ : HEADLIGHT_OFF_HZ, bodyHz: HEADLIGHT_BODY_HZ,
      });
      break;
    case 'gear':
      gearShift(kit, gear);
      break;
    case 'stalk':
      kit.burst({
        durationS: STALK_S, peak: STALK_PEAK_GAIN, filter: 'highpass', cutoffHz: STALK_HZ,
      });
      break;
    case 'seatbelt':
      if (event.on) {
        kit.burst({
          durationS: BELT_SNAP_S, peak: SEATBELT_PEAK_GAIN, filter: 'bandpass',
          cutoffHz: BELT_SNAP_HZ,
        });
        kit.burst({
          durationS: BELT_SNAP2_S, peak: SEATBELT_PEAK_GAIN, filter: 'bandpass',
          cutoffHz: BELT_SNAP2_HZ, delayS: BELT_SNAP2_DELAY_S,
        });
      } else {
        kit.burst({
          durationS: BELT_RELEASE_S, peak: SEATBELT_PEAK_GAIN * 0.7, filter: 'bandpass',
          cutoffHz: BELT_RELEASE_HZ,
        });
      }
      break;
    case 'hazard':
      kit.burst({
        durationS: HAZARD_BUTTON_S, peak: HAZARD_BUTTON_PEAK_GAIN, filter: 'bandpass',
        cutoffHz: HAZARD_BUTTON_HZ,
      });
      break;
  }
}
