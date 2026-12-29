import { CanvasTexture, LinearMipmapLinearFilter, SRGBColorSpace, type Texture } from 'three';
import type { VehicleProfile } from '../contracts';
import { vi } from '../messages';
import { CAMERA_SCREEN_PX } from './layout';
import { distanceGuides } from './reversing-camera';

/** What stands still on the camera screen (#201). Each covers the whole glass. */
export interface ScreenArt {
  /** No camera is on. */
  readonly none: Texture;
  /** The name beside the square 360° picture. */
  readonly overhead: Texture;
  /** Name and distances, see-through, over the reversing camera's picture. */
  readonly reversing: Texture;
  dispose(): void;
}

const { width: WIDTH, height: HEIGHT } = CAMERA_SCREEN_PX;
const BACK = '#0d0f17', TEXT = '#fff', QUIET = '#c3c7d6', ACCENT = '#a97cf8';
const NAME_PX = 29, LABEL_PX = 27;
const font = (sizePx: number) => `700 ${sizePx}px Inter, sans-serif`;

function fill(c: CanvasRenderingContext2D) {
  c.fillStyle = BACK;
  c.fillRect(0, 0, WIDTH, HEIGHT);
  c.textBaseline = 'middle';
}

/** These lines of text around the middle `y`. */
function write(c: CanvasRenderingContext2D, lines: readonly string[], x: number, y: number, stepPx: number) {
  c.textAlign = 'center';
  lines.forEach((line, i) => { c.fillText(line, x, y + (i - (lines.length - 1) / 2) * stepPx); });
}

/** On two lines, the first one no shorter than the second. */
function twoLines(text: string): readonly string[] {
  const end = text.indexOf(' ', text.length / 2);
  return [text.slice(0, end), text.slice(end + 1)];
}

function drawNone(c: CanvasRenderingContext2D) {
  fill(c);
  // A camera, crossed out.
  const x = WIDTH / 2, y = HEIGHT * 0.34, unit = 23;
  c.strokeStyle = QUIET;
  c.lineWidth = 6;
  c.lineJoin = c.lineCap = 'round';
  c.beginPath();
  c.roundRect(x - 2 * unit, y - 1.1 * unit, 2.7 * unit, 2.2 * unit, 0.35 * unit);
  c.moveTo(x + 0.7 * unit, y - 0.2 * unit);
  c.lineTo(x + 1.9 * unit, y - 0.95 * unit);
  c.lineTo(x + 1.9 * unit, y + 0.95 * unit);
  c.lineTo(x + 0.7 * unit, y + 0.2 * unit);
  c.moveTo(x - 1.9 * unit, y + 1.8 * unit);
  c.lineTo(x + 1.7 * unit, y - 1.8 * unit);
  c.stroke();
  c.fillStyle = QUIET;
  c.font = font(NAME_PX);
  write(c, twoLines(vi.noCameraActive), x, HEIGHT * 0.72, 40);
}

function drawOverhead(c: CanvasRenderingContext2D) {
  fill(c);
  const beside = WIDTH - HEIGHT;
  c.fillStyle = TEXT;
  c.font = font(NAME_PX);
  write(c, vi.aid360.split(' '), beside / 2, HEIGHT / 2, 38);
  c.fillStyle = ACCENT;
  c.fillRect(beside - 4, 0, 4, HEIGHT);
}

function drawReversing(c: CanvasRenderingContext2D, profile: VehicleProfile) {
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.font = font(LABEL_PX);
  c.lineWidth = 8;
  c.strokeStyle = 'rgb(0 0 0 / 80%)';
  c.fillStyle = TEXT;
  for (const { corner: [x, y], toM } of distanceGuides(profile)) {
    const label = `${String(toM).replace('.', ',')} m`;
    c.strokeText(label, x * WIDTH + 9, y * HEIGHT);
    c.fillText(label, x * WIDTH + 9, y * HEIGHT);
  }
  c.fillStyle = 'rgb(13 15 23 / 80%)';
  c.beginPath();
  c.roundRect(-20, -20, c.measureText(vi.aidReversingCamera).width + 44, 62, 10);
  c.fill();
  c.fillStyle = TEXT;
  c.fillText(vi.aidReversingCamera, 12, 21);
}

interface Painted {
  readonly texture: Texture;
  /** Paints it once more, for a font that has come. */
  readonly again: () => void;
}

export function createScreenArt(profile: VehicleProfile): ScreenArt {
  function paint(draw: (c: CanvasRenderingContext2D, profile: VehicleProfile) => void): Painted {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.minFilter = LinearMipmapLinearFilter;
    const context = canvas.getContext('2d');
    const again = () => {
      if (!context) return;
      context.clearRect(0, 0, WIDTH, HEIGHT);
      draw(context, profile);
      texture.needsUpdate = true;
    };
    again();
    return { texture, again };
  }
  const [none, overhead, reversing] = [paint(drawNone), paint(drawOverhead), paint(drawReversing)];
  const painted = [none, overhead, reversing];
  // A canvas does not wait for a font, nor ask for it.
  const words = vi.noCameraActive + vi.aid360 + vi.aidReversingCamera;
  const fonts = (document as Partial<Document>).fonts;
  if (fonts && !fonts.check(font(NAME_PX), words)) {
    fonts.load(font(NAME_PX), words).then(() => { for (const { again } of painted) again(); }, () => undefined);
  }
  return {
    none: none.texture, overhead: overhead.texture, reversing: reversing.texture,
    dispose() { for (const { texture } of painted) texture.dispose(); },
  };
}
