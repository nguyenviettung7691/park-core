import type { SensorBand, SensorId } from '../contracts';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ZONES = ['left-outer', 'left', 'center', 'right', 'right-outer'] as const;
type SensorZone = (typeof ZONES)[number];

// Arc geometry in a 78x46 viewBox: five segments of one circle, fanning
// from 160 deg (left) to 20 deg (right), with a small gap between segments.
const CENTER_X = 39;
const CENTER_Y = 38;
const RADIUS = 28;
const SPAN_START_DEG = 160;
const SPAN_DEG = 140;
const GAP_DEG = 12;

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

export function createSensorArc(side: 'front' | 'rear'): SVGSVGElement {
  const svg = svgEl('svg');
  svg.setAttribute('viewBox', '0 0 78 46');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('sensor-arc', `sensor-arc--${side}`);

  const group = svgEl('g');
  if (side === 'rear') group.setAttribute('transform', 'matrix(1 0 0 -1 0 46)');

  const bumper = svgEl('rect');
  bumper.classList.add('sensor-arc-bumper');
  bumper.setAttribute('x', '22');
  bumper.setAttribute('y', '38');
  bumper.setAttribute('width', '34');
  bumper.setAttribute('height', '6');
  bumper.setAttribute('rx', '3');
  group.append(bumper);

  ZONES.forEach((zone, index) => {
    const path = svgEl('path');
    path.classList.add('sensor-arc-zone');
    path.dataset.zone = zone;
    path.dataset.band = 'clear';
    path.setAttribute('d', zonePath(index));
    group.append(path);
  });

  svg.append(group);
  return svg;
}

export function setSensorArc(
  svg: SVGSVGElement,
  warning: { id: SensorId; band: SensorBand } | null,
): void {
  const lit: SensorZone | null = warning
    ? (warning.id.replace(/^(front|rear)-/, '') as SensorZone)
    : null;
  for (const path of svg.querySelectorAll<SVGPathElement>('path[data-zone]')) {
    path.dataset.band = warning && path.dataset.zone === lit ? warning.band : 'clear';
  }
}
