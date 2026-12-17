import { describe, expect, it } from 'vitest';
import type { LessonRuntime, VehicleTelemetry } from '../contracts';
import { vi as messages } from '../messages';
import { checkpointLabel, lessonChecklist } from './checklist';
import { scenarios } from './scenarios';

function runtime(overrides: Partial<LessonRuntime> = {}): LessonRuntime {
  return {
    stageId: 2,
    stepIndex: 0,
    stepDwellS: 0,
    parkingDwellS: 0,
    acknowledgedStepIds: [],
    ...overrides,
  };
}

function telemetry(overrides: Partial<VehicleTelemetry> = {}): VehicleTelemetry {
  return {
    simulationTimeS: 1,
    vehicleId: 'sedan',
    pose: { positionM: [0, 0.52, 0], rotation: [0, 0, 0, 1] },
    headingRad: 0,
    signedSpeedMps: 0,
    totalSpeedMps: 0,
    angularSpeedRadps: 0,
    steeringWheelRad: 0,
    frontWheelAnglesRad: [0, 0],
    gear: 'P',
    parkingBrake: true,
    headlights: false,
    wipers: false, ignition: true, seatbelt: false, hazard: false,
    indicator: 'off',
    brake: 1,
    ...overrides,
  };
}

describe('lesson checklist', () => {
  it('marks steps done, current and upcoming', () => {
    const list = lessonChecklist(scenarios[2], runtime({ stepIndex: 2 }), telemetry());
    expect(list.map((s) => s.state)).toEqual(['done', 'done', 'current', 'upcoming']);
    expect(list.map((s) => s.items.length)).toEqual([0, 0, 2, 0]);
    expect(list[2].titleKey).toBe('stepTitleSelectReverse');
    expect(list[2].instructionKey).toBe('lessonConfirmSurroundings');
  });

  it('ticks each requirement of the current step live', () => {
    const items = lessonChecklist(scenarios[2], runtime({ stepIndex: 2 }),
      telemetry({ gear: 'R', parkingBrake: true }))[2].items;
    expect(items).toEqual([
      { labelKey: 'checkItemGearR', done: true },
      { labelKey: 'checkItemBrakeOff', done: false },
    ]);
  });

  it('labels seatbelt, hazard and ignition requirements for both values and ticks them live', () => {
    expect([
      checkpointLabel({ kind: 'seatbelt', buckled: true }), checkpointLabel({ kind: 'seatbelt', buckled: false }),
      checkpointLabel({ kind: 'hazard', on: true }), checkpointLabel({ kind: 'hazard', on: false }),
      checkpointLabel({ kind: 'ignition', on: true }), checkpointLabel({ kind: 'ignition', on: false }),
    ]).toEqual(['checkItemSeatbeltOn', 'checkItemSeatbeltOff', 'checkItemHazardOn', 'checkItemHazardOff',
      'checkItemIgnitionOn', 'checkItemIgnitionOff']);
    const definition = { ...scenarios[2], steps: [{ ...scenarios[2].steps[0],
      required: [{ kind: 'seatbelt', buckled: true }, { kind: 'ignition', on: false }] as const }] };
    const items = (car: Partial<VehicleTelemetry>) =>
      lessonChecklist(definition, runtime({ stepIndex: 0 }), telemetry(car))[0].items;
    expect(items({ seatbelt: false, ignition: true })).toEqual([
      { labelKey: 'checkItemSeatbeltOn', done: false }, { labelKey: 'checkItemIgnitionOff', done: false }]);
    expect(items({ seatbelt: true, ignition: false })).toEqual([
      { labelKey: 'checkItemSeatbeltOn', done: true }, { labelKey: 'checkItemIgnitionOff', done: true }]);
  });

  it('stopped ticks on speed alone', () => {
    const items = lessonChecklist(scenarios[2], runtime({ stepIndex: 1, stepDwellS: 0 }),
      telemetry({ totalSpeedMps: 0 }))[1].items;
    expect(items[0]).toEqual({ labelKey: 'checkItemStopped', done: true });
    const moving = lessonChecklist(scenarios[2], runtime({ stepIndex: 1 }),
      telemetry({ totalSpeedMps: 2 }))[1].items;
    expect(moving[0].done).toBe(false);
  });

  it('acknowledgement reads the runtime even without telemetry', () => {
    const items = lessonChecklist(scenarios[2],
      runtime({ stepIndex: 1, acknowledgedStepIds: ['stop-and-check'] }), null)[1].items;
    expect(items.map((i) => i.done)).toEqual([false, true]);
  });

  it('all steps done after the last step', () => {
    const list = lessonChecklist(scenarios[1],
      runtime({ stageId: 1, stepIndex: scenarios[1].steps.length }), telemetry());
    expect(list.every((s) => s.state === 'done' && s.items.length === 0)).toBe(true);
  });

  it('labels regions by id', () => {
    expect(checkpointLabel({ kind: 'region', regionId: 'setup' })).toBe('checkItemRegionSetup');
    expect(checkpointLabel({ kind: 'region', regionId: 'target' })).toBe('checkItemRegionTarget');
    expect(checkpointLabel({ kind: 'region', regionId: 'lane' })).toBe('checkItemRegionOther');
  });

  it('every checkpoint used by a scenario has a non-empty label', () => {
    for (const scenario of Object.values(scenarios)) {
      for (const step of scenario.steps) {
        for (const checkpoint of step.required) {
          expect(messages[checkpointLabel(checkpoint)], step.id).toBeTruthy();
        }
      }
    }
  });
});
