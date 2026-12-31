import type { AttemptSummary } from '../contracts';
import { fromCar, type PathMoment, type ReadPath } from '../lessons/attempt-path';
import { scenarios } from '../lessons/scenarios';
import type { ColliderBox } from '../runtime-types';
import { deriveGeometry, type LocalBox } from '../vehicle/geometry';
import { profiles } from '../vehicle/profiles';
import { collidersForScenario } from '../world/colliders';

/*
 * The attempt seen from above (#205), as SVG in metres: x to the right and z down, turned as a whole so that the car
 * sets off upwards. Lines have a width in pixels (see `.path-drawing` in styles/attempt-path.css), shapes their true size.
 */

/** Width by height of the picture. */
const ASPECT = 1.1;
/** Around everything that has to be seen. */
const MARGIN_M = 1;
/** Even a very short way is not shown larger than this. */
const LEAST_WIDTH_M = 11;
/** What stands higher over the floor than this is above the car. */
const CAR_HEIGHT_M = 1.7;
/** Lower than this it is part of the floor. */
const FLAT_M = 0.02;

const DEGREES = 180 / Math.PI;
const n = (value: number) => String(Math.round(value * 1000) / 1000 || 0);

/** Where the car stands at a moment, as a transform of its shape. */
export function carPlace({ xM, zM, headingRad }: PathMoment): string {
  return `translate(${n(xM)} ${n(zM)}) rotate(${n(-headingRad * DEGREES)})`;
}

const rect = (centerX: number, centerZ: number, halfX: number, halfZ: number, rest: string) =>
  `<rect x="${n(centerX - halfX)}" y="${n(centerZ - halfZ)}" width="${n(2 * halfX)}" height="${n(2 * halfZ)}" ${rest}/>`;

const turned = (xM: number, zM: number, headingRad: number, shape: string) =>
  `<g transform="translate(${n(xM)} ${n(zM)}) rotate(${n(-headingRad * DEGREES)})">${shape}</g>`;

/** The car in its own axes: its body and mirrors as they are, with the windows and lamps that tell front from back. */
function carShape(vehicleId: AttemptSummary['vehicleId']): string {
  const { chassis, mirrors } = deriveGeometry(profiles[vehicleId]);
  const box = ({ centerLocalM, halfExtentsM }: LocalBox, rest: string) =>
    rect(centerLocalM[0], centerLocalM[2], halfExtentsM[0], halfExtentsM[2], rest);
  const [halfX, , halfZ] = chassis.halfExtentsM;
  const middle = chassis.centerLocalM[2], front = middle - halfZ, back = middle + halfZ;
  const lamp = (side: number, z: number, name: string) =>
    rect(side * halfX * 0.66, z, halfX * 0.2, 0.08, `class="${name}" rx=".06"`);
  return `${mirrors.map((mirror) => box(mirror, 'class="path-car__mirror" rx=".08"')).join('')}
    ${box(chassis, 'data-part="body" class="path-car__body" rx=".45"')}
    ${rect(0, middle + halfZ * 0.08, halfX * 0.76, halfZ * 0.58, 'class="path-car__glass" rx=".3"')}
    ${rect(0, middle + halfZ * 0.14, halfX * 0.64, halfZ * 0.3, 'class="path-car__roof" rx=".2"')}
    ${lamp(-1, front + 0.16, 'path-car__front')}${lamp(1, front + 0.16, 'path-car__front')}
    ${lamp(-1, back - 0.16, 'path-car__rear')}${lamp(1, back - 0.16, 'path-car__rear')}`;
}

/** The parts of the way that were driven in one direction. */
function wayLines({ moments, ways }: ReadPath, way: 'forward' | 'back'): string {
  let line = '';
  ways.forEach((went, at) => {
    if (went !== way) return;
    if (ways[at - 1] !== way) line += `M${n(moments[at - 1]!.xM)} ${n(moments[at - 1]!.zM)}`;
    line += `L${n(moments[at]!.xM)} ${n(moments[at]!.zM)}`;
  });
  return line && `<path data-part="${way}" class="path-way path-way--${way}" d="${line}"/>`;
}

/** The solids of the lesson beside the car, seen from above; `inView` tells whether a circle is in the picture. */
function solids(
  boxes: readonly ColliderBox[], floorM: number, touched: string | null,
  inView: (xM: number, zM: number, radiusM: number) => boolean,
): string {
  return boxes.filter(({ kind, boundary, centerM, halfExtentsM }) => kind !== 'ground' && !boundary
    && centerM[1] + halfExtentsM[1] > floorM + FLAT_M && centerM[1] - halfExtentsM[1] < floorM + CAR_HEIGHT_M
    && inView(centerM[0], centerM[2], Math.hypot(halfExtentsM[0], halfExtentsM[2])))
    .map(({ id, kind, centerM, halfExtentsM, yawRad }) => turned(centerM[0], centerM[2], yawRad,
      rect(0, 0, halfExtentsM[0], halfExtentsM[2],
        `data-part="solid" data-kind="${kind}" class="path-solid"${id === touched ? ' data-touched=""' : ''}`)))
    .join('');
}

export interface PathDrawing {
  readonly viewBox: string;
  readonly content: string;
}

/** What the picture shows at a scale of its own, in units of a hundredth of its width. */
export const MARKS = {
  stop: '<circle r="1.3" class="path-stop"/>',
  failure: '<circle r="2.6" class="path-failure__ring"/><path d="M-1.3-1.3L1.3 1.3M1.3-1.3L-1.3 1.3" class="path-failure__cross"/>',
  closest: '<path d="M0-2.4L2.4 0L0 2.4L-2.4 0z" class="path-closest"/>',
} as const;

export function drawPath(summary: AttemptSummary, path: ReadPath): PathDrawing {
  const { bay, moments, stops, place } = path;
  const scenario = scenarios[summary.stageId];
  const today = scenario.target.region;
  // A later version may have moved the lesson: then what stands there today is not what this car drove past.
  const sameLesson = [
    [bay.centerM[0], today.centerM[0]], [bay.centerM[2], today.centerM[2]], [bay.halfWidthM, today.halfWidthM],
    [bay.halfLengthM, today.halfLengthM], [bay.headingRad, today.headingRad],
  ].every(([then, now]) => Math.abs(then! - now!) < 0.02);
  const boxes = sameLesson ? collidersForScenario(scenario) : [];

  const start = moments[0]!;
  const cos = Math.cos(start.headingRad), sin = Math.sin(start.headingRad);
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  /** As in the picture: across and down it. */
  const turn = (x: number, z: number) => [cos * x - sin * z, sin * x + cos * z] as const;
  const include = ([x, z]: readonly [number, number]) => {
    const [across, down] = turn(x, z);
    left = Math.min(left, across);
    right = Math.max(right, across);
    top = Math.min(top, down);
    bottom = Math.max(bottom, down);
  };
  const corners = (of: Pick<PathMoment, 'xM' | 'zM' | 'headingRad'>, halfX: number, fromZ: number, toZ: number) => {
    for (const x of [-halfX, halfX]) for (const z of [fromZ, toZ]) include(fromCar(of, x, z));
  };
  const { chassis } = deriveGeometry(profiles[summary.vehicleId]);
  const bodyZ = chassis.centerLocalM[2], halfLength = chassis.halfExtentsM[2];
  for (const moment of moments) corners(moment, chassis.halfExtentsM[0], bodyZ - halfLength, bodyZ + halfLength);
  corners({ xM: bay.centerM[0], zM: bay.centerM[2], headingRad: bay.headingRad }, bay.halfWidthM, -bay.halfLengthM, bay.halfLengthM);
  if (place) include([place.xM, place.zM]);

  const width = Math.max(LEAST_WIDTH_M, right - left + 2 * MARGIN_M, (bottom - top + 2 * MARGIN_M) * ASPECT);
  const height = width / ASPECT;
  const middleX = (left + right) / 2, middleY = (top + bottom) / 2;
  const inView = (x: number, z: number, radiusM: number) => {
    const [across, down] = turn(x, z);
    return Math.abs(across - middleX) < width / 2 + radiusM && Math.abs(down - middleY) < height / 2 + radiusM;
  };
  const mark = (kind: keyof typeof MARKS, { xM, zM }: { readonly xM: number; readonly zM: number }) =>
    `<g data-part="${kind}" transform="translate(${n(xM)} ${n(zM)}) rotate(${n(-start.headingRad * DEGREES)}) scale(${n(width / 100)})">${MARKS[kind]}</g>`;

  const { drivingBounds } = scenario;
  const shape = carShape(summary.vehicleId);
  const content = `<g data-part="map" transform="rotate(${n(start.headingRad * DEGREES)})">
    ${turned(bay.centerM[0], bay.centerM[2], bay.headingRad,
      rect(0, 0, bay.halfWidthM, bay.halfLengthM, 'data-part="bay" class="path-bay"'))}
    ${solids(boxes, today.centerM[1], summary.obstacleId, inView)}
    ${sameLesson && summary.failureReason === 'out-of-bounds'
      ? turned(drivingBounds.centerM[0], drivingBounds.centerM[2], drivingBounds.headingRad,
        rect(0, 0, drivingBounds.halfWidthM, drivingBounds.halfLengthM, 'data-part="bounds" class="path-bounds"')) : ''}
    <g data-part="start" transform="${carPlace(start)}">${rect(0, bodyZ, chassis.halfExtentsM[0], halfLength, 'class="path-start" rx=".45"')}</g>
    <g data-part="car" transform="${carPlace(moments.at(-1)!)}">${shape}</g>
    ${wayLines(path, 'forward')}${wayLines(path, 'back')}
    ${stops.map(({ moment }) => mark('stop', moments[moment]!)).join('')}
    ${place ? mark(summary.outcome === 'fail' ? 'failure' : 'closest', place) : ''}
  </g>`;
  return {
    viewBox: [middleX - width / 2, middleY - height / 2, width, height].map(n).join(' '),
    content,
  };
}
