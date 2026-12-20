import {
  controlLabel, KEYBOARD_BINDINGS, KEYBOARD_NOTE, type ControlAction, type DeviceContext,
} from '../input/bindings';

/* Expands {action} tokens in message templates for the current device (#102). */

/** `{action}` follows the device; `{kb:action}` always names the keyboard key, with no note. */
export const TOKEN = /\{(kb:)?([A-Za-z0-9]+)\}/g;

export const DEFAULT_DEVICE_CONTEXT: DeviceContext = {
  source: 'keyboard', kind: 'gamepad', calibration: null, lamps: null, switches: null,
};

const ACTIONS = Object.keys(KEYBOARD_BINDINGS) as ControlAction[];

function isAction(name: string): name is ControlAction {
  return Object.prototype.hasOwnProperty.call(KEYBOARD_BINDINGS, name);
}

let current: DeviceContext = DEFAULT_DEVICE_CONTEXT;
let currentKey = contextKey(current);
let version = 0;
const listeners = new Set<() => void>();

/** What the player would read for every action: equal keys render identical text. */
function contextKey(ctx: DeviceContext): string {
  return ACTIONS.map((action) => controlLabel(action, ctx).text).join('|');
}

export function getDeviceContext(): DeviceContext {
  return current;
}

export function setDeviceContext(ctx: DeviceContext): void {
  const key = contextKey(ctx);
  current = ctx;
  if (key === currentKey) return;
  currentKey = key;
  version++;
  for (const listener of [...listeners]) listener();
}

/** Changes whenever the control text changes; renderers fold it into their cache keys. */
export function deviceContextVersion(): number {
  return version;
}

export function onDeviceContextChange(listener: () => void, signal?: AbortSignal): void {
  if (signal?.aborted) return;
  listeners.add(listener);
  signal?.addEventListener('abort', () => listeners.delete(listener), { once: true });
}

/** The control actions a template names; other `{placeholders}` are not control tokens. */
export function controlTokens(template: string): ControlAction[] {
  return [...template.matchAll(TOKEN)].map((match) => match[2]!).filter(isAction);
}

/** Template with each `{action}` replaced by the plain-text label for the device. */
export function formatControls(template: string, ctx: DeviceContext = current): string {
  return template.replace(TOKEN, (whole, keyboard: string | undefined, name: string) => {
    if (!isAction(name)) return whole;
    return keyboard ? KEYBOARD_BINDINGS[name].label : controlLabel(name, ctx).text;
  });
}

/** Same expansion as DOM: each keycap is a `kbd.keycap`, the keyboard note stays plain text. */
export function renderControls(template: string, ctx: DeviceContext = current): DocumentFragment {
  const fragment = document.createDocumentFragment();
  let cursor = 0;
  for (const match of template.matchAll(TOKEN)) {
    const name = match[2]!;
    if (!isAction(name)) continue;
    const at = match.index;
    if (at > cursor) fragment.append(template.slice(cursor, at));
    const label = match[1]
      ? { caps: [KEYBOARD_BINDINGS[name].label], keyboardOnly: false }
      : controlLabel(name, ctx);
    label.caps.forEach((cap, index) => {
      if (index > 0) fragment.append(' + ');
      const key = document.createElement('kbd');
      key.className = 'keycap';
      key.textContent = cap;
      fragment.append(key);
    });
    if (label.keyboardOnly) fragment.append(` ${KEYBOARD_NOTE}`);
    cursor = at + match[0].length;
  }
  if (cursor < template.length) fragment.append(template.slice(cursor));
  return fragment;
}
