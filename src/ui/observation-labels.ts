import type { ObservationTarget } from '../contracts';
import type { vi } from '../messages';

export const OBSERVATION_TARGET_MESSAGES: Readonly<Record<ObservationTarget, keyof typeof vi>> = {
  'mirror-rear': 'observationMirrorRear',
  'mirror-left': 'observationMirrorLeft',
  'mirror-right': 'observationMirrorRight',
  'shoulder-left': 'observationShoulderLeft',
  'shoulder-right': 'observationShoulderRight',
  'rear-window': 'observationRearWindow',
};
