import type { VehicleProfile } from '../contracts';
import { vi } from '../messages';
import type { PictureLayout, PictureRect } from './layout';
import { distanceGuides, type PathGuides, type Spot } from './reversing-camera';

/** Borders, names and guide lines around and over the two pictures on the canvas. */
export interface PictureFrames {
  place(layout: PictureLayout): void;
  show(shown: { readonly overhead: boolean; readonly reversing: boolean }): void;
  path(guides: PathGuides): void;
  dispose(): void;
}

const SVG = 'http://www.w3.org/2000/svg';
const LABEL_GAP_PX = 5;

function svgNode<K extends keyof SVGElementTagNameMap>(name: K, className: string, parent: Element): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, name);
  node.setAttribute('class', className);
  parent.append(node);
  return node;
}

/** One line drawn twice, so that it stands out from a bright and from a dark ground. */
function outlined(className: string, parent: Element): (points: string) => void {
  const nodes = [svgNode('polyline', `${className} guide-outline`, parent), svgNode('polyline', className, parent)];
  return (points) => { for (const node of nodes) node.setAttribute('points', points); };
}

export function mountPictureFrames(container: HTMLElement, profile: VehicleProfile): PictureFrames {
  function frame(id: string, name: string): HTMLDivElement {
    const node = document.createElement('div');
    node.id = id;
    node.className = 'picture-frame';
    node.hidden = true;
    const title = document.createElement('span');
    title.className = 'picture-name';
    title.textContent = name;
    node.append(title);
    container.append(node);
    return node;
  }
  const frames = {
    overhead: frame('overhead-frame', vi.aid360),
    reversing: frame('reversing-frame', vi.aidReversingCamera),
  };
  const drawing = document.createElementNS(SVG, 'svg');
  drawing.setAttribute('aria-hidden', 'true');
  frames.reversing.append(drawing);
  const distances = distanceGuides(profile).map((guide) => ({
    guide,
    draw: outlined(`guide-${guide.zone}`, drawing),
  }));
  const paths = { left: outlined('guide-path', drawing), right: outlined('guide-path', drawing) };
  const labels = distances.map(({ guide }) => {
    const node = svgNode('text', 'guide-label', drawing);
    node.textContent = `${String(guide.toM).replace('.', ',')} m`;
    return node;
  });

  let size: Pick<PictureRect, 'width' | 'height'> = { width: 0, height: 0 };
  let placed: PictureLayout = { overhead: null, reversing: null };
  let shown = { overhead: false, reversing: false };
  const points = (spots: readonly Spot[]) =>
    spots.map(([x, y]) => `${(x * size.width).toFixed(1)},${(y * size.height).toFixed(1)}`).join(' ');
  const refresh = () => {
    for (const id of ['overhead', 'reversing'] as const) frames[id].hidden = !shown[id] || placed[id] === null;
  };

  return {
    place(layout) {
      placed = layout;
      for (const id of ['overhead', 'reversing'] as const) {
        const rect = layout[id];
        if (!rect) continue;
        for (const [property, value] of [
          ['left', rect.x], ['top', rect.y], ['width', rect.width], ['height', rect.height],
        ] as const) frames[id].style[property] = `${value}px`;
      }
      if (layout.reversing) {
        size = layout.reversing;
        drawing.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`);
        for (const { guide, draw } of distances) draw(points(guide.line));
        labels.forEach((label, i) => {
          const [x, y] = distances[i]!.guide.corner;
          label.setAttribute('x', (x * size.width + LABEL_GAP_PX).toFixed(1));
          label.setAttribute('y', (y * size.height + 4).toFixed(1));
        });
      }
      refresh();
    },
    show(next) {
      if (next.overhead === shown.overhead && next.reversing === shown.reversing) return;
      shown = { ...next };
      refresh();
    },
    path({ left, right }) {
      paths.left(points(left));
      paths.right(points(right));
    },
    dispose() {
      frames.overhead.remove();
      frames.reversing.remove();
    },
  };
}
