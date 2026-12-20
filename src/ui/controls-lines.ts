import type { DeviceContext } from '../input/bindings';
import type { InputSource } from '../contracts';
import { vi } from '../messages';
import { getDeviceContext } from './control-text';
import type { GuideKind } from './gamepad-guide';

/* Which guide template each device reads, and the context its tokens resolve against (#102). */

export type GuideDevice = 'keyboard' | GuideKind;

/** The controls guide template for a device; `{action}` tokens resolve when it is rendered. */
export function controlsTemplate(device: GuideDevice): string {
  if (device === 'keyboard') return vi.controlsHelp;
  const intro = device === 'wheel' ? vi.guideIntroWheel : vi.guideIntroGamepad;
  return `${intro} ${vi.guideActions} ${vi.guideKeyboardTail}`;
}

/** The live device context, but for the guide the player is looking at (the figure switch may differ). */
export function guideContext(source: InputSource, kind: GuideKind): DeviceContext {
  return { ...getDeviceContext(), source, kind };
}
