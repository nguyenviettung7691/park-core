import type { ActorRules, Strictness } from '../contracts';
import { WINDOW_S } from './observation';

export interface StrictnessRules {
  /** Seconds a look stays valid before a commit; null = since the last commit. */
  readonly lookWindowS: number | null;
  readonly failOnMissedReverse: boolean;
  readonly headingToleranceRad: number;
  readonly actorRules: ActorRules;
}

const deg = (n: number): number => n * Math.PI / 180;

export const STRICTNESS: Readonly<Record<Strictness, StrictnessRules>> = Object.freeze({
  easy: {
    lookWindowS: null, failOnMissedReverse: false, headingToleranceRad: deg(8), actorRules: 'coach',
  },
  medium: {
    lookWindowS: 15, failOnMissedReverse: true, headingToleranceRad: deg(6), actorRules: 'realistic',
  },
  hard: {
    lookWindowS: WINDOW_S, failOnMissedReverse: true, headingToleranceRad: deg(5),
    actorRules: 'realistic',
  },
});
