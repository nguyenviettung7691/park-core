import type { SensorBand, SensorReading } from '../contracts';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ZONES = ['left-outer', 'left', 'center', 'right', 'right-outer'] as const;
type SensorZone = (typeof ZONES)[number];
export type SensorEnd = 'front' | 'rear';
type Warning = Pick<SensorReading, 'id' | 'band' | 'distanceM'>;

// Arc geometry: five segments of one circle, fanning from 160 deg (left) to 20 deg (right),
// with a small gap between segments. The front arc sits above the car body (centre y 38); the
// rear arc is the same arc mirrored about the car's horizontal axis.
const CENTER_X = 39;
const CENTER_Y = 38;
const RADIUS = 28;
const SPAN_START_DEG = 160;
const SPAN_DEG = 140;
const GAP_DEG = 12;
const VIEW_W = 78;
const VIEW_H = 140;
const MAX_RANGE_LABEL = '2.5m+';

function point(angleDeg: number): string {
  const rad = (angleDeg * Math.PI) / 180;
  const x = CENTER_X + RADIUS * Math.cos(rad);
  const y = CENTER_Y - RADIUS * Math.sin(rad);
  return `${x.toFixed(2)} ${y.toFixed(2)}`;
}

function zonePath(index: number): string {
  const step = SPAN_DEG / ZONES.length;
  const from = SPAN_START_DEG - index * step - GAP_DEG / 2;
  const to = SPAN_START_DEG - (index + 1) * step + GAP_DEG / 2;
  return `M${point(from)} A${RADIUS} ${RADIUS} 0 0 1 ${point(to)}`;
}

function svgEl<K extends keyof SVGElementTagNameMap>(tag: K): SVGElementTagNameMap[K] {
  return document.createElementNS(SVG_NS, tag);
}

/** Top-down car with a front and a rear five-zone proximity arc. */
export function createSensorCar(): SVGSVGElement {
  const svg = svgEl('svg');
  svg.setAttribute('viewBox', `0 0 ${VIEW_W} ${VIEW_H}`);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('sensor-car');

  const body = svgEl('rect');
  body.classList.add('sensor-car-body');
  body.setAttribute('x', '23');
  body.setAttribute('y', '44');
  body.setAttribute('width', '32');
  body.setAttribute('height', '52');
  body.setAttribute('rx', '10');
  svg.append(body);

  for (const end of ['front', 'rear'] as const) {
    const group = svgEl('g');
    group.dataset.end = end;
    if (end === 'rear') group.setAttribute('transform', `matrix(1 0 0 -1 0 ${VIEW_H})`);
    ZONES.forEach((zone, index) => {
      const path = svgEl('path');
      path.classList.add('sensor-arc-zone');
      path.dataset.zone = zone;
      path.dataset.band = 'clear';
      path.setAttribute('d', zonePath(index));
      group.append(path);
    });
    svg.append(group);
  }
  return svg;
}

/** The car draws `stop` as red: the shades below red share one colour. */
function drawnBand(band: SensorBand): SensorBand {
  return band === 'stop' ? 'red' : band;
}

function setEnd(svg: SVGSVGElement, end: SensorEnd, warning: Warning | null): void {
  const lit: SensorZone | null = warning
    ? (warning.id.replace(/^(front|rear)-/, '') as SensorZone)
    : null;
  for (const path of svg.querySelectorAll<SVGPathElement>(`g[data-end="${end}"] path[data-zone]`)) {
    path.dataset.band = warning && path.dataset.zone === lit ? drawnBand(warning.band) : 'clear';
  }
}

export function setSensorCar(svg: SVGSVGElement, front: Warning | null, rear: Warning | null): void {
  setEnd(svg, 'front', front);
  setEnd(svg, 'rear', rear);
}

/** The nearest distance of either end, "0.6m", or "2.5m+" when neither end detects anything. */
export function formatNearest(front: Warning | null, rear: Warning | null): string {
  const distances = [front, rear].flatMap((warning) => warning?.distanceM == null ? [] : [warning.distanceM]);
  return distances.length === 0 ? MAX_RANGE_LABEL : `${Math.min(...distances).toFixed(1)}m`;
}

export type HudIconName = 'parking-brake' | 'throttle' | 'brake';

const ICON_SHAPES: Readonly<Record<HudIconName, string>> = {
  // A circled "P".
  'parking-brake': '<circle cx="12" cy="12" r="9"/><path d="M9.8 17V7.2h3.2a2.9 2.9 0 0 1 0 5.8H9.8"/>',
  // Narrow, tall gas pedal with grip ribs.
  throttle: '<path d="M9 3h6l1.8 15.2a1.8 1.8 0 0 1-1.8 2H9a1.8 1.8 0 0 1-1.8-2z"/><path d="M9.6 8.5h4.8M9.8 12.5h4.4M10 16.5h4"/>',
  // Wide, short brake pedal with grip ribs.
  brake: '<rect x="4" y="6" width="16" height="12" rx="2.6"/><path d="M8 10h8M8 14h8"/>',
};

/** Decorative telemetry icon in `currentColor`; the owner element carries the accessible name. */
export function createHudIcon(name: HudIconName): SVGSVGElement {
  const svg = svgEl('svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('hud-icon');
  svg.dataset.icon = name;
  svg.innerHTML = ICON_SHAPES[name];
  return svg;
}
