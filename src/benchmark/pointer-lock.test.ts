// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { lockPointer } from './pointer-lock';
import { installLockRules, type LockRules } from './pointer-lock-test-utils';

let rules: LockRules;
const add = (id: string) => document.body.appendChild(Object.assign(document.createElement('div'), { id }));
/** Asks within a click, as a button does. */
function fromClick(target: HTMLElement): Promise<boolean> {
  let answer!: Promise<boolean>;
  const button = document.body.appendChild(document.createElement('button'));
  button.addEventListener('click', () => { answer = lockPointer(target); });
  button.click();
  return answer;
}

beforeEach(() => { document.body.innerHTML = ''; rules = installLockRules(); });
afterEach(() => rules.uninstall());

describe('the pointer lock of a benchmark run', () => {
  it('is given for a click, and then moves to another element without one', async () => {
    const stage = add('stage'), canvas = add('canvas');
    expect(await fromClick(stage)).toBe(true);
    expect(await lockPointer(canvas)).toBe(true);
    expect(document.pointerLockElement).toBe(canvas);
    expect(rules.requests).toEqual([{ target: 'stage', from: 'click' }, { target: 'canvas', from: 'move' }]);
  });

  it('says no when the browser refuses, and asks nothing for an element that has it', async () => {
    const stage = add('stage');
    expect(await lockPointer(stage)).toBe(false);
    rules.allowed = false;
    expect(await fromClick(stage)).toBe(false);
    rules.allowed = true;
    await fromClick(stage);
    const asked = rules.requests.length;
    expect(await lockPointer(stage)).toBe(true);
    expect(rules.requests).toHaveLength(asked);
  });

  it('waits for the event of a browser that returns no promise', async () => {
    const stage = add('stage');
    let given = false;
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => (given ? stage : null) });
    stage.requestPointerLock = (() => undefined) as unknown as typeof stage.requestPointerLock;
    const answer = lockPointer(stage);
    document.dispatchEvent(new Event('pointerlockchange')); // of something before
    given = true;
    document.dispatchEvent(new Event('pointerlockchange'));
    expect(await answer).toBe(true);
    given = false;
    const refused = lockPointer(stage);
    document.dispatchEvent(new Event('pointerlockerror'));
    expect(await refused).toBe(false);
  });

  it('says no in a browser without pointer lock', async () => {
    rules.uninstall();
    expect(await lockPointer(add('stage'))).toBe(false);
  });
});
