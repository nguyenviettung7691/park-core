/** One raindrop on the glass; x and y are fractions of the screen, radius in CSS pixels. */
export interface Drop {
  readonly x: number;
  readonly y: number;
  readonly radiusPx: number;
}

export interface DropsState {
  readonly drops: readonly Drop[];
  readonly sinceWipeS: number;
  /** Fractional drops owed from earlier steps. */
  readonly carry?: number;
}

const DROPS_PER_RAIN_PER_S = 12;
const MAX_DROPS = 150;
const WIPE_INTERVAL_S = 1;
const EPSILON = 1e-9;

export function emptyDrops(): DropsState {
  return { drops: [], sinceWipeS: 0, carry: 0 };
}

/** Drops build up with rain strength; wipers clear the glass once a second. */
export function stepDrops(
  state: DropsState, dtS: number, rain: number, wipers: boolean, random: () => number,
): DropsState {
  let drops = state.drops;
  let carry = state.carry ?? 0;
  if (rain > 0) {
    carry += rain * DROPS_PER_RAIN_PER_S * dtS;
    const whole = Math.floor(carry + EPSILON);
    carry -= whole;
    const room = Math.max(0, MAX_DROPS - drops.length);
    const added: Drop[] = [];
    for (let i = 0; i < Math.min(whole, room); i++) {
      added.push({ x: random(), y: random(), radiusPx: 1.5 + random() * 3 });
    }
    if (added.length > 0) drops = [...drops, ...added];
  } else carry = 0;
  let sinceWipeS = state.sinceWipeS + dtS;
  if (wipers) {
    if (sinceWipeS >= WIPE_INTERVAL_S - EPSILON) {
      drops = [];
      sinceWipeS = 0;
    }
  } else sinceWipeS = 0;
  return { drops, sinceWipeS, carry };
}

export interface WindscreenOverlay {
  /** Paints the drops; a glass that was and stays dry is left alone. */
  draw(state: DropsState, visible: boolean): void;
  /** Sizes the backing store to the CSS size times the device pixel ratio. */
  resize(widthPx: number, heightPx: number, pixelRatio: number): void;
  /** Hides the overlay, e.g. while paused. */
  hide(): void;
  dispose(): void;
}

/** A 2D canvas laid over the game canvas (after `after`, if given) that paints the drops. */
export function createWindscreenOverlay(parent: HTMLElement, after?: Element): WindscreenOverlay {
  const canvas = document.createElement('canvas');
  canvas.className = 'windscreen-overlay';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.hidden = true;
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
  if (after && after.parentElement === parent) after.after(canvas);
  else parent.append(canvas);
  const context = canvas.getContext('2d');
  // CSS size; the backing store is this times the pixel ratio.
  let width = 300;
  let height = 150;
  let painted = false;
  return {
    draw(state, visible) {
      canvas.hidden = !visible;
      if (!visible || !context) return;
      if (state.drops.length === 0 && !painted) return;
      context.clearRect(0, 0, width, height);
      painted = state.drops.length > 0;
      if (!painted) return;
      context.fillStyle = 'rgba(200, 220, 235, 0.28)';
      context.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      context.lineWidth = 1;
      for (const drop of state.drops) {
        context.beginPath();
        context.arc(drop.x * width, drop.y * height, drop.radiusPx, 0, Math.PI * 2);
        context.fill();
        context.stroke();
      }
    },
    resize(widthPx, heightPx, pixelRatio) {
      width = Math.max(1, widthPx);
      height = Math.max(1, heightPx);
      const ratio = pixelRatio > 0 ? pixelRatio : 1;
      // Resizing clears the backing store, so the next frame with drops repaints in full.
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      context?.setTransform(ratio, 0, 0, ratio, 0, 0);
      painted = false;
    },
    hide() { canvas.hidden = true; },
    dispose() { canvas.remove(); },
  };
}
