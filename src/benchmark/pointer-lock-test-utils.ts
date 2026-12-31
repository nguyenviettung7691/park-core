/** What a browser allows, for unit tests: jsdom has no pointer lock. */
export interface LockRules {
  /** False: the browser gives no lock, not even for a click. */
  allowed: boolean;
  /** False: the browser wants a click also from a page that already holds the lock, as none should. */
  movable: boolean;
  /** The element with the lock. */
  readonly holder: Element | null;
  /** What the page asked for, and whether it needed the click of a person: a move does not. */
  readonly requests: { readonly target: string; readonly from: 'click' | 'move' | 'nothing' }[];
  /** The person presses Escape, or the window loses the focus: only another click gives the lock again. */
  takeAway(): void;
  uninstall(): void;
}

/**
 * The rules of the specification (https://w3c.github.io/pointerlock/) and of Chromium: a click gives the lock, a page
 * that has it may move it within the document, and an element that leaves the document loses it.
 */
export function installLockRules(): LockRules {
  let holder: Element | null = null;
  let clicked = false;
  const connected = () => (holder?.isConnected ? holder : null);
  const announce = (type: 'pointerlockchange' | 'pointerlockerror') => document.dispatchEvent(new Event(type));
  const onClick = () => {
    clicked = true;
    // Real clicks count for some seconds, but a case can take longer to load than that.
    queueMicrotask(() => { clicked = false; });
  };
  const rules = {
    allowed: true,
    movable: true,
    get holder() { return connected(); },
    requests: [] as { target: string; from: 'click' | 'move' | 'nothing' }[],
    takeAway() {
      if (!connected()) return;
      holder = null;
      announce('pointerlockchange');
    },
    uninstall() {
      document.removeEventListener('click', onClick, true);
      Reflect.deleteProperty(document, 'pointerLockElement');
      Reflect.deleteProperty(document, 'exitPointerLock');
      Reflect.deleteProperty(Element.prototype, 'requestPointerLock');
    },
  };
  document.addEventListener('click', onClick, true);
  Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: connected });
  Object.defineProperty(document, 'exitPointerLock', {
    configurable: true,
    value: () => {
      if (!connected()) return;
      holder = null;
      queueMicrotask(() => announce('pointerlockchange'));
    },
  });
  Object.defineProperty(Element.prototype, 'requestPointerLock', {
    configurable: true, writable: true,
    value: async function requestPointerLock(this: Element) {
      const from = connected() ? 'move' : clicked ? 'click' : 'nothing';
      rules.requests.push({ target: this.id, from });
      const given = this.isConnected && rules.allowed && (from === 'click' || (from === 'move' && rules.movable));
      await Promise.resolve();
      if (!given) {
        announce('pointerlockerror');
        throw new DOMException('Refused', 'NotAllowedError');
      }
      holder = this;
      announce('pointerlockchange');
    },
  });
  return rules;
}
