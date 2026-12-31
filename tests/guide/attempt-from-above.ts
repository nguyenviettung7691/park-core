import type { AttemptSummary } from '../../src/contracts';

/**
 * Lesson 8 done with one correction, for the picture of an attempt from above (#205). The path was recorded from a
 * drive on the app's own vehicle physics: back towards the kerb, a stop, a little forwards, a stop, and back into the bay.
 */
export const CORRECTED: Partial<AttemptSummary> = {
  stageId: 8, elapsedSimulationS: 37.9, closestSampledClearanceM: 0.13, peakSpeedMps: 0.8, directionChanges: 2,
  path: { bay: [-420, 187, 130, 270, -900], moments: [
    0, 220, -45, -900, 140, 0, 0, 0, 8, -21, -6, 25, 4, -18, -4, 20, 4, -24, -5, 27,
    4, -29, -4, 32, 4, -29, -2, 32, 4, -29, -1, 32, 4, -30, 1, 32, 4, -29, 3, 32,
    4, -29, 4, 32, 4, -28, 6, 32, 4, -28, 8, 28, 4, -26, 11, 19, 4, -24, 15, 8,
    4, -23, 17, -3, 4, -21, 18, -14, 4, -21, 20, -20, 4, -20, 20, -27, 4, -22, 20, -30,
    4, -22, 19, -33, 4, -23, 18, -34, 4, -24, 17, -34, 4, -25, 16, -35, 4, -26, 13, -34,
    4, -12, 5, -13, 16, 0, 0, 0, 8, 17, -4, 8, 4, 16, -5, 8, 4, 21, -6, 10,
    4, 25, -8, 11, 4, 28, -9, 13, 4, 24, -8, 9, 20, 0, 0, 0, 10, -21, 8, -9,
    4, -18, 5, -8, 4, -23, 8, -11, 4, -27, 9, -16, 4, -27, 8, -18, 4, -27, 8, -19,
    4, -28, 6, -15, 4, -24, 3, -7, 37, 0, 0, 0,
  ], place: [342, -690, 141] },
};
