/**
 * Gives an element the pointer lock and says whether it has it. A browser wants a click for that. Only a page that
 * already holds the lock may move it to another element of its document without one, however long after the click
 * (https://w3c.github.io/pointerlock/; Chromium does not even ask its browser process). A run of six cases rests on
 * that: it takes the lock once and moves it from the stage to each case's canvas and back, never letting go (#227).
 */
export function lockPointer(target: HTMLElement): Promise<boolean> {
  if (document.pointerLockElement === target) return Promise.resolve(true);
  if (typeof target.requestPointerLock !== 'function') return Promise.resolve(false);
  return new Promise((resolve) => {
    const settle = () => {
      document.removeEventListener('pointerlockchange', onChange);
      document.removeEventListener('pointerlockerror', settle);
      resolve(document.pointerLockElement === target);
    };
    // One about an earlier element may still be on its way.
    const onChange = () => { if (document.pointerLockElement === target) settle(); };
    document.addEventListener('pointerlockchange', onChange);
    document.addEventListener('pointerlockerror', settle);
    try {
      const request: unknown = target.requestPointerLock();
      if (request instanceof Promise) request.then(settle, settle);
    } catch { settle(); }
  });
}
