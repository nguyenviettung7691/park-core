import type { ActorKind, MessageKey } from './contracts';

/** What a free-drive stop names beyond a plain wall, kerb or the ground. */
export type ContactWith = ActorKind | 'map-end';

/** The message of a free-drive collision stop: what the car hit. */
export function contactStopKey(contactWith?: ContactWith | null): MessageKey {
  return contactWith === 'car' ? 'contactStopCar'
    : contactWith === 'pedestrian' ? 'contactStopPedestrian'
      : contactWith === 'map-end' ? 'contactStopMapEnd' : 'contactStop';
}

export const CONTACT_STOP_KEYS: ReadonlySet<MessageKey> = new Set(
  ['contactStop', 'contactStopCar', 'contactStopPedestrian', 'contactStopMapEnd']);
