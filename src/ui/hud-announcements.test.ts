// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LessonRuntime, StageId, VehicleTelemetry } from '../contracts';
import { vi as messages } from '../messages';
import { scenarios } from '../lessons/scenarios';
import { NO_BAY_PRACTICE, type BayPracticeView, type MarkedBayView } from '../bay-practice';
import type { SteeringCue } from '../lessons/steering-cues';
import { DEFAULT_DEVICE_CONTEXT, formatControls, setDeviceContext } from './control-text';
import { mountHud } from './hud';

afterEach(() => {
  setDeviceContext(DEFAULT_DEVICE_CONTEXT);
  document.body.replaceChildren();
});

const LIVE = '[aria-live="polite"], [aria-live="assertive"], [role="status"]:not([aria-live="off"])';

function spokenText(node: Node): string {
  if (node instanceof Text) return node.data;
  if (node instanceof HTMLElement && (node.hidden || node.getAttribute('aria-hidden') === 'true')) return '';
  return [...node.childNodes].map(spokenText).join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * What a screen reader is given, as ARIA describes it. New content inside a live region is read with the nearest
 * region around it, whole, because `role="status"` is atomic. A live region put into the page with text in it is
 * read too, also when it was only taken out and put back.
 */
function screenReader(root: HTMLElement) {
  const observer = new MutationObserver(() => undefined);
  observer.observe(root, { subtree: true, childList: true, characterData: true });
  return {
    /** Everything read since the last call. */
    heard(): string[] {
      const regions = new Set<Element>();
      for (const { type, target, addedNodes } of observer.takeRecords()) {
        const around = (target instanceof Element ? target : target.parentElement)?.closest(LIVE);
        if (around && (type === 'characterData' || addedNodes.length)) regions.add(around);
        for (const node of addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches(LIVE)) regions.add(node);
          node.querySelectorAll(LIVE).forEach((region) => regions.add(region));
        }
      }
      return [...regions].filter((region) => root.contains(region) && !region.closest('[hidden]'))
        .map(spokenText).filter(Boolean);
    },
  };
}

const telemetry = (overrides: Partial<VehicleTelemetry> = {}): VehicleTelemetry => ({
  simulationTimeS: 1, vehicleId: 'sedan',
  pose: { positionM: [0, 0.52, 0], rotation: [0, 0, 0, 1] },
  headingRad: 0, signedSpeedMps: 0, totalSpeedMps: 0, angularSpeedRadps: 0,
  steeringWheelRad: 0, frontWheelAnglesRad: [0, 0], gear: 'P', parkingBrake: true, headlights: false, wipers: false,
  ignition: true, seatbelt: false, hazard: false, indicator: 'off', brake: 1,
  ...overrides,
});

const CUE: SteeringCue = { action: 'full-right', go: null, watch: 'angle-kerb' };

/** A drive as the app runs it: a step change, its cue, then the car's state, up to 50 ms later. */
function drive(stageId: StageId, stepIndex: number, car: Partial<VehicleTelemetry> = {}, cue: SteeringCue | null = null) {
  const root = document.createElement('div');
  document.body.append(root);
  const hud = mountHud(root, vi.fn());
  const reader = screenReader(root);
  const at = (index: number): LessonRuntime =>
    ({ stageId, stepIndex: index, stepDwellS: 0, parkingDwellS: 0, acknowledgedStepIds: [] });
  const show = (state: Partial<VehicleTelemetry>) => {
    hud.update(telemetry(state), 'keyboard');
    return reader.heard();
  };
  const toStep = (index: number, state: Partial<VehicleTelemetry>, nextCue: SteeringCue | null = null) => {
    hud.updateLesson(at(index));
    hud.updateSteeringCue(nextCue);
    return show(state);
  };
  hud.setSession('running');
  return { hud, reader, show, toStep, first: toStep(stepIndex, car, cue) };
}

const met = (label: string) => `${formatControls(label)}: ${messages.checklistStateDone}`;

describe('what the lesson card says to a screen reader (#175)', () => {
  it('reads only the requirement that was met', () => {
    const { show } = drive(1, 1);
    expect(show({ parkingBrake: false })).toEqual([met(messages.checkItemBrakeOff)]);
    expect(show({ parkingBrake: false, gear: 'D' })).toEqual([met(messages.checkItemGearD)]);
    expect(show({ parkingBrake: false, gear: 'D', simulationTimeS: 2 })).toEqual([]);
  });

  it('reads only the new step and what it asks', () => {
    const { first, toStep } = drive(2, 0);
    expect(first).toEqual([`${messages.stepTitleApproachStart}. ${formatControls(messages.lessonSurveySpace)}`]);
    expect(toStep(1, { totalSpeedMps: 1 })).toEqual([
      `${messages.stepTitleStopAndCheck}. ${messages.lessonStopBeforeReverse} ${formatControls(messages.acknowledgeHint)}`,
    ]);
    expect(toStep(2, {})).toEqual([`${messages.stepTitleSelectReverse}. ${messages.lessonConfirmSurroundings}`]);
  });

  it('does not read what was already met when the step began', () => {
    const { show } = drive(1, 1, { parkingBrake: false });
    expect(show({ parkingBrake: false, simulationTimeS: 2 })).toEqual([]);
    expect(show({ parkingBrake: false, gear: 'D' })).toEqual([met(messages.checkItemGearD)]);
  });

  it('reads a value that flickers near its limit once', () => {
    const { show } = drive(2, 1, { totalSpeedMps: 1 });
    const heard = [0.09, 0.11, 0.09, 0.12, 0.08, 0.11, 0.05, 0].flatMap((totalSpeedMps) => show({ totalSpeedMps }));
    expect(heard).toEqual([met(messages.checkItemStopped)]);
  });

  it('reads only the step titles in lesson 9', () => {
    const { first, show, toStep } = drive(9, 0);
    const heard = [
      ...first, ...show({ seatbelt: true }), ...show({}), ...show({ seatbelt: true }),
      ...toStep(1, { seatbelt: true }), ...show({ seatbelt: true, hazard: true }),
      ...toStep(2, { hazard: true }), ...show({ hazard: true, gear: 'R', parkingBrake: false }), ...show({ hazard: false }),
      ...toStep(3, {}), ...show({}),
    ];
    expect(heard).toEqual(scenarios[9].steps.map((step) => messages[step.titleKey]));
  });

  it('reads the last requirement when it completes the last step', () => {
    const { toStep, show } = drive(1, 2, { gear: 'P', parkingBrake: true });
    show({ parkingBrake: true, pose: { positionM: [0, 0.52, -5], rotation: [0, 0, 0, 1] } });
    // The hint that says how to start the engine again has a live region of its own.
    expect(toStep(3, { ignition: false }).filter((text) => text !== formatControls(messages.engineOffHint)))
      .toEqual([met(messages.checkItemIgnitionOff)]);
    expect(show({ ignition: false })).toEqual([]);
  });

  it('reads a steering cue and a parking message once, whatever is ticked after them', () => {
    const { hud, reader, show } = drive(4, 3, { gear: 'R', parkingBrake: false });
    hud.updateSteeringCue(CUE);
    expect(reader.heard()).toEqual([`${messages.cueFullRight} ${messages.cueWatchAngleKerb}`]);
    hud.updateParkingHints(['kerb-far']);
    expect(reader.heard()).toEqual([messages.parkingKerbFar]);
    expect(show({ gear: 'P', parkingBrake: false })).toEqual([met(messages.checkItemGearP)]);
    expect(show({ gear: 'R', parkingBrake: false })).toEqual([]);
  });

  it('leaves out the instruction that a steering cue takes the place of', () => {
    const { toStep } = drive(1, 1, { gear: 'D' });
    const heard = toStep(2, { gear: 'D', parkingBrake: false }, CUE);
    expect(heard).toHaveLength(2);
    expect(heard).toContain(`${messages.cueFullRight} ${messages.cueWatchAngleKerb}`);
    expect(heard).toContain(`${messages.stepTitleEnterAndSecure}. ${[messages.checkItemRegionTarget, messages.checkItemGearP,
      messages.checkItemBrakeOn, formatControls(messages.checkItemIgnitionOff)].join(', ')}`);
  });

  it('repeats nothing after a pause', () => {
    const { hud, reader, show } = drive(1, 1, { parkingBrake: true });
    show({ parkingBrake: false });
    hud.update(null, 'keyboard');
    hud.setSession('paused');
    expect(reader.heard()).toEqual([]);
    hud.setSession('running');
    expect(show({ parkingBrake: false })).toEqual([]);
    expect(show({ parkingBrake: false, gear: 'D' })).toEqual([met(messages.checkItemGearD)]);
  });

  it('reads nothing again when another control device is used', () => {
    const { reader, show } = drive(1, 0);
    setDeviceContext({ ...DEFAULT_DEVICE_CONTEXT, source: 'gamepad', kind: 'gamepad' });
    expect(reader.heard()).toEqual([]);
    expect(show({})).toEqual([]);
  });

  it('reads the first step again in a new attempt', () => {
    const { hud, first, reader, toStep } = drive(1, 0);
    hud.update(null, 'keyboard');
    hud.setSession('closed');
    hud.updateLesson(null);
    expect(reader.heard()).toEqual([]);
    hud.setSession('running');
    expect(toStep(0, {})).toEqual(first);
  });

  it('still reads the free-drive banner once', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const hud = mountHud(root, vi.fn());
    const reader = screenReader(root);
    hud.setSession('running');
    hud.updateLesson(null);
    hud.update(telemetry(), 'keyboard');
    expect(reader.heard()).toEqual([
      `${messages.previewBadge} Escape ${messages.pauseHintShort}. ${formatControls(messages.bayIntro)}`,
    ]);
    hud.update(null, 'keyboard');
    hud.setSession('paused');
    hud.updateLesson(null);
    hud.setSession('running');
    hud.updateLesson(null);
    hud.update(telemetry(), 'keyboard');
    expect(reader.heard()).toEqual([]);
  });
});

describe('practising in a bay in free drive (#204)', () => {
  const marked = (more: Partial<MarkedBayView> = {}): MarkedBayView => ({
    id: 'a', number: 1, count: 3, side: 'front-right', distanceM: 8, inside: false, press: 'other', ...more,
  });
  const view = (more: Partial<BayPracticeView> = {}): BayPracticeView => ({ ...NO_BAY_PRACTICE, ...more });

  function freeDrive() {
    const root = document.createElement('div');
    document.body.append(root);
    const hud = mountHud(root, vi.fn());
    const reader = screenReader(root);
    hud.setSession('running');
    hud.updateLesson(null);
    hud.update(telemetry(), 'keyboard');
    reader.heard();
    const show = (next: BayPracticeView) => {
      hud.updateBayPractice(next);
      hud.update(telemetry(), 'keyboard');
      return reader.heard();
    };
    const card = () => [...root.querySelectorAll('#lesson-strip p')]
      .filter((line) => !line.closest('[hidden]')).map((line) => line.textContent!.replace(/\s+/g, ' ').trim());
    return { hud, show, card };
  }
  const where = (place: string, of = '1 / 3') => `${messages.bayTitle} ${of}: ${place}. ${formatControls(messages.bayTask)}`;

  it('shows how to mark a bay only where one is near', () => {
    const { show, card } = freeDrive();
    const choose = formatControls(messages.bayChoose);
    expect(card()).not.toContain(choose);
    expect(show(view({ near: 2 }))).toEqual([]);
    expect(card()).toContain(choose);
    show(view());
    expect(card()).not.toContain(choose);
  });

  it('shows and reads which bay is marked and where it is', () => {
    const { show, card } = freeDrive();
    expect(show(view({ near: 3, target: marked() }))).toEqual([where(`${messages.baySideFrontRight}, 8 m`)]);
    expect(card()).toEqual([
      `${messages.bayTitle} · 1 / 3`, `${messages.baySideFrontRight}, 8 m`, formatControls(messages.bayTask),
      formatControls(messages.bayOther), `Escape ${messages.pauseHintShort}`,
    ]);
    expect(show(view({ near: 3, target: marked({ id: 'b', number: 3, side: 'rear', distanceM: 9, press: 'none' }) })))
      .toEqual([where(`${messages.baySideRear}, 9 m`, '3 / 3')]);
    expect(card()).toContain(formatControls(messages.bayUnmark));
  });

  it('follows the car on the card without reading every metre', () => {
    const { show, card } = freeDrive();
    show(view({ near: 3, target: marked() }));
    expect(show(view({ target: marked({ distanceM: 7, side: 'right', press: null }) }))).toEqual([]);
    expect(card()).toContain(`${messages.baySideRight}, 7 m`);
    expect(card()).not.toContain(formatControls(messages.bayOther));
    expect(show(view({ target: marked({ distanceM: 1, inside: true }) }))).toEqual([]);
    expect(card()).toContain(messages.bayInside);
  });

  it('reads what is still missing once, also while the rest of the card changes', () => {
    const { show, card } = freeDrive();
    show(view({ target: marked({ inside: true }) }));
    expect(show(view({ target: marked({ inside: true }), hints: ['kerb-far'] }))).toEqual([messages.parkingKerbFar]);
    expect(show(view({ near: 2, target: marked({ inside: false, distanceM: 2 }), hints: ['kerb-far'] }))).toEqual([]);
    expect(card()).toContain(messages.parkingKerbFar);
  });

  it('goes back to the free-drive card when no bay is marked, and starts a new drive without one', () => {
    const { hud, show, card } = freeDrive();
    show(view({ near: 3, target: marked(), hints: ['kerb-far'] }));
    expect(show(view({ near: 3 }))).toEqual([]);
    expect(card()).toEqual([messages.previewBadge, formatControls(messages.bayChoose), `Escape ${messages.pauseHintShort}`]);
    hud.updateBayPractice(NO_BAY_PRACTICE);
    expect(card()).toEqual([messages.previewBadge, `Escape ${messages.pauseHintShort}`]);
  });

  it('names the control of the device in use', () => {
    const { show, card } = freeDrive();
    show(view({ near: 1 }));
    setDeviceContext({ ...DEFAULT_DEVICE_CONTEXT, source: 'gamepad', kind: 'gamepad' });
    expect(card()).toContain(formatControls(messages.bayChoose));
    expect(formatControls(messages.bayChoose)).not.toContain('Nhấn F để');
  });
});
