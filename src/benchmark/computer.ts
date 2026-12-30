import type { DetailKey, SavedDetail } from '../storage/computer-details';

/** What the browser says about one detail. */
export interface Reading {
  readonly text: string;
  /** The same reading again means that the computer has not changed, as far as a page can tell. */
  readonly said: string;
}
export interface ComputerReading {
  readonly details: Readonly<Partial<Record<DetailKey, Reading>>>;
  /** Threads of the processor, whose name no page can read. */
  readonly threads: number | null;
}

interface BrandVersion { readonly brand: string; readonly version: string }
interface Hints {
  readonly platform?: string;
  readonly platformVersion?: string;
  readonly fullVersionList?: readonly BrandVersion[];
}
/** The parts of `navigator` that say something about the computer. Not every browser has them. */
export interface BrowserPort {
  readonly deviceMemory?: number;
  readonly hardwareConcurrency?: number;
  readonly userAgentData?: { getHighEntropyValues(hints: string[]): Promise<Hints> };
}

const SOFTWARE = /SwiftShader|llvmpipe|Basic Render/i;
/** A maker's name and more after it, so that neither "Intel" nor "Apple GPU" passes for a chip. */
const CHIP = /\b(?:(?:AMD|ATI|Radeon|NVIDIA|GeForce|Quadro|Intel(?:\(R\))?|Qualcomm|Adreno(?:\s*\(TM\))?|Mali|PowerVR)[\s-]+\S|Apple [AM]\d)/i;

/** The graphics chip in what WebGL calls the renderer; null when it is hidden, made up or no chip at all. */
export function chipName(renderer: string): string | null {
  if (SOFTWARE.test(renderer) || /or similar/i.test(renderer)) return null;
  // "ANGLE (maker, chip and driver, version)": the chip has no comma, but may have brackets.
  const name = (/^ANGLE \([^,]*, (.*), [^,]*\)$/.exec(renderer)?.[1] ?? renderer)
    .replace(/^ANGLE Metal Renderer: |^Mesa /, '')
    .replace(/ \(0x[0-9a-f]+\).*$| Direct3D\d.*$|\/PCIe.*$/i, '')
    .trim();
  return CHIP.test(name) ? name : null;
}

/** Chromium names itself, the engine, and a brand that is made up on purpose, in any order. */
function browserName(list: readonly BrandVersion[]): string | null {
  const real = list.filter(({ brand }) => !/^[\W_]*Not[\W_]*A[\W_]*Brand[\W_]*$/i.test(brand));
  const own = real.find(({ brand }) => brand !== 'Chromium') ?? real[0];
  // A browser that keeps its full version to itself gives zeros.
  return own ? `${own.brand} ${own.version.replace(/(?:\.0)+$/, '')}` : null;
}

function systemName(platform: string, version: string): string | null {
  switch (platform) {
    // Windows gives the version of a part of itself: 13 and up is Windows 11, below 1 is older than 10.
    case 'Windows': {
      const major = Number.parseInt(version, 10);
      return major >= 13 ? 'Windows 11' : major >= 1 ? 'Windows 10' : null;
    }
    case 'Linux': return 'Linux';
    case 'macOS': return version ? `macOS ${version}` : 'macOS';
    default: return null;
  }
}

/** Browsers round the memory and stop counting, some at 8 GB and some at 32: the computer may have more. */
const memoryText = (gb: number) => `${gb === 8 || gb === 32 ? '≥' : ''}${gb} GB`;

const positive = (value: number | undefined): number | null =>
  value !== undefined && Number.isFinite(value) && value > 0 ? value : null;

/** What a page can read of the computer. Nothing is sent anywhere. */
export async function readComputer(
  renderer: { readonly renderer: string } | null, browser: BrowserPort = navigator as BrowserPort,
): Promise<ComputerReading> {
  const details: Partial<Record<DetailKey, Reading>> = {};
  const read = (key: DetailKey, text: string | null, said = text) => {
    if (text && said) details[key] = { text, said };
  };
  let hints: Hints = {};
  try {
    hints = await browser.userAgentData?.getHighEntropyValues(['platformVersion', 'fullVersionList']) ?? {};
  } catch { /* The browser keeps them to itself. */ }
  const { platform = '', platformVersion = '', fullVersionList = [] } = hints;
  const chip = renderer && chipName(renderer.renderer);
  read('gpu', chip);
  read('os', systemName(platform, platformVersion), `${platform} ${platformVersion}`.trim());
  read('browser', browserName(fullVersionList));
  // Brave hides the chip and changes the two numbers a little, so as not to be recognised. So may others.
  const honest = renderer !== null && (chip !== null || SOFTWARE.test(renderer.renderer)) &&
    !fullVersionList.some(({ brand }) => brand === 'Brave');
  const memoryGb = honest ? positive(browser.deviceMemory) : null;
  if (memoryGb !== null) read('ram', memoryText(memoryGb), String(memoryGb));
  return { details, threads: honest ? positive(browser.hardwareConcurrency) : null };
}

/** The browser tells all there is to say about these, so what was entered before never says more. */
const WHOLE: ReadonlySet<DetailKey> = new Set(['browser', 'refresh']);

/** What belongs in an empty box: what was entered last, unless the browser says that it is out of date. */
export function fillDetail(key: DetailKey, now: Reading | undefined, saved: SavedDetail | undefined):
{ readonly text: string; readonly source: 'read' | 'remembered' } | null {
  if (now && (WHOLE.has(key) || !saved || saved.said !== now.said || saved.text === now.text)) {
    return { text: now.text, source: 'read' };
  }
  return saved ? { text: saved.text, source: 'remembered' } : null;
}

export interface FramePort {
  requestFrame(callback: (time: number) => void): number;
  cancelFrame(id: number): void;
  /** Calls back once after so long; the result takes that back. */
  after(callback: () => void, delayMs: number): () => void;
}
const pageFrames: FramePort = {
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (id) => cancelAnimationFrame(id),
  after: (callback, delayMs) => {
    const timer = setTimeout(callback, delayMs);
    return () => clearTimeout(timer);
  },
};

const MEASURE_MS = 1000;
/** A hidden page gets no frames at all. */
const GIVE_UP_MS = 4000;
/** The first frames may still wait for what the page did before. */
const SETTLE_FRAMES = 5;

/** The screen's refresh rate in whole hertz, from a second of frames in which nothing else draws; null if unclear. */
export function measureRefreshHz(frames: FramePort = pageFrames): Promise<number | null> {
  return new Promise((resolve) => {
    const times: number[] = [];
    let id = 0;
    const stop = frames.after(() => {
      frames.cancelFrame(id);
      resolve(null);
    }, GIVE_UP_MS);
    function onFrame(time: number) {
      times.push(time);
      if (times.length > SETTLE_FRAMES && time - times[SETTLE_FRAMES]! >= MEASURE_MS) {
        stop();
        resolve(refreshHz(times.slice(SETTLE_FRAMES)));
      } else id = frames.requestFrame(onFrame);
    }
    id = frames.requestFrame(onFrame);
  });
}

function refreshHz(times: readonly number[]): number | null {
  const gaps = times.slice(1).map((time, i) => time - times[i]!);
  const median = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)]!;
  // Late frames say nothing about the screen. The rest are averaged: the clock is too coarse for one of them.
  const steady = gaps.filter((gap) => Math.abs(gap - median) < median * 0.2);
  if (steady.length < gaps.length * 0.6) return null;
  return Math.round(1000 * steady.length / steady.reduce((sum, gap) => sum + gap, 0));
}
