import { sideSeenFrom, type BaySide } from '../bay-practice';
import type { AttemptSummary, FailureReason, MessageKey } from '../contracts';
import { readPath, toCar, type ReadPath } from '../lessons/attempt-path';
import { vi } from '../messages';
import { deriveGeometry } from '../vehicle/geometry';
import { profiles } from '../vehicle/profiles';
import { carPlace, drawPath, MARKS } from './attempt-path-drawing';
import { SIDE_MESSAGES } from './side-labels';

/* The attempt seen from above, in the recap and in the history (#205): a picture, a slider that moves the car along
 * its way, and a list that says the same in words. */

const TITLE_ID = 'path-title';
const WORDS_ID = 'path-words';
const SLIDER_ID = 'path-slider';
/** More stops than this are only counted. */
const MOST_LISTED_STOPS = 6;

/** What the marked place is, and whether it is a point of the car or the car as a whole. */
const PLACE_MESSAGES: Readonly<Record<FailureReason, { readonly key: MessageKey; readonly onCar: boolean }>> = {
  collision: { key: 'pathCollision', onCar: true },
  'curb-contact': { key: 'pathCurbContact', onCar: true },
  'wheel-stop-mounted': { key: 'pathWheelStop', onCar: true },
  'out-of-bounds': { key: 'pathOutOfBounds', onCar: true },
  tipped: { key: 'pathTipped', onCar: false },
  'speed-envelope': { key: 'pathSpeed', onCar: false },
  'missed-observation': { key: 'pathMissedObservation', onCar: false },
};

/** The message with its gaps, such as `{metres}`, filled in; numbers get one decimal. */
function filled(key: MessageKey, values: Readonly<Record<string, string | number>>): string {
  return vi[key].replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = values[name]!;
    return typeof value === 'number' ? value.toFixed(1) : value;
  });
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, parent: HTMLElement, text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

function svg(className: string, viewBox: string, content: string): SVGSVGElement {
  const element = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  element.setAttribute('class', className);
  element.setAttribute('viewBox', viewBox);
  element.innerHTML = content;
  return element;
}

/** Which part of the car a point on or beside it is at. */
function partOfCar(summary: AttemptSummary, path: ReadPath): BaySide {
  const place = path.place!;
  const car = path.moments.reduce((nearest, moment) =>
    (Math.abs(moment.atS - place.atS) < Math.abs(nearest.atS - place.atS) ? moment : nearest));
  const { centerLocalM, halfExtentsM } = deriveGeometry(profiles[summary.vehicleId]).chassis;
  const [x, z] = toCar(car, place.xM, place.zM);
  const across = x / halfExtentsM[0], along = (z - centerLocalM[2]) / halfExtentsM[2];
  const side = across > 0.5 ? 'right' : across < -0.5 ? 'left' : null;
  if (Math.abs(along) <= 0.5 && side) return side;
  const end = along > 0 ? 'rear' : 'front';
  return side ? `${end}-${side}` : end;
}

/** The rows of the list: what the picture shows, each with the sign it has there. */
function pathWords(summary: AttemptSummary, path: ReadPath): readonly (readonly [swatch: string, text: string])[] {
  const { bay, moments, ways, stops, place } = path;
  const start = moments[0]!;
  const rolledM = (way: 'forward' | 'back') => ways.reduce((sum, went, at) => (went === way
    ? sum + Math.hypot(moments[at]!.xM - moments[at - 1]!.xM, moments[at]!.zM - moments[at - 1]!.zM) : sum), 0);
  const line = (name: string) => `<path d="M-6 0H6" class="path-way path-way--${name}"/>`;
  const mark = (kind: keyof typeof MARKS) => `<g transform="scale(2.6)">${MARKS[kind]}</g>`;

  const bayAt = [bay.centerM[0], bay.centerM[2]] as const;
  const side = sideSeenFrom(start.headingRad, [start.xM, start.zM], bayAt);
  const rows: (readonly [string, string])[] = [[
    '<rect x="-4" y="-6" width="8" height="12" class="path-bay"/>',
    filled('pathBay', { side: vi[SIDE_MESSAGES[side]], metres: Math.hypot(bayAt[0] - start.xM, bayAt[1] - start.zM) }),
  ]];
  const forwardM = rolledM('forward'), backM = rolledM('back');
  if (forwardM > 0) rows.push([line('forward'), filled('pathForward', { metres: forwardM })]);
  if (backM > 0) rows.push([line('back'), filled('pathBack', { metres: backM })]);
  rows.push([mark('stop'), stops.length === 0 ? vi.pathNoStops
    : filled(stops.length > MOST_LISTED_STOPS ? 'pathStops' : 'pathStopsAt', {
      count: String(stops.length), seconds: stops.map(({ atS }) => atS.toFixed(1)).join(', '),
    })]);

  if (summary.failureReason && place) {
    const { key, onCar } = PLACE_MESSAGES[summary.failureReason];
    rows.push([mark('failure'), filled(onCar ? 'pathPlaceOnCar' : 'pathPlace', {
      what: vi[key], side: vi[SIDE_MESSAGES[partOfCar(summary, path)]], seconds: place.atS,
    })]);
  } else if (summary.outcome === 'success') {
    rows.push([mark('closest'), place && summary.closestSampledClearanceM !== null
      ? filled('pathClosest', {
        what: vi.historyClosestClearance, metres: summary.closestSampledClearanceM.toFixed(2),
        side: vi[SIDE_MESSAGES[partOfCar(summary, path)]], seconds: place.atS,
      })
      : vi.pathNothingNear]);
  }
  return rows;
}

export interface PathView {
  /** The picture, with its slider. */
  readonly figure: HTMLElement;
  /** The same in words, which also explain the signs of the picture. */
  readonly words: HTMLElement;
}

/**
 * Gives a popup with only its heading so far two columns, so that the picture stays in view beside the words and the
 * buttons. The rest of the popup goes into the element returned.
 */
export function besidePath(body: HTMLElement, { figure }: PathView): HTMLElement {
  body.classList.add('path-columns');
  body.append(figure);
  return el('div', 'path-main', body);
}

/** Null for an attempt that was saved without its path. */
export function createPathView(summary: AttemptSummary, signal: AbortSignal): PathView | null {
  if (!summary.path) return null;
  const path = readPath(summary.path);
  const { bay, moments, ways, stops } = path;
  const { viewBox, content } = drawPath(summary, path);

  const figure = document.createElement('figure');
  figure.className = 'path-view';
  figure.setAttribute('aria-labelledby', TITLE_ID);
  el('h2', 'path-view__title', figure, vi.pathTitle).id = TITLE_ID;
  const picture = svg('path-drawing', viewBox, content);
  picture.setAttribute('role', 'img');
  picture.setAttribute('aria-labelledby', TITLE_ID);
  picture.setAttribute('aria-describedby', WORDS_ID);
  figure.append(picture);

  const stopAt = new Map(stops.map((stop) => [stop.moment, stop]));
  const last = moments.length - 1;
  function whereText(at: number): string {
    const { atS, xM, zM } = moments[at]!;
    // A stop is two moments, when the car came to stand and when it left.
    const stop = stopAt.get(at) ?? (ways[at] === 'still' ? stopAt.get(at - 1) : undefined);
    const what = at === 0 ? vi.pathAtStart : at === last ? vi.pathAtEnd
      : stop ? filled('pathStoppedNow', { seconds: stop.forS })
        : ways[at] === 'back' || (ways[at] === 'still' && ways[at + 1] === 'back') ? vi.pathBackNow : vi.pathForwardNow;
    return filled('pathMoment', { seconds: atS, what, metres: Math.hypot(xM - bay.centerM[0], zM - bay.centerM[2]) });
  }

  const control = el('div', 'setting-slider path-view__slider', figure);
  const head = el('div', 'setting-slider-head', control);
  el('label', '', head, vi.pathSlider).htmlFor = SLIDER_ID;
  const readout = el('span', 'setting-value', head);
  readout.setAttribute('aria-hidden', 'true');
  const slider = el('input', '', control);
  slider.type = 'range';
  slider.id = SLIDER_ID;
  slider.min = '0';
  slider.max = String(last);
  slider.step = '1';
  slider.value = String(last);
  const car = picture.querySelector('[data-part="car"]')!;
  function moveCar() {
    const at = slider.valueAsNumber;
    const text = whereText(at);
    car.setAttribute('transform', carPlace(moments[at]!));
    readout.textContent = text;
    slider.setAttribute('aria-valuetext', text);
    slider.style.setProperty('--fill', `${Number((last ? at / last * 100 : 100).toFixed(2))}%`);
  }
  slider.addEventListener('input', moveCar, { signal });
  moveCar();

  const words = document.createElement('ul');
  words.className = 'path-legend';
  words.id = WORDS_ID;
  const bounds = picture.querySelector('[data-part="bounds"]')
    ? [['<path d="M-6 0H6" class="path-bounds"/>', vi.pathBounds] as const] : [];
  for (const [swatch, text] of [...pathWords(summary, path), ...bounds]) {
    const row = el('li', '', words);
    const sign = svg('path-legend__sign', '-8 -8 16 16', swatch);
    sign.setAttribute('aria-hidden', 'true');
    row.append(sign, text);
  }
  return { figure, words };
}
