/*
 * Pointer lock for browser tests on a developer's computer (#136). While a page holds the real lock,
 * a screenshot or a resize makes even the headless shell confine the desktop cursor. With this the
 * page never asks the browser for it. GitHub's tests run with the real one.
 */
import type { Plugin } from 'vite';

/** Runs inside the page, so it must not use anything from this module. */
export function installStandInLock(): void {
  let locked: Element | null = null;
  // A microtask, because some tests stop the page's timers.
  const change = (element: Element | null) => Promise.resolve().then(() => {
    if (!element && !locked) return;
    locked = element;
    document.dispatchEvent(new Event('pointerlockchange'));
  });
  Object.defineProperty(document, 'pointerLockElement', {
    configurable: true, get: () => (locked?.isConnected ? locked : null),
  });
  Element.prototype.requestPointerLock = function requestPointerLock() { return change(this); };
  document.exitPointerLock = () => { void change(null); };
}

/** Gives every page of the development server the stand-in. */
export function standInLock() {
  return {
    name: 'park-core-stand-in-lock',
    apply: 'serve',
    transformIndexHtml: () => [
      { tag: 'script', injectTo: 'head-prepend' as const, children: `(${installStandInLock})()` },
    ],
  } satisfies Plugin;
}
