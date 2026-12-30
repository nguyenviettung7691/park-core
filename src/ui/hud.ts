import type {
  InputSource, MessageKey, LessonRuntime, ScenarioDefinition, SensorBand, SensorId,
  SensorSnapshot, VehicleTelemetry,
} from '../contracts';
import type { PreviewPhase, ScreenAction, SettingsSaveV1 } from '../runtime-types';
import { vi } from '../messages';
import { NO_BAY_PRACTICE, type BayPracticeView, type BaySide, type MarkedBayView } from '../bay-practice';
import { deviceContextVersion, formatControls, onDeviceContextChange, renderControls } from './control-text';
import { GATE_GEARS, shifterOf } from '../vehicle/shifter';
import { selectMostSevereWarning } from '../sensors/warnings';
import type { ObservationPrompt } from '../lessons/observation';
import { OBSERVATION_TARGET_MESSAGES } from './observation-labels';
import { scenarios } from '../lessons/scenarios';
import { checkpointLabel, lessonChecklist, type ChecklistStep } from '../lessons/checklist';
import { PARKING_HINT_MESSAGES, type ParkingHint } from '../lessons/parking-hints';
import {
  CUE_ACTION_MESSAGES, CUE_GO_MESSAGES, CUE_WATCH_MESSAGES, type SteeringCue,
} from '../lessons/steering-cues';
import { renderQuickSettings, sensorsOn, type QuickSettingsStrip } from './quick-settings';
import { createHudIcon, createSensorCar, formatNearest, setSensorCar } from './hud-illustrations';

export interface Hud {
  updateLesson(lesson: LessonRuntime | null): void;
  updateObservation(prompt: ObservationPrompt | null, guidance: ScenarioDefinition['guidance']): void;
  /** What stops the parked car from finishing the lesson; empty when there is nothing to say. */
  updateParkingHints(hints: readonly ParkingHint[]): void;
  /** Free drive: the bay to practise in, or that one can be marked here. */
  updateBayPractice(practice: BayPracticeView): void;
  /** What to do with the wheel now, and what to watch for; null when there is nothing to say. */
  updateSteeringCue(cue: SteeringCue | null): void;
  update(telemetry: VehicleTelemetry | null, source: InputSource): void;
  updateSensors(sensors: SensorSnapshot | null): void;
  updateWeatherHint(key: MessageKey | null): void;
  updateSettings(settings: SettingsSaveV1): void;
  setSession(phase: PreviewPhase): void;
  dispose(): void;
}

export function gearLabel(t: VehicleTelemetry): string {
  const stick = shifterOf(t);
  return stick.seated ? t.gear : `${GATE_GEARS[stick.row]}…`;
}

const BAY_SIDE_MESSAGES = {
  front: 'baySideFront', 'front-right': 'baySideFrontRight', right: 'baySideRight', 'rear-right': 'baySideRearRight',
  rear: 'baySideRear', 'rear-left': 'baySideRearLeft', left: 'baySideLeft', 'front-left': 'baySideFrontLeft',
} as const satisfies Record<BaySide, MessageKey>;

/** Where the marked bay is, such as "phía trước bên phải, 8 m". */
function bayPlace({ inside, side, distanceM }: MarkedBayView): string {
  return inside ? vi.bayInside : `${vi[BAY_SIDE_MESSAGES[side]]}, ${distanceM} m`;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, parent?: HTMLElement, text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  parent?.append(element);
  return element;
}

function ariaHidden<T extends Element>(element: T): T {
  element.setAttribute('aria-hidden', 'true');
  return element;
}

/** Escape keycap and the short pause hint, shown under every lesson-strip card. */
function pauseHintRow(): HTMLElement {
  const row = el('p', 'hud-hint');
  row.append(renderControls('{pause}'), ' ', el('span', '', undefined, vi.pauseHintShort));
  return row;
}

function indicatorLamp(side: 'left' | 'right'): HTMLSpanElement {
  const lamp = el('span', 'indicator-lamp');
  lamp.dataset.lamp = side;
  lamp.dataset.on = 'false';
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  const arrow = document.createElementNS(SVG_NS, 'path');
  arrow.setAttribute('d', side === 'left' ? 'M2 8 L9 2.5 V5.5 H14 V10.5 H9 V13.5 Z' : 'M14 8 L7 2.5 V5.5 H2 V10.5 H7 V13.5 Z');
  svg.append(arrow);
  lamp.append(svg);
  return lamp;
}

function symbolLamp(name: 'headlights' | 'wipers' | 'seatbelt' | 'hazard', path: string, label: string): HTMLSpanElement {
  const lamp = el('span', 'indicator-lamp');
  lamp.dataset.lamp = name;
  lamp.dataset.on = 'false';
  lamp.title = label;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  const shape = document.createElementNS(SVG_NS, 'path');
  shape.setAttribute('d', path);
  svg.append(shape);
  lamp.append(svg);
  return lamp;
}

/** Fills a node, leaving the children it already has in place: a live region put back would be read again. */
function fill(node: HTMLElement, children: ReadonlyArray<Node | string>) {
  const nodes = children.map((child) => typeof child === 'string' ? document.createTextNode(child) : child);
  for (const child of [...node.childNodes]) if (!nodes.includes(child)) child.remove();
  nodes.reduceRight<Node | null>((next, child) => {
    if (child.parentNode !== node || child.nextSibling !== next) node.insertBefore(child, next);
    return child;
  }, null);
}

/** Rebuilds a node's children only when its content key changes. */
function keyedContent(node: HTMLElement): (key: string, build: () => Array<Node | string>) => void {
  let current = '';
  return (key, build) => {
    if (key === current) return;
    current = key;
    fill(node, key ? build() : []);
  };
}

/** An unseen line that is read out whenever its text changes. */
function announcer(id: string): HTMLDivElement {
  const node = el('div', 'sr-only');
  node.id = id;
  node.setAttribute('role', 'status');
  node.setAttribute('aria-live', 'polite');
  node.setAttribute('aria-atomic', 'true');
  return node;
}

/**
 * The HUD is display-only while driving (the pointer is locked), so it dispatches nothing today;
 * `onAction` stays as the app's action sink for HUD-originated actions and the app test seam.
 */
export function mountHud(root: HTMLElement, _onAction: (action: ScreenAction) => void): Hud {
  const hud = document.createElement('div');
  hud.id = 'hud';
  const nodes = new Map<string, HTMLDivElement>();
  const listeners = new AbortController();
  const corners = {
    tl: el('div', 'hud-corner hud-corner--tl'),
    bl: el('div', 'hud-corner hud-corner--bl'),
  };
  for (const [id, parent] of [
    ['lesson-strip', corners.tl], ['observation-checklist', corners.tl],
    ['weather-hint', corners.bl], ['proximity', corners.bl], ['telemetry', corners.bl],
    ['status-message', hud],
  ] as const) {
    const element = document.createElement('div');
    element.id = id;
    if (id === 'status-message') {
      element.setAttribute('role', 'status');
      element.setAttribute('aria-live', 'polite');
    } else element.hidden = true;
    nodes.set(id, element);
    parent.append(element);
  }
  hud.prepend(corners.tl, corners.bl);
  const telemetryNode = nodes.get('telemetry')!;
  telemetryNode.className = 'hud-panel hud-reticle';
  const telemetryMain = el('div', 'telemetry-main', telemetryNode);
  const telemetrySub = el('div', 'telemetry-sub', telemetryNode);
  const telemetryFields = new Map<string, HTMLSpanElement>();
  for (const name of ['speed', 'gear', 'parking-brake']) {
    const field = document.createElement('span');
    field.dataset.telemetry = name;
    telemetryFields.set(name, field);
  }
  // The parking brake is an icon; its state rides data-on and the accessible name.
  const parkingBrakeField = telemetryFields.get('parking-brake')!;
  parkingBrakeField.setAttribute('role', 'img');
  parkingBrakeField.append(createHudIcon('parking-brake'));
  const speedValue = document.createTextNode('');
  const speedUnit = el('span', 'speed-unit');
  telemetryFields.get('speed')!.append(speedValue, speedUnit);
  const lamps = ariaHidden(el('div', 'indicator-lamps'));
  const lampNodes = { left: indicatorLamp('left'), right: indicatorLamp('right') };
  lamps.append(lampNodes.left, lampNodes.right);
  const carLamps = {
    headlights: symbolLamp('headlights', 'M2 4 H7 Q13 4 13 8 Q13 12 7 12 H2 Z', vi.headlights),
    wipers: symbolLamp('wipers', 'M2 13 L12.5 3 L13.5 4 L3 14 Z M3 9 L7 5 L7.7 5.7 L3.7 9.7 Z', vi.wipers),
  };
  const warningLamps = {
    // A person seated with the belt across the chest, and a hazard triangle.
    seatbelt: symbolLamp('seatbelt', 'M8 1.5 A1.8 1.8 0 1 1 8 5.1 A1.8 1.8 0 1 1 8 1.5 Z M5 7 H9.5 L12 14.5 H10.2 L9 11 H7.5 V14.5 H5.8 V8.6 Z M4.2 6.6 L11.4 12.8 L12.4 11.6 L5.2 5.4 Z', vi.seatbelt),
    hazard: symbolLamp('hazard', 'M8 1.5 L15 14 H1 Z M8 4.6 L3.7 12.4 H12.3 Z', vi.hazard),
  };
  lamps.append(carLamps.headlights, carLamps.wipers, warningLamps.seatbelt, warningLamps.hazard);
  const gearRack = ariaHidden(el('div', 'gear-rack'));
  const gearCells = GATE_GEARS.map((gear) => {
    const cell = el('span', 'gear-cell', gearRack);
    cell.dataset.gear = gear;
    return cell;
  });
  telemetryMain.append(telemetryFields.get('speed')!, lamps);
  // Its own slot above the sensors card: the corner is bottom-anchored, so showing the hint
  // grows the stack upwards and leaves every panel below it where it was.
  const weatherHintNode = nodes.get('weather-hint')!;
  weatherHintNode.className = 'hud-panel hud-hint weather-hint';
  weatherHintNode.setAttribute('role', 'status');
  // Hints name the control for the device in use: their `{tokens}` resolve against the device context.
  let weatherHintKey: MessageKey | null = null;
  // Ignition off takes the hint slot: it says how to wake the car, and the weather hint returns after.
  let engineOff = false;
  function renderWeatherHint() {
    const key = engineOff ? 'engineOffHint' : weatherHintKey;
    weatherHintNode.hidden = key === null;
    setText(weatherHintNode, key === null ? '' : formatControls(vi[key]));
  }
  // Lower row: parking brake, the P R N D rack with the gear label, then the pedals.
  telemetrySub.append(telemetryFields.get('parking-brake')!, gearRack, telemetryFields.get('gear')!);
  // Gas and brake are separate pedals and can be held together (gamepad triggers), so each
  // gets its own bar; one shared bar could not show both at once. An icon names each bar
  // visually; the meter carries the accessible name.
  const pedals = el('div', 'pedal-meters', telemetrySub);
  function pedalMeter(name: 'throttle' | 'brake', label: string): HTMLMeterElement {
    const row = el('div', 'pedal-meter', pedals);
    row.dataset.pedal = name;
    row.append(createHudIcon(name));
    const meter = document.createElement('meter');
    meter.dataset.telemetry = name;
    meter.min = 0; meter.max = 1; meter.value = 0;
    meter.setAttribute('aria-label', label);
    row.append(meter);
    return meter;
  }
  const throttleMeter = pedalMeter('throttle', vi.throttle);
  const brakeMeter = pedalMeter('brake', vi.brake);
  const coach = nodes.get('lesson-strip')!;
  coach.className = 'hud-panel hud-reticle';
  // Not a live region: every tick rebuilds the card, and `announceLesson` says what changed on it.
  const renderCoach = keyedContent(coach);
  // Its own live region, kept across rebuilds of the card: a new hint is read out without the steps.
  const parkingNode = el('div', 'parking-hints');
  parkingNode.setAttribute('role', 'status');
  parkingNode.setAttribute('aria-live', 'polite');
  parkingNode.hidden = true;
  const renderParking = keyedContent(parkingNode);
  let lastHints: readonly ParkingHint[] = [];
  function renderParkingHints() {
    renderParking(lastHints.length ? `${lastHints.join()}:${deviceContextVersion()}` : '', () => lastHints.map((hint) =>
      el('p', 'parking-hint', undefined, formatControls(vi[PARKING_HINT_MESSAGES[hint]]))));
  }
  function showParkingHints(hints: readonly ParkingHint[]) {
    lastHints = hints;
    const hidden = hints.length === 0;
    if (parkingNode.hidden !== hidden) parkingNode.hidden = hidden;
    const state = hints.includes('hold') ? 'hold' : 'fix';
    if (parkingNode.dataset.state !== state) parkingNode.dataset.state = state;
    renderParkingHints();
  }
  // A live region of its own too. Both lines are read together.
  const cueNode = el('div', 'steering-cue');
  cueNode.setAttribute('role', 'status');
  cueNode.setAttribute('aria-live', 'polite');
  cueNode.setAttribute('aria-atomic', 'true');
  cueNode.hidden = true;
  const renderCue = keyedContent(cueNode);
  const checklist = nodes.get('observation-checklist')!;
  checklist.className = 'hud-panel';
  checklist.setAttribute('aria-live', 'polite');
  checklist.setAttribute('role', 'status');
  const renderChecklist = keyedContent(checklist);
  const proximityNode = nodes.get('proximity')!;
  const sensorReading = el('span', 'sensor-reading', proximityNode);
  const sensorCar = createSensorCar();
  proximityNode.append(sensorCar);
  proximityNode.setAttribute('aria-live', 'off');
  const sensorAnnouncement = announcer('sensor-announcement');
  const lessonAnnouncement = announcer('lesson-announcement');
  hud.append(sensorAnnouncement, lessonAnnouncement);
  let announcedWarnings = '';
  let lastSensors: SensorSnapshot | null = null;
  let sensorsEnabled = true;
  const session = document.createElement('div');
  session.id = 'session-controls';
  session.hidden = true;
  let quickSettings: QuickSettingsStrip | null = null;
  root.append(hud, session);
  document.addEventListener('fullscreenchange', () => {
    quickSettings?.setFullscreen(Boolean(document.fullscreenElement));
  }, { signal: listeners.signal });
  function setText(node: HTMLElement, value: string) {
    if (node.textContent !== value) node.textContent = value;
  }
  const sensorNames: Readonly<Record<SensorId, string>> = {
    'front-left-outer': vi.sensorFrontLeftOuter,
    'front-left': vi.sensorFrontLeft,
    'front-center': vi.sensorFrontCenter,
    'front-right': vi.sensorFrontRight,
    'front-right-outer': vi.sensorFrontRightOuter,
    'rear-left-outer': vi.sensorRearLeftOuter,
    'rear-left': vi.sensorRearLeft,
    'rear-center': vi.sensorRearCenter,
    'rear-right': vi.sensorRearRight,
    'rear-right-outer': vi.sensorRearRightOuter,
  };
  const bandNames: Readonly<Record<SensorBand, string>> = {
    clear: vi.sensorBandClear,
    green: vi.sensorBandGreen,
    yellow: vi.sensorBandYellow,
    red: vi.sensorBandRed,
    stop: vi.sensorBandStop,
  };
  let lastLesson: LessonRuntime | null = null;
  let lastTelemetry: VehicleTelemetry | null = null;
  const STEP_MARKS: Readonly<Record<ChecklistStep['state'], string>> = { done: '✓', current: '▸', upcoming: '○' };
  function checklistRow(step: ChecklistStep, detailed: boolean): HTMLLIElement {
    const row = el('li', 'step-row');
    row.dataset.state = step.state;
    const head = el('div', 'step-row-head', row);
    head.append(ariaHidden(el('span', 'step-mark', undefined, STEP_MARKS[step.state])));
    if (step.state !== 'upcoming') {
      el('span', 'sr-only', head, step.state === 'done' ? vi.checklistStateDone : vi.checklistStateCurrent);
    }
    el('span', 'step-title', head, formatControls(vi[step.titleKey]));
    if (step.state !== 'current' || !detailed) return row;
    el('p', 'step-instruction', row, formatControls(vi[step.instructionKey]));
    const items = el('ul', 'step-items', row);
    for (const item of step.items) {
      const node = el('li', 'step-item', items);
      node.dataset.done = String(item.done);
      node.append(ariaHidden(el('span', 'step-item-mark', undefined, item.done ? '✓' : '☐')));
      el('span', 'step-item-label', node, formatControls(vi[item.labelKey]));
    }
    return row;
  }
  let practice: BayPracticeView = NO_BAY_PRACTICE;
  function renderFreeDrive() {
    const { near, target } = practice;
    const place = target ? bayPlace(target) : '';
    // What a press does, while the car stands.
    const press = !target ? near > 0 ? 'bayChoose' : null
      : target.standing && !target.inside ? target.number < target.count ? 'bayOther' : 'bayUnmark' : null;
    const key = ['free-drive', place, target?.number, target?.count, press, deviceContextVersion()].join(':');
    renderCoach(coach.hidden ? '' : key, () => {
      const pressRow = el('p', 'bay-press');
      if (press) pressRow.append(renderControls(vi[press]));
      const below = [...(press ? [pressRow] : []), pauseHintRow()];
      if (target) {
        return [
          el('p', 'step-eyebrow', undefined, `${vi.bayTitle} · ${target.number} / ${target.count}`),
          el('p', 'bay-place', undefined, place),
          el('p', 'step-instruction', undefined, formatControls(vi.bayTask)),
          parkingNode, ...below,
        ];
      }
      const mode = el('p', 'hud-mode');
      mode.append(ariaHidden(el('span', 'live-dot')), el('span', '', undefined, vi.previewBadge));
      return [mode, ...below];
    });
  }
  function renderLesson() {
    const lesson = lastLesson;
    coach.hidden = lesson === null && hud.dataset.session !== 'running';
    if (!lesson) {
      renderFreeDrive();
      return;
    }
    const scenario = scenarios[lesson.stageId];
    const step = scenario.steps[lesson.stepIndex];
    const acknowledgement = Boolean(step?.required.some((value) => value.kind === 'acknowledgement') &&
      !lesson.acknowledgedStepIds.includes(step.id));
    const total = scenario.steps.length;
    const detailed = scenario.guidance !== 'on-request';
    const steps = lessonChecklist(scenario, lesson, lastTelemetry);
    const ticks = steps[lesson.stepIndex]?.items.map((item) => Number(item.done)).join('') ?? '';
    // After the last step the list stays up, all done, while parking completion is evaluated.
    const shown = Math.min(lesson.stepIndex + 1, total);
    renderCoach(total ? `${lesson.stageId}:${lesson.stepIndex}:${acknowledgement}:${ticks}:${deviceContextVersion()}` : '', () => {
      const list = el('ol', 'step-list');
      for (const value of steps) list.append(checklistRow(value, detailed));
      return [
        el('p', 'step-eyebrow', undefined, `${vi.taskLabel} ${shown} / ${total}`),
        list,
        ...(acknowledgement ? [el('p', 'step-acknowledge', undefined, formatControls(vi.acknowledgeHint))] : []),
        cueNode,
        parkingNode,
        pauseHintRow(),
      ];
    });
  }
  /** The step last read out, and its requirements that were seen open: true once read out as met. */
  let announcedStep = '';
  const announcedItems = new Map<MessageKey, boolean>();
  /**
   * Reads out a new step with what it asks, then each requirement the first time it is met, so a value that
   * flickers near its limit is read once. Runs with the car's state, after a step's first steering cue has come.
   */
  function announceLesson() {
    const lesson = lastLesson;
    const step = lesson ? `${lesson.stageId}:${lesson.stepIndex}` : 'free-drive';
    if (!lesson) {
      if (announcedStep !== step) {
        setText(lessonAnnouncement, `${vi.previewBadge} ${formatControls('{pause}')} ${vi.pauseHintShort}${
          practice.near > 0 ? `. ${formatControls(vi.bayChoose)}` : ''}`);
      }
      announcedStep = step;
      return;
    }
    const scenario = scenarios[lesson.stageId];
    const detailed = scenario.guidance !== 'on-request';
    const current = lessonChecklist(scenario, lesson, lastTelemetry)[lesson.stepIndex];
    // After the last step no new one follows, so what completed it is still to be read.
    const items = current?.items
      ?? scenario.steps.at(-1)!.required.map((value) => ({ labelKey: checkpointLabel(value), done: true }));
    if (current && announcedStep !== step) {
      announcedStep = step;
      announcedItems.clear();
      // A steering cue takes the place of the instruction, here as on the card.
      const asks = cueNode.hidden ? vi[current.instructionKey] : items.map((item) => vi[item.labelKey]).join(', ');
      const acknowledge = items.some((item) => item.labelKey === 'checkItemAcknowledge') ? ` ${vi.acknowledgeHint}` : '';
      setText(lessonAnnouncement,
        formatControls(vi[current.titleKey] + (detailed ? `. ${asks}${acknowledge}` : '')));
    }
    if (!detailed) return;
    const met = items.filter((item) => item.done && announcedItems.get(item.labelKey) === false);
    for (const item of items) {
      if (!item.done && !announcedItems.has(item.labelKey)) announcedItems.set(item.labelKey, false);
    }
    if (!met.length) return;
    for (const item of met) announcedItems.set(item.labelKey, true);
    setText(lessonAnnouncement,
      met.map((item) => `${formatControls(vi[item.labelKey])}: ${vi.checklistStateDone}`).join('. '));
  }
  function renderSensors() {
    const sensors = sensorsEnabled ? lastSensors : null;
    if (!sensors) {
      proximityNode.hidden = true;
      proximityNode.className = '';
      sensorReading.textContent = '';
      setSensorCar(sensorCar, null, null);
      if (announcedWarnings !== '') {
        setText(sensorAnnouncement, '');
        announcedWarnings = '';
      }
      return;
    }
    const announcements: string[] = [];
    const warningKeys: string[] = [];
    const [front, rear] = ([['front-', vi.sensorFront], ['rear-', vi.sensorRear]] as const).map(([prefix, sideLabel]) => {
      const warning = selectMostSevereWarning(sensors.readings.filter((reading) => reading.id.startsWith(prefix)));
      if (warning) {
        warningKeys.push(`${warning.id}:${warning.band}`);
        announcements.push(`${sideLabel}: ${bandNames[warning.band]} · ${sensorNames[warning.id]}`);
      }
      return warning;
    });
    const worst = selectMostSevereWarning([front, rear].flatMap((warning) => warning ? [warning] : []));
    proximityNode.hidden = false;
    proximityNode.className = `proximity-warning sensor-${worst?.band ?? 'clear'}`;
    setSensorCar(sensorCar, front, rear);
    setText(sensorReading, formatNearest(front, rear));
    const nextWarnings = warningKeys.join('|');
    if (nextWarnings !== announcedWarnings) {
      setText(sensorAnnouncement, announcements.join('. '));
      announcedWarnings = nextWarnings;
    }
  }
  onDeviceContextChange(() => {
    renderLesson();
    renderParkingHints();
    renderWeatherHint();
  }, listeners.signal);
  return {
    updateLesson(lesson) {
      lastLesson = lesson;
      if (!lesson && hud.dataset.session === 'closed') announcedStep = '';
      renderLesson();
    },
    updateParkingHints: showParkingHints,
    updateBayPractice(next) {
      const before = practice.target, { target } = next;
      practice = next;
      if (target && target.id !== before?.id) {
        setText(lessonAnnouncement, `${vi.bayTitle} ${target.number} / ${target.count}: ${bayPlace(target)}. ${
          formatControls(vi.bayTask)}`);
      }
      showParkingHints(next.hints);
      renderLesson();
    },
    updateSteeringCue(cue) {
      if (cueNode.hidden !== (cue === null)) cueNode.hidden = cue === null;
      if (cueNode.dataset.action !== (cue?.action ?? '')) cueNode.dataset.action = cue?.action ?? '';
      if (cueNode.dataset.watch !== (cue?.watch ?? '')) cueNode.dataset.watch = cue?.watch ?? '';
      renderCue(cue ? `${cue.action}:${cue.go}:${cue.watch}` : '', () => cue ? [
        el('p', 'steering-cue-do', undefined,
          vi[CUE_ACTION_MESSAGES[cue.action]] + (cue.go ? vi[CUE_GO_MESSAGES[cue.go]] : '')),
        el('p', 'steering-cue-watch', undefined, vi[CUE_WATCH_MESSAGES[cue.watch]]),
      ] : []);
    },
    updateObservation(prompt, guidance) {
      checklist.hidden = prompt === null || guidance === 'on-request';
      if (checklist.hidden || prompt === null) { renderChecklist('', () => []); return; }
      if (guidance === 'reduced') {
        renderChecklist('reduced', () => [vi.observationPromptShort]);
        return;
      }
      const title = prompt.moment === 'reverse' ? vi.observationPromptReverse
        : prompt.moment === 'moving-off' ? vi.observationPromptMoveOff : vi.observationPromptSignal;
      const targets = prompt.required.map((target) => ({
        label: vi[OBSERVATION_TARGET_MESSAGES[target]], done: prompt.done.includes(target),
      }));
      const doneCount = targets.filter((target) => target.done).length;
      // textContent reads as one sentence ("Title: ✓ A · B"); separators are visually hidden
      // and the count tag is drawn from data-count, so screen readers hear the same line as before.
      renderChecklist(`${title}|${targets.map((target) => `${target.done}:${target.label}`).join('|')}`, () => {
        const header = el('p', 'obs-header');
        el('span', 'obs-title', header, title);
        el('span', 'sr-only', header, ': ');
        ariaHidden(el('span', 'obs-count', header)).dataset.count = `${doneCount} / ${targets.length}`;
        const chips = el('div', 'obs-chips');
        targets.forEach((target, index) => {
          if (index > 0) el('span', 'sr-only', chips, ' · ');
          const chip = el('span', 'obs-chip', chips);
          chip.dataset.done = String(target.done);
          el('span', 'obs-mark', chip, target.done ? '✓ ' : '');
          el('span', 'obs-label', chip, target.label);
        });
        return [header, chips];
      });
    },
    update(telemetry, source) {
      lastTelemetry = telemetry;
      if (lastLesson) renderLesson();
      if (telemetry) announceLesson();
      else setText(lessonAnnouncement, '');
      telemetryNode.hidden = telemetry === null;
      const ignitionOff = telemetry !== null && !telemetry.ignition;
      if (ignitionOff !== engineOff) {
        engineOff = ignitionOff;
        renderWeatherHint();
      }
      if (!telemetry) {
        speedValue.data = '';
        setText(speedUnit, '');
        setText(telemetryFields.get('gear')!, '');
        parkingBrakeField.dataset.on = 'false';
        parkingBrakeField.removeAttribute('aria-label');
        parkingBrakeField.removeAttribute('title');
        gearCells.forEach((cell) => { setText(cell, ''); cell.dataset.active = 'false'; });
        lampNodes.left.dataset.on = 'false';
        lampNodes.right.dataset.on = 'false';
        carLamps.headlights.dataset.on = 'false';
        carLamps.wipers.dataset.on = 'false';
        warningLamps.seatbelt.dataset.on = 'false';
        warningLamps.hazard.dataset.on = 'false';
        delete telemetryNode.dataset.ignition;
        throttleMeter.value = 0;
        brakeMeter.value = 0;
        return;
      }
      // With the ignition off the readouts keep their text (so the panel keeps its size, CSS hides
      // them) and every lamp but the hazard flash goes dark, as on the cluster.
      const on = telemetry.ignition;
      telemetryNode.dataset.ignition = on ? 'on' : 'off';
      lampNodes.left.dataset.on = String(telemetry.hazard || (on && telemetry.indicator === 'left'));
      lampNodes.right.dataset.on = String(telemetry.hazard || (on && telemetry.indicator === 'right'));
      warningLamps.hazard.dataset.on = String(telemetry.hazard);
      warningLamps.seatbelt.dataset.on = String(on && !telemetry.seatbelt);
      const speed = `${Math.round(Math.abs(telemetry.signedSpeedMps) * 3.6)} `;
      if (speedValue.data !== speed) speedValue.data = speed;
      setText(speedUnit, 'km/h');
      const stick = shifterOf(telemetry);
      gearCells.forEach((cell) => {
        setText(cell, cell.dataset.gear!);
        cell.dataset.active = String(on && stick.seated && telemetry.gear === cell.dataset.gear);
      });
      carLamps.headlights.dataset.on = String(on && telemetry.headlights);
      carLamps.wipers.dataset.on = String(on && telemetry.wipers);
      const parkingBrakeOn = on && telemetry.parkingBrake;
      telemetryFields.get('parking-brake')!.dataset.on = String(parkingBrakeOn);
      setText(telemetryFields.get('gear')!, gearLabel(telemetry));
      const parkingBrakeLabel = `${vi.parkingBrake}: ${parkingBrakeOn ? vi.on : vi.off}`;
      parkingBrakeField.setAttribute('aria-label', parkingBrakeLabel);
      parkingBrakeField.title = parkingBrakeLabel;
      throttleMeter.value = telemetry.throttle ?? 0;
      brakeMeter.value = telemetry.brake;
      telemetryNode.setAttribute('aria-label', `${vi.vehicleState} · ${source === 'keyboard' ? vi.keyboard : vi.gamepad}`);
    },
    updateSensors(sensors) {
      lastSensors = sensors;
      renderSensors();
    },
    updateWeatherHint(key) {
      weatherHintKey = key;
      renderWeatherHint();
    },
    updateSettings(value) {
      hud.dataset.overhead = String(value.overhead);
      if (sensorsEnabled !== sensorsOn(value)) {
        sensorsEnabled = sensorsOn(value);
        renderSensors();
      }
      if (quickSettings) quickSettings.update(value);
      else {
        quickSettings = renderQuickSettings(value, { interactive: false, signal: listeners.signal });
        quickSettings.setFullscreen(Boolean(document.fullscreenElement));
        session.append(quickSettings.element);
      }
    },
    setSession(phase) {
      session.hidden = phase !== 'running';
      hud.dataset.session = phase;
    },
    dispose() { listeners.abort(); hud.remove(); session.remove(); },
  };
}
