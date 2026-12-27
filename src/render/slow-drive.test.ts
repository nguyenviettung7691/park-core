import { describe, expect, it } from 'vitest';
import { createSlowDrive, type SlowDrive } from './slow-drive';

/** Turns of the loop, `ms` apart, for `seconds`. */
function run(drive: SlowDrive, ms: number, seconds: number) {
  for (let elapsed = 0; elapsed < seconds * 1000 - 1e-6; elapsed += ms) drive.frame(ms / 1000);
}
const HZ = (rate: number) => 1000 / rate;

describe('a drive that keeps up is not slow', () => {
  it.each([
    ['60 FPS', HZ(60)],
    ['a 120 Hz screen drawn at 80 FPS', HZ(80)],
    ['144 FPS', HZ(144)],
    ['55 FPS, a frame missed now and then', HZ(55)],
  ])('%s', (_name, ms) => {
    const drive = createSlowDrive();
    run(drive, ms, 120);
    expect(drive.frameMs()).toBeNull();
  });
});

describe('a drive that stays slow', () => {
  it.each([[45], [30], [20], [8]])('%i FPS is slow, and its frame time is known', (fps) => {
    const drive = createSlowDrive();
    run(drive, HZ(fps), 40);
    expect(drive.frameMs()).toBeCloseTo(Math.min(100, HZ(fps)), 3);
  });

  it('takes several seconds: eight after the first three', () => {
    const drive = createSlowDrive();
    run(drive, 25, 10.5);
    expect(drive.frameMs()).toBeNull();
    run(drive, 25, 1);
    expect(drive.frameMs()).toBeCloseTo(25, 3);
  });

  it('is slow when frames come unevenly, as they do on a 60 Hz screen that is missed every other time', () => {
    const drive = createSlowDrive();
    for (let i = 0; i < 500; i++) drive.frame((i % 2 ? HZ(30) : HZ(60)) / 1000);
    expect(drive.frameMs()).toBeCloseTo(25, 0);
  });
});

describe('what must not count', () => {
  it('one long frame, however long, and one every second', () => {
    const drive = createSlowDrive();
    run(drive, HZ(60), 5);
    drive.frame(60);
    run(drive, HZ(60), 5);
    for (let i = 0; i < 60; i++) {
      drive.frame(0.4);
      run(drive, HZ(60), 1);
    }
    expect(drive.frameMs()).toBeNull();
  });

  it('the first three seconds after each start and resume', () => {
    const drive = createSlowDrive();
    for (let i = 0; i < 30; i++) {
      drive.restart();
      run(drive, 80, 2.9);
      run(drive, HZ(60), 3);
    }
    expect(drive.frameMs()).toBeNull();
  });

  it('a burst that is over: as many good seconds make up for it', () => {
    const drive = createSlowDrive();
    run(drive, HZ(60), 10);
    run(drive, 40, 9);
    expect(drive.frameMs()).not.toBeNull();
    run(drive, HZ(60), 9);
    expect(drive.frameMs()).toBeNull();
  });

  it('a slow start of the drive that ended long ago', () => {
    const drive = createSlowDrive();
    run(drive, 40, 300);
    run(drive, HZ(60), 10);
    expect(drive.frameMs()).toBeNull();
  });
});

it('keeps counting over a pause: a learner who stops often is noticed too', () => {
  const drive = createSlowDrive();
  for (let i = 0; i < 4; i++) {
    drive.restart();
    run(drive, 40, 6);
  }
  expect(drive.frameMs()).toBeCloseTo(40, 3);
});

it('a pause does not carry a half-counted second over', () => {
  const drive = createSlowDrive();
  run(drive, 25, 11.5);
  const before = drive.frameMs();
  drive.restart();
  expect(drive.frameMs()).toBe(before);
});
