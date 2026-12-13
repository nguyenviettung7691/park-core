/** One raindrop on the glass; x and y are fractions of the screen, radius in CSS pixels. */
export interface Drop {
  readonly x: number;
  readonly y: number;
  readonly radiusPx: number;
}

/** `phase` is in [0, 1): 0 is parked; one cycle (up stroke, then return) lasts `WIPER_CYCLE_S`. */
export interface WiperState {
  readonly phase: number;
  readonly on: boolean;
}

export interface DropsState {
  readonly drops: readonly Drop[];
  readonly wiper: WiperState;
  /** Fractional drops owed from earlier steps. */
  readonly carry?: number;
}

/** A wiper blade: pivot and length in screen fractions, pivot below the bottom edge. */
export interface WiperBlade {
  readonly pivotX: number;
  readonly pivotY: number;
  readonly length: number;
}

const DROPS_PER_RAIN_PER_S = 12;
const MAX_DROPS = 150;
const EPSILON = 1e-9;
export const WIPER_CYCLE_S = 1;
/** Tandem blades (both sweep the same way); together their sweep covers the whole glass. */
export const WIPER_BLADES: readonly WiperBlade[] = [
  { pivotX: 0.28, pivotY: 1.08, length: 1.2 },
  { pivotX: 0.72, pivotY: 1.08, length: 1.2 },
];
const MAX_SWEEP_RAD = Math.PI;

export function emptyDrops(): DropsState {
  return { drops: [], wiper: { phase: 0, on: false }, carry: 0 };
}

/** Blade angle above the +x axis: 0 parked (off-screen), largest at mid-cycle. */
export function wiperAngleRad(phase: number): number {
  return ((1 - Math.cos(2 * Math.PI * phase)) / 2) * MAX_SWEEP_RAD;
}

export function bladeTip(blade: WiperBlade, angleRad: number): [x: number, y: number] {
  return [blade.pivotX + blade.length * Math.cos(angleRad), blade.pivotY - blade.length * Math.sin(angleRad)];
}

/** Drops build up with rain strength; the blades remove the drops they sweep over. */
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
  const start = state.wiper.phase;
  let phase = start;
  if ((wipers || start > 0) && dtS > 0) {
    phase = start + dtS / WIPER_CYCLE_S;
    // Angle range the blade passed this step; the return stroke retraces the up stroke.
    const crossed = phase >= 1 - EPSILON;
    const end = crossed ? 1 : phase;
    let lo = Math.min(wiperAngleRad(start), wiperAngleRad(end));
    let hi = Math.max(wiperAngleRad(start), wiperAngleRad(end));
    if (start < 0.5 && end > 0.5) hi = MAX_SWEEP_RAD;
    if (crossed) lo = 0;
    drops = drops.filter((drop) => !WIPER_BLADES.some((blade) => swept(blade, drop, lo, hi)));
    phase = crossed ? 0 : phase;
  }
  return { drops, wiper: { phase, on: wipers }, carry };
}

function swept(blade: WiperBlade, drop: Drop, lo: number, hi: number): boolean {
  const dx = drop.x - blade.pivotX;
  const dy = blade.pivotY - drop.y;
  if (Math.hypot(dx, dy) > blade.length) return false;
  const angle = Math.atan2(dy, dx);
  return angle >= lo - EPSILON && angle <= hi + EPSILON;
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
      const bladesOut = state.wiper.phase > 0;
      if (state.drops.length === 0 && !bladesOut && !painted) return;
      context.clearRect(0, 0, width, height);
      painted = state.drops.length > 0 || bladesOut;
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
      if (bladesOut) {
        const angle = wiperAngleRad(state.wiper.phase);
        context.strokeStyle = 'rgba(20, 22, 26, 0.85)';
        context.lineWidth = 6;
        context.lineCap = 'round';
        for (const blade of WIPER_BLADES) {
          const [tipX, tipY] = bladeTip(blade, angle);
          context.beginPath();
          context.moveTo(blade.pivotX * width, blade.pivotY * height);
          context.lineTo(tipX * width, tipY * height);
          context.stroke();
        }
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
