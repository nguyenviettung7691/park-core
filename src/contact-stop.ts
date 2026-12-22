import type { ActorKind, MessageKey } from './contracts';

/** The message of a free-drive collision stop: what the car hit. */
export function contactStopKey(contactWith?: ActorKind | null): MessageKey {
  return contactWith === 'car' ? 'contactStopCar'
    : contactWith === 'pedestrian' ? 'contactStopPedestrian' : 'contactStop';
}

export const CONTACT_STOP_KEYS: ReadonlySet<MessageKey> = new Set(
  ['contactStop', 'contactStopCar', 'contactStopPedestrian']);
