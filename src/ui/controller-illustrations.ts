import { vi } from '../messages';

export type CalibrationPart =
  'steering' | 'throttle' | 'brake' | 'reverse' | 'drive' | 'look' | 'look-stick'
  | 'signal-left' | 'signal-right' | 'recenter' | 'pause' | 'mirror' | 'headlights' | 'wipers'
  | 'seatbelt' | 'hazard' | 'ignition' | 'acknowledge'
  | 'view-camera' | 'view-360' | 'view-trajectory' | 'view-sensors' | 'view-reversing';

export interface IllustrationOptions {
  /** Steering direction being asked for; drawn as an arrow (gamepad) or wheel rotation (wheel). */
  readonly direction?: 'left' | 'right';
  /** Guide mode: show callout labels with leader lines. */
  readonly labels?: boolean;
  /** Highlight nothing (after completion, and in guide mode). */
  readonly idle?: boolean;
}

const PART_LABELS: Readonly<Record<CalibrationPart, string>> = {
  steering: vi.calibrationPartSteering,
  throttle: vi.calibrationPartThrottle,
  brake: vi.calibrationPartBrake,
  reverse: vi.calibrationPartReverse,
  drive: vi.calibrationPartDrive,
  look: vi.calibrationPartLook,
  'look-stick': vi.calibrationPartLookStick,
  'signal-left': vi.calibrationPartSignalLeft,
  'signal-right': vi.calibrationPartSignalRight,
  recenter: vi.calibrationPartRecenter,
  pause: vi.calibrationPartPause,
  mirror: vi.calibrationPartMirror,
  headlights: vi.calibrationPartHeadlights,
  wipers: vi.calibrationPartWipers,
  seatbelt: vi.calibrationPartSeatbelt,
  hazard: vi.calibrationPartHazard,
  ignition: vi.calibrationPartIgnition,
  acknowledge: vi.calibrationPartAcknowledge,
  'view-camera': vi.calibrationPartViewCamera,
  'view-360': vi.calibrationPartView360,
  'view-trajectory': vi.calibrationPartViewTrajectory,
  'view-sensors': vi.calibrationPartViewSensors,
  'view-reversing': vi.calibrationPartViewReversing,
};

const WHEEL_TURN_DEGREES = 36;
let illustrationCounter = 0;

/** A guide callout: text plus a short leader (x, y pairs; more than two bend it, none for a combination) to the part it names. */
function callout(
  enabled: boolean, text: string, x: number, y: number, anchor: 'start' | 'middle' | 'end',
  line: readonly number[],
): string {
  if (!enabled) return '';
  const points = [];
  for (let i = 0; i + 1 < line.length; i += 2) points.push(`${line[i]},${line[i + 1]}`);
  return `${points.length ? `<polyline class="ci-leader" fill="none" points="${points.join(' ')}"/>` : ''}
    <text class="ci-label ci-callout" data-guide-label x="${x}" y="${y}" text-anchor="${anchor}">${text}</text>`;
}

/** In-shape text: becomes a guide label only in guide mode. */
function shapeText(
  labels: boolean, text: string, x: number, y: number, size: number, extra = '',
): string {
  return `<text class="ci-label" ${labels ? 'data-guide-label ' : ''}x="${x}" y="${y}" text-anchor="middle" font-size="${size}"${extra}>${text}</text>`;
}

/** A view combination: Menu plus one D-pad direction. */
function viewRing(part: CalibrationPart, cx: number, cy: number): string {
  return `<g data-part="${part}" transform="translate(190 124)">
      <circle class="ci-ring" cx="${cx}" cy="${cy}" r="9"/>
      <rect class="ci-ring" x="8" y="-30" width="14" height="8" rx="4"/>
    </g>`;
}

function gamepadMarkup(options: IllustrationOptions, labels: boolean): string {
  const { direction } = options;
  const stickX = 124 + (direction === 'left' ? -7 : direction === 'right' ? 7 : 0);
  const cue = direction === 'left'
    ? '<polygon data-direction-cue="left" class="ci-cue" points="-35,0 -27,-6 -27,6"/>'
    : direction === 'right'
      ? '<polygon data-direction-cue="right" class="ci-cue" points="35,0 27,-6 27,6"/>'
      : '';
  return `
    <g data-part="brake">
      <rect class="ci-part" x="92" y="18" width="62" height="24" rx="6"/>
      ${shapeText(labels, vi.illusBrakeTrigger, 123, 34, 9)}
    </g>
    <g data-part="throttle">
      <rect class="ci-part" x="226" y="18" width="62" height="24" rx="6"/>
      ${shapeText(labels, vi.illusThrottleTrigger, 257, 34, 9)}
    </g>
    <g data-part="signal-left">
      <rect class="ci-part" x="92" y="47" width="62" height="15" rx="7.5"/>
      <text class="ci-label" x="123" y="58" text-anchor="middle" font-size="10">←</text>
    </g>
    <g data-part="signal-right">
      <rect class="ci-part" x="226" y="47" width="62" height="15" rx="7.5"/>
      <text class="ci-label" x="257" y="58" text-anchor="middle" font-size="10">→</text>
    </g>
    <path class="ci-body" d="M96 68 H284 C304 68 316 84 326 122 L336 164 C341 182 325 196 309 186 L274 162 C266 156 256 154 246 154 H134 C124 154 114 156 106 162 L71 186 C55 196 39 182 44 164 L54 122 C64 84 76 68 96 68 Z"/>
    <g data-part="steering" transform="translate(${stickX} 112)">
      <circle class="ci-part" r="24"/>
      ${cue}
    </g>
    <g class="ci-decor" transform="translate(190 124)">
      <rect class="ci-dpad" x="-4" y="-13" width="8" height="26" rx="2.5"/>
      <rect class="ci-dpad" x="-13" y="-4" width="26" height="8" rx="2.5"/>
    </g>
    <g data-part="pause">
      <rect class="ci-part" x="168" y="94" width="14" height="8" rx="4"/>
    </g>
    <g data-part="mirror">
      <rect class="ci-part" x="198" y="94" width="14" height="8" rx="4"/>
    </g>
    <g data-part="headlights" transform="translate(${stickX} 112)">
      <circle class="ci-ring" r="30"/>
    </g>
    <g data-part="wipers" transform="translate(${stickX} 112)">
      <circle class="ci-ring" r="30"/>
    </g>
    <g data-part="seatbelt" transform="translate(190 124)">
      <circle class="ci-ring" cx="-9" cy="0" r="9"/>
    </g>
    <g data-part="hazard" transform="translate(190 124)">
      <circle class="ci-ring" cx="0" cy="-9" r="9"/>
    </g>
    <g data-part="ignition" transform="translate(190 124)">
      <circle class="ci-ring" cx="9" cy="0" r="9"/>
    </g>
    <g data-part="acknowledge" transform="translate(190 124)">
      <circle class="ci-ring" cx="0" cy="9" r="9"/>
    </g>
    ${viewRing('view-camera', 0, -9)}
    ${viewRing('view-360', 9, 0)}
    ${viewRing('view-trajectory', -9, 0)}
    ${viewRing('view-sensors', 0, 9)}
    <g data-part="recenter" transform="translate(226 133)">
      <circle class="ci-ring" r="18"/>
    </g>
    <g data-part="look-stick" transform="translate(226 133)">
      <circle class="ci-part" r="13"/>
    </g>
    <g data-part="look" transform="translate(268 114)">
      <circle class="ci-part ci-face" cx="0" cy="-16" r="7.5"/>
      <circle class="ci-part ci-face" cx="-17" cy="0" r="7.5"/>
      <circle class="ci-part ci-face" cx="17" cy="0" r="7.5"/>
      <text class="ci-face-letter" x="0" y="-13" text-anchor="middle" font-size="9">Y</text>
      <text class="ci-face-letter" x="-17" y="3" text-anchor="middle" font-size="9">X</text>
      <text class="ci-face-letter" x="17" y="3" text-anchor="middle" font-size="9">B</text>
    </g>
    <g data-part="view-reversing" transform="translate(268 114)">
      <circle class="ci-ring" cx="0" cy="-16" r="10"/>
    </g>
    <g data-part="handbrake" class="ci-decor" transform="translate(268 114)">
      <circle class="ci-face" cx="0" cy="16" r="7.5"/>
      <text class="ci-face-letter" x="0" y="19" text-anchor="middle" font-size="9">A</text>
    </g>
    ${callout(labels, vi.guideSteer, 4, 112, 'start', [30, 108, 98, 112])}
    ${callout(labels, vi.guideSignals, 190, 13, 'middle', [154, 54, 190, 24, 226, 54])}
    ${callout(labels, vi.guidePauseMirror, 150, 84, 'middle', [175, 88, 175, 94])}
    ${callout(labels, vi.guideRecenter, 376, 196, 'end', [312, 192, 240, 152])}
    ${callout(labels, vi.guideLamps, 4, 176, 'start', [62, 170, 108, 134])}
    ${callout(labels, vi.guideLookFace, 376, 78, 'end', [340, 82, 290, 104])}
    ${callout(labels, vi.guideShifter, 190, 208, 'middle', [190, 196, 190, 138])}
    ${callout(labels, vi.guideViews, 4, 226, 'start', [])}
    ${callout(labels, vi.guideConfirm, 376, 226, 'end', [])}
    ${callout(labels, vi.guideHandbrake, 376, 150, 'end', [312, 146, 277, 133])}
    ${callout(labels, vi.guideLook, 376, 38, 'end', [350, 44, 240, 86, 231, 120])}`;
}

function wheelMarkup(options: IllustrationOptions, labels: boolean): string {
  const { direction } = options;
  const rotate = direction === 'left' ? ` rotate(${-WHEEL_TURN_DEGREES})`
    : direction === 'right' ? ` rotate(${WHEEL_TURN_DEGREES})` : '';
  const cue = direction === 'left'
    ? `<g data-direction-cue="left" class="ci-cue" transform="translate(124 102)">
        <path class="ci-cue-line" d="M-74 -16 C-82 0 -82 22 -70 38"/>
        <polygon points="-76,39 -65,43 -67,31"/></g>`
    : direction === 'right'
      ? `<g data-direction-cue="right" class="ci-cue" transform="translate(124 102)">
        <path class="ci-cue-line" d="M74 -16 C82 0 82 22 70 38"/>
        <polygon points="76,39 65,43 67,31"/></g>`
      : '';
  return `
    <line class="ci-body ci-floor" x1="36" y1="186" x2="344" y2="186"/>
    <g data-part="steering" transform="translate(124 102)${rotate}">
      <circle class="ci-part ci-rim" r="58"/>
      <rect class="ci-mark" x="-3" y="-63" width="6" height="12" rx="2"/>
      <path class="ci-spoke" d="M0 -54V-16M-46 26L-14 8M46 26L14 8"/>
      <circle class="ci-hub" r="19"/>
    </g>
    ${cue}
    <g data-part="look" transform="translate(124 102)">
      <circle class="ci-part ci-face" cx="0" cy="-8" r="3.6"/>
      <circle class="ci-part ci-face" cx="-8" cy="0" r="3.6"/>
      <circle class="ci-part ci-face" cx="8" cy="0" r="3.6"/>
      <circle class="ci-part ci-face" cx="0" cy="8" r="3.6"/>
    </g>
    <g data-part="reverse" transform="translate(222 62)">
      <rect class="ci-part" width="32" height="30" rx="5"/>
      <text class="ci-label" x="16" y="20" text-anchor="middle" font-size="13">R</text>
    </g>
    <g data-part="drive" transform="translate(278 62)">
      <rect class="ci-part" width="32" height="30" rx="5"/>
      <text class="ci-label" x="16" y="20" text-anchor="middle" font-size="13">D</text>
    </g>
    <g data-part="signal-left" transform="translate(204 24)">
      <rect class="ci-part" width="26" height="18" rx="4"/>
      <text class="ci-label" x="13" y="13" text-anchor="middle" font-size="11">←</text>
    </g>
    <g data-part="signal-right" transform="translate(238 24)">
      <rect class="ci-part" width="26" height="18" rx="4"/>
      <text class="ci-label" x="13" y="13" text-anchor="middle" font-size="11">→</text>
    </g>
    <g data-part="pause" transform="translate(272 24)">
      <rect class="ci-part" width="26" height="18" rx="4"/>
    </g>
    <g data-part="mirror" transform="translate(306 24)">
      <rect class="ci-part" width="26" height="18" rx="4"/>
    </g>
    <g data-part="headlights" transform="translate(272 24)">
      <rect class="ci-part" width="26" height="18" rx="4"/>
    </g>
    <g data-part="wipers" transform="translate(306 24)">
      <rect class="ci-part" width="26" height="18" rx="4"/>
    </g>
    <g data-part="seatbelt" transform="translate(100 18)">
      <rect class="ci-part" width="26" height="18" rx="4"/>
    </g>
    <g data-part="hazard" transform="translate(134 18)">
      <rect class="ci-part" width="26" height="18" rx="4"/>
    </g>
    <g data-part="ignition" transform="translate(168 18)">
      <rect class="ci-part" width="26" height="18" rx="4"/>
    </g>
    <g data-part="acknowledge" transform="translate(66 18)">
      <rect class="ci-part" width="26" height="18" rx="4"/>
    </g>
    <g data-part="view-camera" transform="translate(204 104)">
      <rect class="ci-part" width="26" height="18" rx="4"/>
    </g>
    <g data-part="view-360" transform="translate(238 104)">
      <rect class="ci-part" width="26" height="18" rx="4"/>
    </g>
    <g data-part="view-trajectory" transform="translate(272 104)">
      <rect class="ci-part" width="26" height="18" rx="4"/>
    </g>
    <g data-part="view-sensors" transform="translate(306 104)">
      <rect class="ci-part" width="26" height="18" rx="4"/>
    </g>
    <g data-part="view-reversing" transform="translate(340 104)">
      <rect class="ci-part" width="26" height="18" rx="4"/>
    </g>
    <g data-part="brake" transform="translate(226 134) rotate(-8 18 25)">
      <rect class="ci-part" width="36" height="46" rx="4"/>
      ${shapeText(labels, vi.illusBrakePedal, 18, 27, 8)}
    </g>
    <g data-part="throttle" transform="translate(274 134) rotate(8 18 25)">
      <rect class="ci-part" width="36" height="46" rx="4"/>
      ${shapeText(labels, vi.illusThrottlePedal, 18, 27, 9)}
    </g>
    ${callout(labels, vi.guideSteer, 4, 28, 'start', [24, 32, 76, 62])}
    ${callout(labels, vi.guideWheelExtras, 376, 14, 'end', [285, 18, 285, 24])}
    ${callout(labels, 'R / D', 266, 56, 'middle', [266, 59, 266, 62])}
    ${callout(labels, vi.guideLook, 124, 208, 'middle', [124, 196, 124, 118])}`;
}

export function createControllerIllustration(
  kind: 'wheel' | 'gamepad', part: CalibrationPart, options: IllustrationOptions = {},
): SVGSVGElement {
  // The wheel has no right stick: its look buttons are the only look part.
  // Recenter on the wheel is one of the look buttons; reverse/drive have no gamepad part.
  const effectivePart: CalibrationPart | 'none' =
    kind === 'wheel' && (part === 'look-stick' || part === 'recenter') ? 'look'
      : kind === 'gamepad' && (part === 'reverse' || part === 'drive') ? 'none' : part;
  const idle = options.idle === true || effectivePart === 'none';
  const filterId = `ci-glow-${illustrationCounter++}`;
  const labels = options.labels === true;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  // The guide figure of a gamepad has one more row: what R3 and Menu do together with the D-pad.
  svg.setAttribute('viewBox', kind === 'gamepad' && labels ? '0 0 380 232' : '0 0 380 215');
  svg.setAttribute('role', 'img');
  const kindLabel = kind === 'wheel' ? vi.wheelIllustration : vi.gamepadIllustration;
  svg.setAttribute('aria-label', idle
    ? `${vi.controllerIllustration} — ${kindLabel}`
    : `${vi.controllerIllustration} — ${kindLabel} — ${PART_LABELS[effectivePart]}`);
  svg.setAttribute('data-controller-kind', kind);
  svg.setAttribute('data-highlighted-part', idle ? 'none' : effectivePart);
  svg.classList.add('controller-illustration');
  svg.innerHTML = `<defs>
      <filter id="${filterId}" x="-35%" y="-35%" width="170%" height="170%">
        <feGaussianBlur stdDeviation="5" result="blur"/>
        <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
    </defs>${kind === 'wheel' ? wheelMarkup(options, labels) : gamepadMarkup(options, labels)}`;
  if (!idle) {
    svg.querySelectorAll(`[data-part="${effectivePart}"]`).forEach((element) => {
      element.setAttribute('data-active', 'true');
      element.setAttribute('filter', `url(#${filterId})`);
      // Controls that share a place are drawn on each other: the active one goes on top. The wheel
      // stays below its look buttons.
      if (effectivePart !== 'steering') element.parentNode!.append(element);
    });
  }
  return svg;
}
