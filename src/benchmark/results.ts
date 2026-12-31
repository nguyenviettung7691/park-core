import {
  TARGET_MEAN_FPS,
  TARGET_P95_MS,
  type MeasurementPhase,
} from './metrics';
import type { FrameRateCap } from '../views/graphics-settings';
import { MIN_REFRESH_HZ, isTargetSize } from './report';

export interface ReferenceSetup {
  readonly drawingWidthPx: number | null;
  readonly drawingHeightPx: number | null;
  readonly refreshHz: number | null;
  readonly browserZoomPercent: number | null;
  readonly machineDetailsProvided: boolean;
}

export interface PerformanceResult {
  readonly phase: MeasurementPhase;
  readonly p95Ms: number | null;
  readonly meanFps: number | null;
  readonly catchUpLossS: number;
  readonly clampLossS: number;
}

export type GraphicsSuggestion =
  | 'lower-render-scale'
  | 'lower-auxiliary-quality'
  | 'raise-frame-rate-cap';

/** Whether the target is for this setup. It is the same for every screen of 60 Hz or more (#227). */
export function isReferenceComparable(setup: ReferenceSetup): boolean {
  const { drawingWidthPx: width, drawingHeightPx: height } = setup;
  return width !== null && height !== null && isTargetSize({ width, height }) &&
    setup.refreshHz !== null && setup.refreshHz >= MIN_REFRESH_HZ &&
    setup.browserZoomPercent === 100 &&
    setup.machineDetailsProvided;
}

export function getGraphicsSuggestions(
  result: PerformanceResult,
  frameRateCap: FrameRateCap = 'display',
): readonly GraphicsSuggestion[] {
  if (result.phase !== 'complete') return [];
  const suggestions: GraphicsSuggestion[] = [];
  if ((result.p95Ms !== null && result.p95Ms > TARGET_P95_MS) ||
      (result.meanFps !== null && result.meanFps < TARGET_MEAN_FPS)) {
    suggestions.push(typeof frameRateCap === 'number' && frameRateCap < TARGET_MEAN_FPS
      ? 'raise-frame-rate-cap'
      : 'lower-render-scale');
  }
  if (result.catchUpLossS > 0 || result.clampLossS > 0) {
    suggestions.push('lower-auxiliary-quality');
  }
  return suggestions;
}
