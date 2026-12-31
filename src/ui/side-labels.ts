import type { BaySide } from '../bay-practice';
import type { MessageKey } from '../contracts';

/** A side of the car in words, such as "phía trước bên phải". */
export const SIDE_MESSAGES = {
  front: 'baySideFront', 'front-right': 'baySideFrontRight', right: 'baySideRight', 'rear-right': 'baySideRearRight',
  rear: 'baySideRear', 'rear-left': 'baySideRearLeft', left: 'baySideLeft', 'front-left': 'baySideFrontLeft',
} as const satisfies Record<BaySide, MessageKey>;
