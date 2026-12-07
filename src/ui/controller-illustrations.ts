import { vi } from '../messages';

export type CalibrationPart =
  'steering' | 'throttle' | 'brake' | 'reverse' | 'drive' | 'look' | 'look-stick';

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
};

const WHEEL_TURN_DEGREES = 36;
let illustrationCounter = 0;

/** A guide callout: text plus a short leader (x, y pairs; more than two bend it) to the part it names. */
function callout(
  enabled: boolean, text: string, x: number, y: number, anchor: 'start' | 'middle' | 'end',
  line: readonly number[],
): string {
  if (!enabled) return '';
  const points = [];
  for (let i = 0; i + 1 < line.length; i += 2) points.push(`${line[i]},${line[i + 1]}`);
  return `<polyline class="ci-leader" fill="none" points="${points.join(' ')}"/>
    <text class="ci-label ci-callout" data-guide-label x="${x}" y="${y}" text-anchor="${anchor}">${text}</text>`;
}

/** In-shape text: becomes a guide label only in guide mode. */
function shapeText(
  labels: boolean, text: string, x: number, y: number, size: number, extra = '',
): string {
  return `<text class="ci-label" ${labels ? 'data-guide-label ' : ''}x="${x}" y="${y}" text-anchor="middle" font-size="${size}"${extra}>${text}</text>`;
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
    <g data-part="reverse">
      <rect class="ci-part" x="96" y="47" width="54" height="16" rx="8"/>
      <text class="ci-label" x="123" y="58.5" text-anchor="middle" font-size="10">R</text>
    </g>
    <g data-part="drive">
      <rect class="ci-part" x="230" y="47" width="54" height="16" rx="8"/>
      <text class="ci-label" x="257" y="58.5" text-anchor="middle" font-size="10">D</text>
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
    <g data-part="look-stick" transform="translate(226 133)">
      <circle class="ci-part" r="13"/>
    </g>
    <g data-part="look" transform="translate(268 114)">
      <circle class="ci-part ci-face" cx="0" cy="-16" r="7.5"/>
      <circle class="ci-part ci-face" cx="-17" cy="0" r="7.5"/>
      <circle class="ci-part ci-face" cx="17" cy="0" r="7.5"/>
      <circle class="ci-part ci-face" cx="0" cy="16" r="7.5"/>
    </g>
    ${callout(labels, vi.guideSteer, 4, 112, 'start', [30, 108, 98, 112])}
    ${callout(labels, 'R / D', 190, 13, 'middle', [190, 17, 190, 55])}
    ${callout(labels, vi.guideShifter, 190, 208, 'middle', [190, 196, 190, 138])}
    ${callout(labels, vi.guideHandbrake, 376, 208, 'end', [340, 196, 276, 134])}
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
    <g data-part="brake" transform="translate(226 134) rotate(-8 18 25)">
      <rect class="ci-part" width="36" height="46" rx="4"/>
      ${shapeText(labels, vi.illusBrakePedal, 18, 27, 8)}
    </g>
    <g data-part="throttle" transform="translate(274 134) rotate(8 18 25)">
      <rect class="ci-part" width="36" height="46" rx="4"/>
      ${shapeText(labels, vi.illusThrottlePedal, 18, 27, 9)}
    </g>
    ${callout(labels, vi.guideSteer, 4, 28, 'start', [24, 32, 76, 62])}
    ${callout(labels, 'R / D', 266, 48, 'middle', [266, 52, 266, 62])}
    ${callout(labels, vi.guideLook, 124, 208, 'middle', [124, 196, 124, 118])}`;
}

export function createControllerIllustration(
  kind: 'wheel' | 'gamepad', part: CalibrationPart, options: IllustrationOptions = {},
): SVGSVGElement {
  // The wheel has no right stick: its look buttons are the only look part.
  const effectivePart: CalibrationPart = kind === 'wheel' && part === 'look-stick' ? 'look' : part;
  const filterId = `ci-glow-${illustrationCounter++}`;
  const labels = options.labels === true;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 380 215');
  svg.setAttribute('role', 'img');
  const kindLabel = kind === 'wheel' ? vi.wheelIllustration : vi.gamepadIllustration;
  svg.setAttribute('aria-label', options.idle
    ? `${vi.controllerIllustration} — ${kindLabel}`
    : `${vi.controllerIllustration} — ${kindLabel} — ${PART_LABELS[effectivePart]}`);
  svg.setAttribute('data-controller-kind', kind);
  svg.setAttribute('data-highlighted-part', options.idle ? 'none' : effectivePart);
  svg.classList.add('controller-illustration');
  svg.innerHTML = `<defs>
      <filter id="${filterId}" x="-35%" y="-35%" width="170%" height="170%">
        <feGaussianBlur stdDeviation="5" result="blur"/>
        <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
    </defs>${kind === 'wheel' ? wheelMarkup(options, labels) : gamepadMarkup(options, labels)}`;
  if (!options.idle) {
    svg.querySelectorAll(`[data-part="${effectivePart}"]`).forEach((element) => {
      element.setAttribute('data-active', 'true');
      element.setAttribute('filter', `url(#${filterId})`);
    });
  }
  return svg;
}
