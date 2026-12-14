import type {
  InputSource, MessageKey, LessonRuntime, ScenarioDefinition, SensorBand, SensorId,
  SensorSnapshot, VehicleTelemetry,
} from '../contracts';
import type { PreviewPhase, ScreenAction, SettingsSaveV1 } from '../runtime-types';
import { vi } from '../messages';
import { L3_BUTTON, type LampBinding } from '../input/lamp-buttons';
import { GATE_GEARS, shifterOf } from '../vehicle/shifter';
import { selectMostSevereWarning } from '../sensors/warnings';
import type { ObservationPrompt } from '../lessons/observation';
import { OBSERVATION_TARGET_MESSAGES } from './observation-labels';
import { scenarios } from '../lessons/scenarios';
import { lessonChecklist, type ChecklistStep } from '../lessons/checklist';
import { renderQuickSettings, type QuickSettingsStrip } from './quick-settings';
import { createSensorArc, setSensorArc } from './hud-illustrations';

export interface Hud {
  updateLesson(lesson: LessonRuntime | null): void;
  updateObservation(prompt: ObservationPrompt | null, guidance: ScenarioDefinition['guidance']): void;
  update(telemetry: VehicleTelemetry | null, source: InputSource): void;
  updateSensors(sensors: SensorSnapshot | null): void;
  updateWeatherHint(key: MessageKey | null): void;
  /** The resolved lamp buttons of the active gamepad calibration; null until known. */
  setLampButtons(binding: LampBinding | null): void;
  updateSettings(settings: SettingsSaveV1): void;
  setSession(phase: PreviewPhase): void;
  dispose(): void;
}

export function gearLabel(t: VehicleTelemetry): string {
  const stick = shifterOf(t);
  return stick.seated ? t.gear : `${GATE_GEARS[stick.row]}…`;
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
  row.append(el('kbd', 'keycap', undefined, 'Escape'), ' ', el('span', '', undefined, vi.pauseHintShort));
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

function symbolLamp(name: 'headlights' | 'wipers', path: string, label: string): HTMLSpanElement {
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

/** Rebuilds a live region's children only when its content key changes. */
function keyedContent(node: HTMLElement): (key: string, build: () => Array<Node | string>) => void {
  let current = '';
  return (key, build) => {
    if (key === current) return;
    current = key;
    node.replaceChildren(...(key ? build() : []));
  };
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
    br: el('div', 'hud-corner hud-corner--br'),
  };
  for (const [id, parent] of [
    ['lesson-strip', corners.tl], ['observation-checklist', corners.tl],
    ['proximity-front', corners.bl], ['proximity-rear', corners.bl], ['telemetry', corners.bl],
    ['overhead-frame', corners.br],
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
  hud.prepend(corners.tl, corners.bl, corners.br);
  const telemetryNode = nodes.get('telemetry')!;
  telemetryNode.className = 'hud-panel hud-reticle';
  const telemetryMain = el('div', 'telemetry-main', telemetryNode);
  const telemetrySub = el('div', 'telemetry-sub', telemetryNode);
  const telemetryFields = new Map<string, HTMLSpanElement>();
  for (const name of ['speed', 'gear', 'parking-brake', 'indicator']) {
    const field = document.createElement('span');
    field.dataset.telemetry = name;
    telemetryFields.set(name, field);
  }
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
  lamps.append(carLamps.headlights, carLamps.wipers);
  const gearRack = ariaHidden(el('div', 'gear-rack'));
  const gearCells = GATE_GEARS.map((gear) => {
    const cell = el('span', 'gear-cell', gearRack);
    cell.dataset.gear = gear;
    return cell;
  });
  telemetryMain.append(telemetryFields.get('speed')!, lamps, gearRack, telemetryFields.get('gear')!);
  const weatherHintNode = el('p', 'hud-hint weather-hint', telemetryNode);
  weatherHintNode.hidden = true;
  weatherHintNode.setAttribute('role', 'status');
  // Hints name the control for the input source in use. The gamepad wording names L3 only when
  // the active calibration really makes L3 the headlights (tap) or the hold-for-wipers button;
  // otherwise (wheels, rebound or claimed L3) it points to the pause panel switches.
  let weatherHintKey: MessageKey | null = null;
  let hintSource: InputSource = 'keyboard';
  let lampButtons: LampBinding | null = null;
  function gamepadHint(key: MessageKey): MessageKey {
    if (key === 'headlightsHint') {
      return lampButtons?.headlights === L3_BUTTON ? 'headlightsHintGamepad' : 'headlightsHintPause';
    }
    if (key === 'wipersHint') {
      return lampButtons?.headlights === L3_BUTTON && lampButtons.holdForWipers
        ? 'wipersHintGamepad' : 'wipersHintPause';
    }
    return key;
  }
  function renderWeatherHint() {
    const key = weatherHintKey;
    weatherHintNode.hidden = key === null;
    const shown = key !== null && hintSource === 'gamepad' ? gamepadHint(key) : key;
    setText(weatherHintNode, shown === null ? '' : vi[shown]);
  }
  telemetrySub.append(telemetryFields.get('parking-brake')!, telemetryFields.get('indicator')!);
  // Gas and brake are separate pedals and can be held together (gamepad triggers), so each
  // gets its own bar; one shared bar could not show both at once. The visible label is drawn
  // from data-label so the card stays text-free while hidden; the meter carries its own name.
  const pedals = el('div', 'pedal-meters', telemetrySub);
  function pedalMeter(name: 'throttle' | 'brake', label: string): HTMLMeterElement {
    const row = el('div', 'pedal-meter', pedals);
    row.dataset.pedal = name;
    ariaHidden(el('span', 'pedal-label', row)).dataset.label = label;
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
  coach.setAttribute('aria-live', 'polite');
  coach.setAttribute('role', 'status');
  const renderCoach = keyedContent(coach);
  const checklist = nodes.get('observation-checklist')!;
  checklist.className = 'hud-panel';
  checklist.setAttribute('aria-live', 'polite');
  checklist.setAttribute('role', 'status');
  const renderChecklist = keyedContent(checklist);
  const frontSensorNode = nodes.get('proximity-front')!;
  const rearSensorNode = nodes.get('proximity-rear')!;
  const sensorPanels = ([[frontSensorNode, 'front'], [rearSensorNode, 'rear']] as const).map(([node, side]) => {
    const reading = document.createElement('span');
    reading.className = 'sensor-reading';
    const guidance = document.createElement('small');
    guidance.className = 'sensor-guidance';
    const arc = createSensorArc(side);
    node.append(reading, guidance, arc);
    return { node, reading, guidance, arc };
  });
  frontSensorNode.setAttribute('aria-live', 'off');
  rearSensorNode.setAttribute('aria-live', 'off');
  const sensorAnnouncement = document.createElement('div');
  sensorAnnouncement.id = 'sensor-announcement';
  sensorAnnouncement.className = 'sr-only';
  sensorAnnouncement.setAttribute('role', 'status');
  sensorAnnouncement.setAttribute('aria-live', 'polite');
  sensorAnnouncement.setAttribute('aria-atomic', 'true');
  hud.append(sensorAnnouncement);
  let announcedWarnings = '';
  const session = document.createElement('div');
  session.id = 'session-controls';
  session.hidden = true;
  let quickSettings: QuickSettingsStrip | null = null;
  root.append(hud, session);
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
    el('span', 'step-title', head, vi[step.titleKey]);
    if (step.state !== 'current' || !detailed) return row;
    el('p', 'step-instruction', row, vi[step.instructionKey]);
    const items = el('ul', 'step-items', row);
    for (const item of step.items) {
      const node = el('li', 'step-item', items);
      node.dataset.done = String(item.done);
      node.append(ariaHidden(el('span', 'step-item-mark', undefined, item.done ? '✓' : '☐')));
      el('span', 'step-item-label', node, vi[item.labelKey]);
    }
    return row;
  }
  function renderLesson() {
    const lesson = lastLesson;
    coach.hidden = lesson === null && hud.dataset.session !== 'running';
    if (!lesson) {
      renderCoach(coach.hidden ? '' : 'free-drive', () => {
        const mode = el('p', 'hud-mode');
        mode.append(ariaHidden(el('span', 'live-dot')), el('span', '', undefined, vi.previewBadge));
        return [mode, pauseHintRow()];
      });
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
    renderCoach(total ? `${lesson.stageId}:${lesson.stepIndex}:${acknowledgement}:${ticks}` : '', () => {
      const list = el('ol', 'step-list');
      for (const value of steps) list.append(checklistRow(value, detailed));
      return [
        el('p', 'step-eyebrow', undefined, `${vi.taskLabel} ${shown} / ${total}`),
        list,
        ...(acknowledgement ? [el('p', 'step-acknowledge', undefined, vi.acknowledgeHint)] : []),
        pauseHintRow(),
      ];
    });
  }
  return {
    updateLesson(lesson) {
      lastLesson = lesson;
      renderLesson();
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
      if (source !== hintSource) {
        hintSource = source;
        renderWeatherHint();
      }
      telemetryNode.hidden = telemetry === null;
      if (!telemetry) {
        speedValue.data = '';
        setText(speedUnit, '');
        for (const name of ['gear', 'parking-brake', 'indicator']) setText(telemetryFields.get(name)!, '');
        gearCells.forEach((cell) => { setText(cell, ''); cell.dataset.active = 'false'; });
        lampNodes.left.dataset.on = 'false';
        lampNodes.right.dataset.on = 'false';
        carLamps.headlights.dataset.on = 'false';
        carLamps.wipers.dataset.on = 'false';
        throttleMeter.value = 0;
        brakeMeter.value = 0;
        return;
      }
      const speed = `${Math.round(Math.abs(telemetry.signedSpeedMps) * 3.6)} `;
      if (speedValue.data !== speed) speedValue.data = speed;
      setText(speedUnit, 'km/h');
      const stick = shifterOf(telemetry);
      gearCells.forEach((cell) => {
        setText(cell, cell.dataset.gear!);
        cell.dataset.active = String(stick.seated && telemetry.gear === cell.dataset.gear);
      });
      lampNodes.left.dataset.on = String(telemetry.indicator === 'left');
      lampNodes.right.dataset.on = String(telemetry.indicator === 'right');
      carLamps.headlights.dataset.on = String(telemetry.headlights);
      carLamps.wipers.dataset.on = String(telemetry.wipers);
      telemetryFields.get('parking-brake')!.dataset.on = String(telemetry.parkingBrake);
      setText(telemetryFields.get('gear')!, gearLabel(telemetry));
      setText(telemetryFields.get('parking-brake')!, `${vi.parkingBrake}: ${telemetry.parkingBrake ? vi.on : vi.off}`);
      setText(telemetryFields.get('indicator')!, telemetry.indicator === 'off' ? '' :
        telemetry.indicator === 'left' ? vi.indicatorLeft : vi.indicatorRight);
      throttleMeter.value = telemetry.throttle ?? 0;
      brakeMeter.value = telemetry.brake;
      telemetryNode.setAttribute('aria-label', `${vi.vehicleState} · ${source === 'keyboard' ? vi.keyboard : vi.gamepad}`);
    },
    updateSensors(sensors) {
      const announcements: string[] = [];
      const warningKeys: string[] = [];
      for (const [index, panel, sideLabel] of [
        [0, sensorPanels[0], vi.sensorFront],
        [1, sensorPanels[1], vi.sensorRear],
      ] as const) {
        const front = index === 0;
        const { node, reading, guidance, arc } = panel;
        if (!sensors) {
          node.hidden = true;
          reading.textContent = '';
          guidance.textContent = '';
          node.className = '';
          setSensorArc(arc, null);
          continue;
        }
        const warning = selectMostSevereWarning(sensors.readings.filter((reading) =>
          reading.id.startsWith(front ? 'front-' : 'rear-')));
        if (warning) {
          warningKeys.push(`${warning.id}:${warning.band}`);
          announcements.push(`${sideLabel}: ${bandNames[warning.band]} · ${sensorNames[warning.id]}`);
        }
        node.hidden = false;
        node.className = `proximity-warning sensor-${warning?.band ?? 'clear'}`;
        setSensorArc(arc, warning);
        setText(reading, warning
          ? `${sideLabel}: ${bandNames[warning.band]} · ${sensorNames[warning.id]} · ` +
            `${warning.distanceM!.toFixed(2).replace('.', ',')} m`
          : `${sideLabel}: ${vi.sensorNoWarning}`);
        setText(guidance, vi.sensorReminder);
      }
      const nextWarnings = warningKeys.join('|');
      if (nextWarnings !== announcedWarnings) {
        setText(sensorAnnouncement, announcements.join('. '));
        announcedWarnings = nextWarnings;
      }
    },
    updateWeatherHint(key) {
      weatherHintKey = key;
      renderWeatherHint();
    },
    setLampButtons(binding) {
      lampButtons = binding;
      renderWeatherHint();
    },
    updateSettings(value) {
      hud.dataset.overhead = String(value.overhead);
      if (quickSettings) quickSettings.update(value);
      else {
        quickSettings = renderQuickSettings(value, { interactive: false, signal: listeners.signal });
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
