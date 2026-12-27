import type { ControllerCalibration, MessageKey, PedalBinding } from '../contracts';
import {
  normalizePedal, normalizeSteering, OPTIONAL_BUTTON_KEYS, validateCalibration, type OptionalButtonKey,
} from '../input/calibration';
import {
  calibrationForProfile, XBOX_BUTTON_NAMES, XBOX_BUTTONS, type ControllerProfile,
} from '../input/profiles';
import { controlLabel } from '../input/bindings';
import { claimedButtons } from '../input/lamp-buttons';
import {
  CHORD_MODIFIER_BUTTON, switchBinding, VIEW_MODIFIER_BUTTON, type ComboName,
} from '../input/switch-buttons';
import { createControllerIllustration, type CalibrationPart } from './controller-illustrations';
import { createPopupFrame, trapFocus } from './popup-frame';
import { vi } from '../messages';

const PROFILE_STEPS = [
  { id: 'steering-left', message: 'profileSteeringLeft', kind: 'axis', part: 'steering' },
  { id: 'steering-right', message: 'profileSteeringRight', kind: 'axis', part: 'steering' },
  { id: 'throttle', message: 'profileThrottle', kind: 'axis', part: 'throttle' },
  { id: 'brake', message: 'profileBrake', kind: 'axis', part: 'brake' },
  { id: 'reverse', message: 'profileReverse', kind: 'button', part: 'reverse' },
  { id: 'drive', message: 'profileDrive', kind: 'button', part: 'drive' },
] as const satisfies readonly { readonly id: string; readonly message: MessageKey;
  readonly kind: 'axis' | 'button'; readonly part: CalibrationPart }[];

type ManualSamples = {
  left: number | null;
  center: number | null;
  right: number | null;
  throttleReleased: number | null;
  throttlePressed: number | null;
  brakeReleased: number | null;
  brakePressed: number | null;
  reverse: number | null;
  drive: number | null;
};

const MANUAL_STEPS = [
  { id: 'steering-left', sample: 'left', message: 'manualSteeringLeft', part: 'steering', binding: 'steering' },
  { id: 'steering-center', sample: 'center', message: 'manualSteeringCenter', part: 'steering', binding: 'steering' },
  { id: 'steering-right', sample: 'right', message: 'manualSteeringRight', part: 'steering', binding: 'steering' },
  { id: 'throttle-released', sample: 'throttleReleased', message: 'manualThrottleReleased', part: 'throttle', binding: 'throttle' },
  { id: 'throttle-pressed', sample: 'throttlePressed', message: 'manualThrottlePressed', part: 'throttle', binding: 'throttle' },
  { id: 'brake-released', sample: 'brakeReleased', message: 'manualBrakeReleased', part: 'brake', binding: 'brake' },
  { id: 'brake-pressed', sample: 'brakePressed', message: 'manualBrakePressed', part: 'brake', binding: 'brake' },
  { id: 'reverse', sample: 'reverse', message: 'manualReverse', part: 'reverse', binding: 'reverse' },
  { id: 'drive', sample: 'drive', message: 'manualDrive', part: 'drive', binding: 'drive' },
] as const satisfies readonly { readonly id: string; readonly sample: keyof ManualSamples;
  readonly message: MessageKey; readonly part: CalibrationPart;
  readonly binding: 'steering' | 'throttle' | 'brake' | 'reverse' | 'drive' }[];

type ControllerKind = 'wheel' | 'gamepad';

/** R/D are required for wheels only; gamepads shift with the D-pad. */
function stepsFor<T extends { readonly id: string }>(steps: readonly T[], kind: ControllerKind): readonly T[] {
  return kind === 'wheel' ? steps : steps.filter(({ id }) => id !== 'reverse' && id !== 'drive');
}

/**
 * Optional steps after the required controls, one per OPTIONAL_BUTTON_KEYS entry and in that
 * order; the stick step is offered on the manual path only. `message` is the prompt shown when
 * the step has no default button; `combo` marks an action that a combination may serve.
 */
const BUTTON_STEPS = [
  { id: 'signal-left', key: 'indicatorLeftButton', message: 'signalLeftStep', part: 'signal-left' },
  { id: 'signal-right', key: 'indicatorRightButton', message: 'signalRightStep', part: 'signal-right' },
  { id: 'look-left', key: 'lookLeftButton', message: 'lookLeftStep', part: 'look' },
  { id: 'look-right', key: 'lookRightButton', message: 'lookRightStep', part: 'look' },
  { id: 'look-back', key: 'lookBackButton', message: 'lookBackStep', part: 'look' },
  { id: 'recenter', key: 'recenterButton', message: 'recenterStep', part: 'recenter' },
  { id: 'pause', key: 'pauseButton', message: 'pauseStep', part: 'pause' },
  { id: 'mirror', key: 'mirrorButton', message: 'mirrorStep', part: 'mirror' },
  { id: 'headlights', key: 'headlightsButton', message: 'headlightsStep', part: 'headlights' },
  { id: 'wipers', key: 'wipersButton', message: 'wipersStep', part: 'wipers' },
  { id: 'seatbelt', key: 'seatbeltButton', message: 'seatbeltStep', part: 'seatbelt', combo: 'seatbelt' },
  { id: 'hazard', key: 'hazardButton', message: 'hazardStep', part: 'hazard', combo: 'hazard' },
  { id: 'ignition', key: 'ignitionButton', message: 'ignitionStep', part: 'ignition', combo: 'ignition' },
  { id: 'acknowledge', key: 'acknowledgeButton', message: 'acknowledgeStep', part: 'acknowledge', combo: 'acknowledge' },
  { id: 'view-camera', key: 'cameraViewButton', message: 'viewCameraStep', part: 'view-camera', combo: 'cameraView' },
  { id: 'view-360', key: 'camera360Button', message: 'view360Step', part: 'view-360', combo: 'camera360' },
  { id: 'view-trajectory', key: 'trajectoryButton', message: 'viewTrajectoryStep', part: 'view-trajectory', combo: 'trajectory' },
  { id: 'view-sensors', key: 'sensorsButton', message: 'viewSensorsStep', part: 'view-sensors', combo: 'sensors' },
  { id: 'view-reversing', key: 'reversingCameraButton', message: 'viewReversingStep', part: 'view-reversing', combo: 'reversingCamera' },
] as const satisfies readonly { readonly id: string; readonly key: OptionalButtonKey;
  readonly message: MessageKey; readonly part: CalibrationPart; readonly combo?: ComboName }[];
const LOOK_STICK_STEP = { id: 'look-stick', part: 'look-stick' } as const;
type ButtonStep = typeof BUTTON_STEPS[number];
type LookStep = ButtonStep | typeof LOOK_STICK_STEP;
type OptionalButtons = Partial<Record<OptionalButtonKey, number>>;

/** Standard-mapping D-pad (up, down, left, right): gear shifting and mirror tilt. */
const DPAD_BUTTONS: ReadonlySet<number> = new Set([12, 13, 14, 15]);

function optionalButtonsOf(source: Partial<ControllerCalibration> | undefined): OptionalButtons {
  const buttons: OptionalButtons = {};
  for (const key of OPTIONAL_BUTTON_KEYS) {
    const value = source?.[key];
    if (value !== undefined) buttons[key] = value;
  }
  return buttons;
}

function withoutOptionalButtons(value: ControllerCalibration): ControllerCalibration {
  const copy: { -readonly [K in keyof ControllerCalibration]?: ControllerCalibration[K] } = { ...value };
  for (const key of OPTIONAL_BUTTON_KEYS) delete copy[key];
  return copy as ControllerCalibration;
}

const CHECK_LABELS: Record<string, MessageKey> = {
  'steering-left': 'checkSteeringLeft', 'steering-center': 'checkSteeringCenter',
  'steering-right': 'checkSteeringRight', 'throttle-released': 'checkThrottleReleased',
  'throttle-pressed': 'checkThrottlePressed', 'brake-released': 'checkBrakeReleased',
  'brake-pressed': 'checkBrakePressed', reverse: 'checkReverse', drive: 'checkDrive',
  throttle: 'checkThrottlePressed', brake: 'checkBrakePressed',
  'signal-left': 'checkSignalLeft', 'signal-right': 'checkSignalRight',
  pause: 'checkPause', mirror: 'checkMirror', headlights: 'checkHeadlights', wipers: 'checkWipers',
  seatbelt: 'checkSeatbelt', hazard: 'checkHazard', ignition: 'checkIgnition',
  acknowledge: 'checkAcknowledge', 'view-camera': 'checkViewCamera', 'view-360': 'checkView360',
  'view-trajectory': 'checkViewTrajectory', 'view-sensors': 'checkViewSensors',
  'view-reversing': 'checkViewReversing',
  'look-left': 'checkLookLeft', 'look-right': 'checkLookRight', 'look-back': 'checkLookBack',
  recenter: 'checkRecenter', 'look-stick': 'checkLookStick',
};

const LOOK_BUTTON_PRESSED = 0.5;
const LOOK_AXIS_MOVED = 0.6;
const LOOK_AXIS_NEUTRAL = 0.2;

function emptyManualSamples(): ManualSamples {
  return {
    left: null, center: null, right: null,
    throttleReleased: null, throttlePressed: null,
    brakeReleased: null, brakePressed: null, reverse: null, drive: null,
  };
}

export function mountCalibration(
  root: HTMLElement, selectedIndex: number,
  getGamepads: () => readonly (Gamepad | null)[],
  onComplete: (value: ControllerCalibration) => void, onCancel: () => void,
  profile?: ControllerProfile,
  options: { readonly paused?: boolean } = {},
): () => void {
  const previousFocus = document.activeElement;
  const listeners = new AbortController();
  const screen = document.createElement('main');
  screen.className = 'screen panel calibration';
  if (options.paused) screen.classList.add('preview-paused');
  screen.setAttribute('role', 'dialog');
  screen.setAttribute('aria-modal', 'true');
  screen.setAttribute('aria-label', vi.calibrationTitle);
  let manualMode = !profile;
  let manualKind: ControllerKind = profile?.kind ?? 'gamepad';
  /** Manual path without a profile: the first good sample may default non-standard pads to wheel. */
  let kindDecided = false;
  let kindTouched = false;
  const profileSteps = stepsFor(PROFILE_STEPS, profile?.kind ?? 'gamepad');
  const manualSteps = () => stepsFor(MANUAL_STEPS, manualKind);
  /** Optional buttons the profile binds by default; Skip on the profile path keeps them. */
  const profileDefaults = optionalButtonsOf(profile?.calibration);
  const modeLabel = () => manualMode ? vi.calibrationModeManual : vi.calibrationModeProfile;
  const { body, context } = createPopupFrame(screen, {
    context: modeLabel(), onClose: onCancel, signal: listeners.signal,
  });
  const heading = document.createElement('div');
  heading.className = 'calibration-heading';
  const title = document.createElement('h1');
  title.className = 'popup-title';
  title.textContent = vi.calibrationTitle;
  const help = document.createElement('p');
  help.className = 'calibration-help';
  help.textContent = manualMode ? vi.calibrationHelp : vi.profileVerificationHelp;
  const error = document.createElement('p');
  error.className = 'popup-callout popup-callout--danger';
  error.setAttribute('role', 'alert');
  error.hidden = true;
  const monitor = document.createElement('pre');
  monitor.setAttribute('aria-label', vi.rawValues);
  const diagnostics = document.createElement('details');
  diagnostics.className = 'calibration-raw';
  const diagnosticLabel = document.createElement('summary');
  diagnosticLabel.textContent = vi.rawValues;
  diagnostics.append(diagnosticLabel, monitor);
  const devicePill = document.createElement('span');
  devicePill.className = 'calibration-device';
  const deviceDot = document.createElement('span');
  deviceDot.className = 'calibration-device-dot';
  deviceDot.setAttribute('aria-hidden', 'true');
  const device = document.createElement('span');
  device.className = 'calibration-device-name';
  device.dataset.calibrationDevice = '';
  devicePill.append(deviceDot, device);
  heading.append(title, help, devicePill);
  const progressCard = document.createElement('div');
  progressCard.className = 'calibration-progress-card';
  const progress = document.createElement('p');
  progress.dataset.captureProgress = '';
  progress.setAttribute('role', 'status');
  const progressTrack = document.createElement('div');
  progressTrack.className = 'calibration-progress';
  progressTrack.setAttribute('aria-hidden', 'true');
  const progressFill = document.createElement('div');
  progressFill.className = 'calibration-progress-fill';
  progressFill.setAttribute('aria-hidden', 'true');
  progressTrack.append(progressFill);
  const lookProgress = document.createElement('p');
  lookProgress.className = 'calibration-look-progress';
  lookProgress.dataset.lookProgress = '';
  lookProgress.hidden = true;
  progressCard.append(progress, progressTrack, lookProgress);
  const illustration = document.createElement('figure');
  illustration.className = 'calibration-figure';
  illustration.dataset.controllerIllustration = '';
  const instruction = document.createElement('p');
  instruction.className = 'calibration-banner';
  instruction.dataset.calibrationStep = '';
  instruction.tabIndex = -1;
  instruction.setAttribute('aria-live', 'polite');
  const manualControls = document.createElement('div');
  manualControls.className = 'calibration-controls';
  manualControls.dataset.manualControls = '';
  const actions = document.createElement('div');
  actions.className = 'calibration-actions';
  const captureRow = document.createElement('div');
  captureRow.className = 'calibration-capture-row';
  actions.append(captureRow);
  const kindLabel = document.createElement('label');
  kindLabel.className = 'calibration-kind';
  kindLabel.textContent = vi.calibrationIllustrationType;
  const kindSelect = document.createElement('select');
  kindSelect.dataset.illustrationKind = '';
  for (const [value, text] of [['gamepad', vi.gamepadIllustration], ['wheel', vi.wheelIllustration]]) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    kindSelect.append(option);
  }
  kindSelect.value = manualKind;
  const kindHint = document.createElement('small');
  kindHint.className = 'calibration-kind-hint';
  kindHint.textContent = vi.calibrationKindHint;
  kindLabel.append(kindSelect, kindHint);
  body.append(heading, error, progressCard);
  if (!profile) body.append(kindLabel);
  body.append(illustration, instruction, manualControls, actions);
  root.append(screen);
  let disposed = false;
  let frame: number | null = null;
  let deviceId: string | null = null;
  let pad: Gamepad | null = null;
  let issue: MessageKey | null = null;
  const template = profile?.calibration;
  let steeringAxis = template?.steeringAxis ?? 0;
  let reverseButton = template?.reverseButton ?? 4;
  let driveButton = template?.driveButton ?? 5;
  let profileIndex = 0;
  let manualIndex = 0;
  let manualSamples = emptyManualSamples();
  let renderedStep: string | null = null;
  let renderedIllustration = '';
  let movementFrames = 0;
  let awaitingRelease = false;
  let profileReady = false;
  let profileBlocked = false;
  let lookIndex = 0;
  let optionalButtons: OptionalButtons = manualMode ? {} : { ...profileDefaults };
  let lookStickX: number | null = null;
  let lookStick: { xAxis: number; yAxis: number } | null = null;
  /** Look capture waits for every button (or stick) to be at rest before taking a new press. */
  let lookArmed = false;
  let lookAxisBaseline: number[] | null = null;
  let lookRejection: MessageKey | null = null;
  const skippedLook = new Set<string>();
  interface PedalDraft { kind: PedalBinding['kind']; index: number; released: number | null; pressed: number | null }
  const throttle: PedalDraft = {
    kind: template?.throttle.kind ?? 'button', index: template?.throttle.index ?? 7,
    released: null, pressed: null,
  };
  const brake: PedalDraft = {
    kind: template?.brake.kind ?? 'button', index: template?.brake.index ?? 6,
    released: null, pressed: null,
  };
  function group(label: string, parent: HTMLElement = manualControls) {
    const fieldset = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = label;
    fieldset.append(legend);
    parent.append(fieldset);
    return fieldset;
  }
  function button(label: string, handler: () => void, parent: HTMLElement = actions) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = label;
    element.addEventListener('click', handler, { signal: listeners.signal });
    parent.append(element);
    return element;
  }
  function numberField(label: string, value: number, change: (index: number) => void, parent: HTMLElement) {
    const element = document.createElement('input');
    element.type = 'number';
    element.min = '0'; element.max = '63'; element.step = '1';
    element.value = String(value);
    const wrapper = document.createElement('label');
    wrapper.textContent = label;
    wrapper.append(element);
    parent.append(wrapper);
    element.addEventListener('change', () => {
      change(element.valueAsNumber);
      refresh();
    }, { signal: listeners.signal });
    return element;
  }
  function resetLook() {
    lookIndex = 0;
    optionalButtons = manualMode ? {} : { ...profileDefaults };
    lookStickX = null;
    lookStick = null;
    lookArmed = false;
    lookAxisBaseline = null;
    lookRejection = null;
    skippedLook.clear();
  }
  function invalidate() {
    resetLook();
    manualSamples = emptyManualSamples();
    throttle.released = throttle.pressed = brake.released = brake.pressed = null;
    profileIndex = 0;
    manualIndex = 0;
    renderedStep = null;
    movementFrames = 0;
    awaitingRelease = false;
    profileReady = false;
  }
  function sample() {
    let next: Gamepad | null;
    try { next = getGamepads()[selectedIndex] ?? null; }
    catch {
      pad = null; issue = 'controllerUnavailable'; invalidate(); return;
    }
    if (!next?.connected) {
      pad = null; issue = 'controllerDisconnected'; invalidate(); return;
    }
    if (deviceId !== null && next.id !== deviceId) {
      invalidate();
      issue = 'controllerReplaced';
      deviceId = next.id;
      pad = next;
      if (profile && !manualMode) profileBlocked = true;
      return;
    }
    if (profileBlocked) {
      pad = next; issue = 'controllerReplaced'; return;
    }
    deviceId = next.id;
    const axes = Array.from({ length: next.axes.length }, (_, index) => next.axes[index]);
    const buttons = Array.from({ length: next.buttons.length }, (_, index) => next.buttons[index]);
    if (!axes.every((value) => value !== undefined && Number.isFinite(value) && Math.abs(value) <= 1) ||
        !buttons.every((value) => value !== undefined && Number.isFinite(value.value) &&
          value.value >= 0 && value.value <= 1)) {
      pad = null; issue = 'controllerInvalid'; invalidate(); return;
    }
    pad = next;
    issue = null;
    if (!profile && !kindDecided) {
      kindDecided = true;
      if (!kindTouched && next.mapping !== 'standard' && manualKind !== 'wheel') {
        manualKind = 'wheel';
        kindSelect.value = 'wheel';
        clearManual();
      }
    }
  }
  function clearManual() {
    resetLook();
    manualSamples = emptyManualSamples();
    throttle.released = throttle.pressed = brake.released = brake.pressed = null;
    manualIndex = 0;
    renderedStep = null;
  }
  function pedalFields(label: string, draft: PedalDraft) {
    const fieldset = group(label);
    const kind = document.createElement('select');
    for (const [value, text] of [['axis', vi.axis], ['button', vi.button]]) {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = text;
      kind.append(option);
    }
    kind.value = draft.kind;
    const wrapper = document.createElement('label');
    wrapper.textContent = `${label} — ${vi.bindingKind}`;
    wrapper.append(kind);
    fieldset.append(wrapper);
    kind.addEventListener('change', () => {
      if (kind.value !== 'axis' && kind.value !== 'button') {
        throw new RangeError('Invalid pedal kind');
      }
      draft.kind = kind.value;
      clearManual();
      refresh();
    }, { signal: listeners.signal });
    numberField(`${label} — ${vi.bindingIndex}`, draft.index, (index) => {
      draft.index = index;
      clearManual();
    }, fieldset);
  }
  function renderManualControls() {
    if (!manualMode) return;
    const step = manualSteps()[manualIndex];
    const stepId = step?.id ?? 'complete';
    if (renderedStep === stepId) return;
    renderedStep = stepId;
    manualControls.replaceChildren();
    if (!step) return;
    switch (step.binding) {
      case 'steering': {
        const fieldset = group(vi.steeringGroup);
        numberField(vi.steeringAxis, steeringAxis, (index) => {
          steeringAxis = index;
          clearManual();
        }, fieldset);
        break;
      }
      case 'throttle':
        pedalFields(vi.throttle, throttle);
        break;
      case 'brake':
        pedalFields(vi.brake, brake);
        break;
      case 'reverse': {
        const fieldset = group(vi.gearsGroup);
        numberField(vi.reverseButton, reverseButton, (index) => {
          reverseButton = index;
          clearManual();
        }, fieldset);
        break;
      }
      case 'drive': {
        const fieldset = group(vi.gearsGroup);
        numberField(vi.driveButton, driveButton, (index) => {
          driveButton = index;
          clearManual();
        }, fieldset);
        break;
      }
    }
  }
  function readManualValue(step: typeof MANUAL_STEPS[number], value: Gamepad): number | null {
    if (step.binding === 'steering') return value.axes[steeringAxis] ?? null;
    if (step.binding === 'throttle' || step.binding === 'brake') {
      const binding = step.binding === 'throttle' ? throttle : brake;
      return binding.kind === 'axis' ? value.axes[binding.index] ?? null
        : value.buttons[binding.index]?.value ?? null;
    }
    const buttonIndex = step.binding === 'reverse' ? reverseButton : driveButton;
    return (value.buttons[buttonIndex]?.value ?? 0) > 0.5 ? 1 : null;
  }
  function captureManualStep() {
    if (!manualMode) return;
    if (manualIndex === manualSteps().length) {
      clearManual();
      issue = null;
      refresh();
      manualCapture.focus();
      return;
    }
    sample();
    const step = manualSteps()[manualIndex];
    const value = step && pad && !issue ? readManualValue(step, pad) : null;
    if (value === null || !Number.isFinite(value)) {
      issue ??= 'controllerControlsMissing';
      refresh();
      return;
    }
    manualSamples[step.sample] = value;
    manualIndex++;
    renderedStep = null;
    refresh();
    if (manualIndex === manualSteps().length) {
      if (currentLookStep()) skip.focus();
      else if (save.disabled) manualCapture.focus();
      else save.focus();
    }
  }
  function selectManual() {
    if (!profile) return;
    manualMode = true;
    manualKind = profile.kind;
    profileBlocked = false;
    clearManual();
    issue = null;
    refresh();
    manualCapture.focus();
  }
  if (!profile) {
    kindSelect.addEventListener('change', () => {
      if (kindSelect.value !== 'wheel' && kindSelect.value !== 'gamepad') {
        throw new RangeError('Invalid illustration kind');
      }
      manualKind = kindSelect.value;
      kindTouched = true;
      clearManual();
      refresh();
    }, { signal: listeners.signal });
  }
  const manualCapture = button(vi.captureCalibrationStep, captureManualStep, captureRow);
  manualCapture.dataset.calibrationCapture = '';
  manualCapture.className = 'primary-action';
  const skip = button(vi.skipLookStep, skipLookStep, captureRow);
  skip.dataset.lookSkip = '';
  skip.className = 'quiet-action';
  if (profile) {
    const fallback = button(vi.useManualCalibration, selectManual);
    fallback.dataset.manualFallback = '';
    fallback.className = 'quiet-action calibration-fallback';
  }
  function captured() {
    return manualMode ? manualIndex === manualSteps().length
      : profileIndex === profileSteps.length;
  }
  function readProfileValue(): number | null {
    if (!profile || !pad || !deviceId) return null;
    const calibration = calibrationForProfile(profile.id, deviceId);
    const step = profileSteps[profileIndex];
    if (!step) return null;
    if (step.kind === 'button') {
      const index = step.id === 'reverse' ? calibration.reverseButton
        : calibration.driveButton;
      const input = index === undefined ? undefined : pad.buttons[index];
      return input ? Number(input.pressed) : null;
    }
    if (step.id === 'steering-left' || step.id === 'steering-right') {
      const raw = pad.axes[calibration.steeringAxis];
      return raw === undefined ? null : normalizeSteering(raw, calibration);
    }
    const binding = step.id === 'throttle' ? calibration.throttle : calibration.brake;
    const raw = binding.kind === 'axis' ? pad.axes[binding.index] :
      pad.buttons[binding.index]?.value;
    return raw === undefined ? null : normalizePedal(raw, binding);
  }
  function updateProfileCheck() {
    if (manualMode || !profile || !pad || issue || profileBlocked ||
        profileIndex >= profileSteps.length) return;
    const step = profileSteps[profileIndex]!;
    let value: number | null;
    try { value = readProfileValue(); }
    catch (error) {
      if (!(error instanceof RangeError)) throw error;
      issue = 'controllerInvalid';
      invalidate();
      return;
    }
    if (value === null) {
      issue = 'controllerControlsMissing';
      invalidate();
      return;
    }
    if (!profileReady) {
      if (Math.abs(value) <= 0.10) profileReady = true;
      return;
    }
    if (awaitingRelease) {
      if (Math.abs(value) <= 0.10) {
        profileIndex++;
        awaitingRelease = false;
        profileReady = false;
      }
      return;
    }
    const moved = step.id === 'steering-left' ? value >= 0.35
      : step.id === 'steering-right' ? value <= -0.35
        : step.kind === 'button' ? value >= 0.5 : value >= 0.35;
    movementFrames = moved ? movementFrames + 1 : 0;
    if (movementFrames >= 3) {
      awaitingRelease = true;
      movementFrames = 0;
    }
  }
  /** The required controls (plus the profile's look stick); optional buttons come from the steps. */
  function baseCalibration(): ControllerCalibration | null {
    if (issue || !pad || !deviceId) return null;
    if (!manualMode && profile) {
      if (profileIndex !== profileSteps.length || awaitingRelease) return null;
      const verified = validateCalibration(calibrationForProfile(profile.id, deviceId));
      return verified && withoutOptionalButtons(verified);
    }
    if (!captured()) return null;
    return validateCalibration({
      version: 3, deviceId, steeringAxis,
      steeringLeft: manualSamples.left, steeringCenter: manualSamples.center,
      steeringRight: manualSamples.right,
      throttle: { ...throttle, released: manualSamples.throttleReleased,
        pressed: manualSamples.throttlePressed },
      brake: { ...brake, released: manualSamples.brakeReleased, pressed: manualSamples.brakePressed },
      ...(manualKind === 'wheel' ? { reverseButton, driveButton } : {}),
    });
  }
  function calibration(): ControllerCalibration | null {
    const base = baseCalibration();
    if (!base) return null;
    if (Object.keys(optionalButtons).length === 0 && !lookStick) return base;
    return validateCalibration({ ...base, ...optionalButtons, ...(lookStick ? { lookStick } : {}) });
  }
  function lookSteps(): readonly LookStep[] {
    return manualMode ? [...BUTTON_STEPS, LOOK_STICK_STEP] : BUTTON_STEPS;
  }
  /** The optional step being captured, or null before the required controls are done or after the last one. */
  function currentLookStep(): LookStep | null {
    if (!captured() || (!manualMode && awaitingRelease) || baseCalibration() === null) return null;
    return lookSteps()[lookIndex] ?? null;
  }
  /** Optional steps already passed and bound (rebound, or a profile default kept with Skip); unreached defaults and skipped unbound ones are not done. */
  function boundLookCount() {
    return lookSteps().filter((step, index) => index < lookIndex &&
      (step.id === 'look-stick' ? lookStick !== null : optionalButtons[step.key] !== undefined)).length;
  }
  function lookComplete() {
    return captured() && lookIndex >= lookSteps().length;
  }
  function advanceLook() {
    lookIndex++;
    lookArmed = false;
    lookAxisBaseline = null;
    lookRejection = null;
    if (lookIndex >= lookSteps().length) {
      refresh();
      if (!save.disabled) save.focus();
    }
  }
  function skipLookStep() {
    const step = currentLookStep();
    if (!step) return;
    skippedLook.add(step.id);
    lookStickX = null;
    advanceLook();
    refresh();
  }
  /**
   * Why `index` cannot be bound at optional step `stepIndex`. Earlier optional steps (bound or
   * kept defaults) and the required controls are in use; a later step's not-yet-reached default
   * is not, and is displaced by the binding.
   */
  function buttonConflict(
    index: number, stepIndex: number, base: ControllerCalibration, value: Gamepad,
  ): MessageKey | null {
    if (index === 0) return 'lookButtonParkingBrake';
    if (value.mapping === 'standard' && DPAD_BUTTONS.has(index)) return 'buttonDpadReserved';
    // R3 and Menu hold the combinations of a standard pad: binding one to an action they serve
    // would silently end its combination for the others.
    const step = BUTTON_STEPS[stepIndex];
    if (step && 'combo' in step && value.mapping === 'standard' && base.reverseButton === undefined
      && base.driveButton === undefined) {
      if (index === CHORD_MODIFIER_BUTTON) return 'buttonChordReserved';
      if (index === VIEW_MODIFIER_BUTTON) return 'buttonViewChordReserved';
    }
    const used = new Set<number>();
    for (const earlier of BUTTON_STEPS.slice(0, stepIndex)) {
      const bound = optionalButtons[earlier.key];
      if (bound !== undefined) used.add(bound);
    }
    for (const bound of [base.reverseButton, base.driveButton]) if (bound !== undefined) used.add(bound);
    for (const pedal of [base.throttle, base.brake]) if (pedal.kind === 'button') used.add(pedal.index);
    return used.has(index) ? 'lookButtonInUse' : null;
  }
  function bindOptional(step: ButtonStep, index: number) {
    const next: OptionalButtons = { ...optionalButtons };
    for (const later of BUTTON_STEPS.slice(lookIndex + 1)) {
      if (next[later.key] === index) delete next[later.key];
    }
    next[step.key] = index;
    optionalButtons = next;
  }
  function updateLookCheck() {
    const step = currentLookStep();
    const base = baseCalibration();
    if (!step || !pad || !base) return;
    if (step.id === 'look-stick') { updateLookStickCheck(pad, base); return; }
    const pressed = pad.buttons.findIndex((input) => input.value >= LOOK_BUTTON_PRESSED);
    if (!lookArmed) {
      if (pressed === -1) lookArmed = true;
      return;
    }
    if (pressed === -1) return;
    lookArmed = false;
    lookRejection = buttonConflict(pressed, lookIndex, base, pad);
    if (lookRejection) return;
    bindOptional(step, pressed);
    advanceLook();
  }
  function updateLookStickCheck(value: Gamepad, base: ControllerCalibration) {
    const axes = Array.from({ length: value.axes.length }, (_, index) => value.axes[index] ?? 0);
    if (!lookAxisBaseline || lookAxisBaseline.length !== axes.length) {
      lookAxisBaseline = axes;
      return;
    }
    const baseline = lookAxisBaseline;
    const deltas = axes.map((axis, index) => Math.abs(axis - (baseline[index] ?? 0)));
    if (!lookArmed) {
      if (deltas.every((delta) => delta <= LOOK_AXIS_NEUTRAL)) lookArmed = true;
      return;
    }
    let moved = -1;
    deltas.forEach((delta, index) => {
      if (index === lookStickX || delta < LOOK_AXIS_MOVED) return;
      if (moved === -1 || delta > deltas[moved]!) moved = index;
    });
    if (moved === -1) return;
    lookArmed = false;
    const reserved = new Set<number>([base.steeringAxis]);
    for (const pedal of [base.throttle, base.brake]) if (pedal.kind === 'axis') reserved.add(pedal.index);
    if (reserved.has(moved)) { lookRejection = 'lookAxisInUse'; return; }
    lookRejection = null;
    if (lookStickX === null) { lookStickX = moved; return; }
    lookStick = { xAxis: lookStickX, yAxis: moved };
    lookStickX = null;
    advanceLook();
  }
  const save = button(vi.saveCalibration, () => {
    sample();
    const value = calibration();
    if (!value) { issue ??= 'invalidCalibration'; refresh(); return; }
    onComplete(value);
  });
  save.className = 'primary-action';
  button(vi.cancel, onCancel).className = 'quiet-action';
  const checklist = document.createElement('div');
  checklist.className = 'calibration-checklist';
  const checklistToggle = document.createElement('button');
  checklistToggle.type = 'button';
  checklistToggle.textContent = vi.calibrationChecklist;
  checklistToggle.dataset.checklistToggle = '';
  checklistToggle.setAttribute('aria-expanded', 'false');
  checklistToggle.setAttribute('aria-controls', 'calibration-checklist-list');
  const checklistList = document.createElement('ol');
  checklistList.id = 'calibration-checklist-list';
  checklistList.dataset.checklist = '';
  checklistList.hidden = true;
  checklistToggle.addEventListener('click', () => {
    const open = checklistList.hidden;
    checklistList.hidden = !open;
    checklistToggle.setAttribute('aria-expanded', String(open));
  }, { signal: listeners.signal });
  checklist.append(checklistToggle, checklistList);
  let renderedChecklist = '';
  function lookBinding(id: string): string {
    if (id === 'look-stick') return lookStick ? `${vi.axis} ${lookStick.xAxis} / ${lookStick.yAxis}` : '';
    const value = optionalButtons[BUTTON_STEPS.find((step) => step.id === id)!.key];
    return value === undefined ? '' : `${vi.button} ${value}`;
  }
  function renderChecklist() {
    const ids = (manualMode ? manualSteps() : profileSteps).map(({ id }) => id);
    const done = manualMode ? manualIndex : profileIndex;
    const current = currentLookStep()?.id;
    const rows = [...ids, ...lookSteps().map(({ id }) => id)].map((id, index) => {
      let state = 'pending';
      let detail = '';
      if (index < ids.length) state = index < done ? 'recorded' : index === done ? 'current' : 'pending';
      else if (id === current) state = 'current';
      // Only passed steps show a binding: a profile default not yet reached is still pending,
      // and one kept with Skip is recorded rather than skipped.
      else if (index - ids.length < lookIndex && lookBinding(id)) {
        state = 'recorded';
        detail = lookBinding(id);
      } else if (skippedLook.has(id)) state = 'skipped';
      const tagText = { recorded: vi.checklistRecorded, current: vi.checklistCurrent,
        pending: vi.checklistPending, skipped: vi.checklistSkipped }[state]!;
      return { id, state, tag: detail ? `${tagText} · ${detail}` : tagText };
    });
    const key = rows.map((row) => `${row.id}:${row.state}:${row.tag}`).join('|');
    if (key === renderedChecklist) return;
    renderedChecklist = key;
    checklistList.replaceChildren(...rows.map((row) => {
      const item = document.createElement('li');
      item.dataset.checkStep = row.id;
      item.dataset.checkState = row.state;
      const label = document.createElement('span');
      label.textContent = vi[CHECK_LABELS[row.id]!];
      const tag = document.createElement('span');
      tag.className = 'calibration-check-tag';
      tag.textContent = row.tag;
      item.append(label, tag);
      return item;
    }));
  }
  body.append(checklist, diagnostics);
  function setText(node: HTMLElement, value: string) {
    if (node.textContent !== value) node.textContent = value;
  }
  function refresh() {
    const value = calibration();
    const message = issue ?? lookRejection ??
      (captured() && value === null ? 'invalidCalibration' : null);
    const lookStep = currentLookStep();
    setText(error, message ? vi[message] : '');
    error.hidden = !message;
    const deviceText = deviceId === null || issue === 'controllerDisconnected'
      ? vi.controllerDisconnected : deviceId;
    setText(device, deviceText);
    if (device.title !== deviceText) device.title = deviceText;
    deviceDot.dataset.state = pad && !issue ? 'ok' : 'warn';
    const contextText = context.lastChild;
    if (contextText && contextText.textContent !== modeLabel()) contextText.textContent = modeLabel();
    const activeProfile = !manualMode && profile;
    const completed = manualMode ? manualIndex : profileIndex;
    const total = manualMode ? manualSteps().length : profileSteps.length;
    setText(progress, `${vi.capturedProgress}: ${completed} / ${total}`);
    progressFill.style.width = `${Math.round(completed / total * 100)}%`;
    const lookShown = lookStep !== null || (lookComplete() && value !== null);
    lookProgress.hidden = !lookShown;
    setText(lookProgress, lookShown
      ? `${vi.lookStepsProgress}: ${boundLookCount()} / ${lookSteps().length}` : '');
    help.textContent = manualMode ? vi.calibrationHelp : vi.profileVerificationHelp;
    let tone: 'prompt' | 'waiting' | 'complete' = 'prompt';
    if (manualMode) {
      const step = manualSteps()[manualIndex];
      setText(instruction, step ? vi[step.message] : lookInstruction(lookStep)
        ?? vi.manualCalibrationComplete);
      instruction.dataset.calibrationStep = step?.id ?? lookStep?.id ?? 'complete';
      const restart = !step && captured() && value === null;
      manualCapture.hidden = !step && !restart;
      manualCapture.textContent = restart ? vi.restartCalibration : vi.captureCalibrationStep;
      manualCapture.disabled = pad === null || issue !== null;
      kindLabel.hidden = Boolean(profile);
      renderManualControls();
      if (step) renderIllustration(manualKind, step.part, steeringDirection(step.id));
      else if (lookStep) renderIllustration(manualKind, lookStep.part);
      else { renderIllustration(manualKind, 'steering', undefined, true);
        tone = value !== null ? 'complete' : 'prompt';
      }
    } else if (activeProfile) {
      const step = profileSteps[profileIndex];
      setText(instruction, !step
        ? lookInstruction(lookStep) ?? vi.profileVerificationComplete
        : awaitingRelease ? vi.profileRelease : vi[step.message]);
      if (step) {
        instruction.dataset.calibrationStep = step.id;
        renderIllustration(profile.kind, step.part, steeringDirection(step.id));
        if (awaitingRelease) tone = 'waiting';
      } else {
        instruction.dataset.calibrationStep = lookStep?.id ?? 'complete';
        if (lookStep) renderIllustration(profile.kind, lookStep.part);
        else { renderIllustration(profile.kind, 'steering', undefined, true); tone = 'complete'; }
      }
      manualCapture.hidden = true;
      kindLabel.hidden = true;
      renderManualControls();
    }
    if (instruction.dataset.tone !== tone) instruction.dataset.tone = tone;
    const fallback = screen.querySelector<HTMLButtonElement>('[data-manual-fallback]');
    if (fallback) fallback.hidden = manualMode;
    skip.hidden = lookStep === null;
    save.disabled = value === null;
    manualCapture.disabled = manualCapture.disabled || pad === null || issue !== null;
    if (save.disabled && document.activeElement === save) instruction.focus();
    if (manualCapture.disabled && document.activeElement === manualCapture) instruction.focus();
    if (skip.hidden && document.activeElement === skip) instruction.focus();
    renderChecklist();
  }
  /** The combination that already serves `action` with the buttons bound so far, or null. */
  function combinationFor(action: ComboName): string | null {
    const value = calibration();
    if (!value || !pad) return null;
    const label = controlLabel(action, {
      source: 'gamepad', kind: manualMode ? manualKind : profile!.kind, calibration: value, lamps: null,
      switches: switchBinding(value, pad.mapping === 'standard', claimedButtons(value)),
    });
    return label.keyboardOnly ? null : label.text;
  }
  function lookInstruction(step: LookStep | null): string | null {
    if (!step) return lookComplete() && calibration() !== null ? vi.lookSetupComplete : null;
    if (step.id === 'look-stick') return lookStickX === null ? vi.lookStickHorizontal : vi.lookStickVertical;
    const bound = optionalButtons[step.key];
    if (bound === undefined) {
      const combination = 'combo' in step ? combinationFor(step.combo) : null;
      return combination === null ? vi[step.message]
        : `${vi[CHECK_LABELS[step.id]!]}: ${vi.comboButtonStep.replaceAll('{button}', combination)}`;
    }
    const name = bound === (XBOX_BUTTONS as Partial<Record<OptionalButtonKey, number>>)[step.key] ? (XBOX_BUTTON_NAMES[step.key] ?? `${vi.button} ${bound}`) : `${vi.button} ${bound}`;
    return `${vi[CHECK_LABELS[step.id]]}: ${vi.defaultButtonStep.replaceAll('{button}', name)}`;
  }
  function steeringDirection(stepId: string): 'left' | 'right' | undefined {
    return stepId === 'steering-left' ? 'left' : stepId === 'steering-right' ? 'right' : undefined;
  }
  function renderIllustration(
    kind: ControllerKind, part: CalibrationPart, direction?: 'left' | 'right', idle = false,
  ) {
    const key = `${kind}:${part}:${direction ?? ''}:${idle}`;
    if (renderedIllustration === key) return;
    illustration.replaceChildren(createControllerIllustration(kind, part, { direction, idle }));
    renderedIllustration = key;
  }
  function tick() {
    if (disposed) return;
    sample();
    updateProfileCheck();
    updateLookCheck();
    if (diagnostics.open) monitor.textContent = pad ? `${pad.id}\n` +
      pad.axes.map((value, index) => `${vi.axis} ${index}: ${value.toFixed(3)}`).join(' · ') + '\n' +
      pad.buttons.map((value, index) => `${vi.button} ${index}: ${value.value.toFixed(3)}`).join(' · ') : '';
    refresh();
    frame = window.requestAnimationFrame(tick);
  }
  function onDisconnected(event: GamepadEvent) {
    if (event.gamepad.index !== selectedIndex) return;
    pad = null; issue = 'controllerDisconnected'; invalidate(); refresh();
  }
  window.addEventListener('gamepaddisconnected', onDisconnected, { signal: listeners.signal });
  trapFocus(screen, onCancel, listeners.signal);
  sample();
  refresh();
  frame = window.requestAnimationFrame(tick);
  if (manualMode && !manualCapture.disabled) manualCapture.focus();
  else instruction.focus();
  return () => {
    if (disposed) return;
    disposed = true;
    if (frame !== null) window.cancelAnimationFrame(frame);
    listeners.abort();
    screen.remove();
    if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
  };
}
