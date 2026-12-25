import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { standInLock } from '../../tools/stand-in-lock.ts';

/** A page as the development server sends it, with its scripts run. */
function page() {
  const [{ children }] = standInLock().transformIndexHtml();
  const { window } = new JSDOM(
    `<head><script>${children}</script></head><body><canvas></canvas></body>`, { runScripts: 'dangerously' });
  const { document } = window;
  const canvas = document.querySelector('canvas');
  const changes = [];
  document.addEventListener('pointerlockchange', () => changes.push(document.pointerLockElement));
  return { document, canvas, changes };
}

describe('the stand-in pointer lock', () => {
  it('runs before anything else on the page, and never in a build', () => {
    const plugin = standInLock();
    expect(plugin.apply).toBe('serve');
    expect(plugin.transformIndexHtml()).toEqual([
      { tag: 'script', injectTo: 'head-prepend', children: expect.any(String) },
    ]);
  });

  it('locks: the event comes after the request, and before its promise', async () => {
    const { document, canvas, changes } = page();
    expect(document.pointerLockElement).toBe(null);
    const request = canvas.requestPointerLock();
    expect(changes).toEqual([]);
    await request;
    expect(changes).toEqual([canvas]);
    expect(document.pointerLockElement).toBe(canvas);
  });

  it('releases once, with an event', async () => {
    const { document, canvas, changes } = page();
    await canvas.requestPointerLock();
    document.exitPointerLock();
    document.exitPointerLock();
    await Promise.resolve();
    expect(changes).toEqual([canvas, null]);
  });

  it('holds no element that has left the page', async () => {
    const { document, canvas } = page();
    await canvas.requestPointerLock();
    canvas.remove();
    expect(document.pointerLockElement).toBe(null);
  });
});
