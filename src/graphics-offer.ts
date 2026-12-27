import { measureDisplayPace } from './render/display-pace';
import { createSlowDrive, type SlowDrive } from './render/slow-drive';
import type { GraphicsOfferRecord } from './storage/graphics-offer';
import {
  DEFAULT_GRAPHICS_CAPABILITIES, lowerGraphicsPreset, type GraphicsSettings, type LowerGraphicsPreset,
} from './views/graphics-settings';

/** What the pause panel or the results show about it. */
export interface GraphicsOfferView {
  readonly level: LowerGraphicsPreset;
  readonly answer: 'accepted' | 'declined' | null;
  /** The answer was saved, so the learner may be told that it is final. */
  readonly remembered: boolean;
}

/**
 * Offers a learner whose drive was slow the next lower graphics level, once the drive has stopped (#174). The rules
 * and their reasons: docs/superpowers/specs/2026-12-27-offer-lower-graphics-design.md.
 */
export interface GraphicsOffer {
  startDrive(settings: GraphicsSettings): void;
  /** The drive runs, for the first time or again. */
  resumed(): void;
  /** One turn of the drive's loop. */
  loop(elapsedS: number): void;
  /** The drive stopped where an offer may be shown. `show` is called, a moment later, if there is a new one. */
  stopped(show: () => void): void;
  endDrive(): void;
  view(): GraphicsOfferView | null;
  /** Answers the offer on the screen; returns the level to change to, if any. */
  answer(accepted: boolean): LowerGraphicsPreset | null;
}

/** A drive keeps up with the screen when it is no more than a sixth slower. */
const KEEPS_UP = 5 / 6;

export function createGraphicsOffer(
  record: GraphicsOfferRecord, measurePace: typeof measureDisplayPace = measureDisplayPace,
): GraphicsOffer {
  /** Null while there is nothing to offer in this drive. */
  let level: LowerGraphicsPreset | null = null;
  let drive: SlowDrive = createSlowDrive();
  let view: GraphicsOfferView | null = null;
  let stopMeasuring: (() => void) | null = null;
  /** An offer without an answer is not repeated until the app is opened again. */
  let leftUnanswered = false;

  function cancelMeasuring() {
    stopMeasuring?.();
    stopMeasuring = null;
  }
  function endDrive() {
    cancelMeasuring();
    if (view && !view.answer) leftUnanswered = true;
    view = null;
    level = null;
  }
  return {
    startDrive(settings) {
      endDrive();
      drive = createSlowDrive();
      const lower = lowerGraphicsPreset(settings, DEFAULT_GRAPHICS_CAPABILITIES);
      level = lower && !leftUnanswered && record.mayOffer(lower) ? lower : null;
    },
    resumed() {
      cancelMeasuring();
      if (view?.answer) view = null;
      drive.restart();
    },
    loop(elapsedS) { if (level) drive.frame(elapsedS); },
    stopped(show) {
      const offered = level;
      const slowMs = drive.frameMs();
      if (!offered || view || slowMs === null || stopMeasuring) return;
      stopMeasuring = measurePace((screenMs) => {
        stopMeasuring = null;
        // A slow screen, or a browser that saves energy: a lower level would change nothing.
        if (screenMs >= slowMs * KEEPS_UP) return;
        view = { level: offered, answer: null, remembered: false };
        show();
      });
    },
    endDrive,
    view: () => view,
    answer(accepted) {
      if (!view || view.answer) return null;
      const offered = view.level;
      const remembered = accepted ? record.accept(offered) : record.decline();
      view = { level: offered, answer: accepted ? 'accepted' : 'declined', remembered };
      level = null;
      return accepted ? offered : null;
    },
  };
}
