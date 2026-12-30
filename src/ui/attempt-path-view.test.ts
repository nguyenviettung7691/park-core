// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import type { AttemptSummary, FailureReason, StageId } from '../contracts';
import { readPath } from '../lessons/attempt-path';
import { pathOf } from '../lessons/attempt-path-test-utils';
import { scenarios } from '../lessons/scenarios';
import { vi } from '../messages';
import { createPathView } from './attempt-path-view';

afterEach(() => document.body.replaceChildren());

const base: AttemptSummary = {
  stageId: 1, vehicleId: 'sedan', outcome: 'success', failureReason: null, obstacleId: null,
  elapsedSimulationS: 12, closestSampledClearanceM: 0.35, peakSpeedMps: 1, directionChanges: 1, curbTouches: 0,
  nearMisses: [], observations: [], acknowledgedStepIds: [], usedAids: [],
};

const THERE_AND_BACK = [
  { speedMps: 0, forS: 2 }, { speedMps: 1, forS: 8 }, { speedMps: 0, forS: 3 }, { speedMps: -1, forS: 2 },
];

function show(summary: Partial<AttemptSummary>) {
  const listeners = new AbortController();
  const { figure, words } = createPathView({ ...base, ...summary }, listeners.signal)!;
  document.body.append(figure, words);
  return {
    figure, listeners,
    slider: figure.querySelector<HTMLInputElement>('input[type="range"]')!,
    part: (name: string) => [...figure.querySelectorAll<SVGElement>(`svg.path-drawing [data-part="${name}"]`)],
    words: [...words.querySelectorAll('li')].map((row) => row.textContent),
  };
}

const failed = (failureReason: FailureReason, obstacleId: string | null = null, stageId: StageId = 1): Partial<AttemptSummary> => {
  // Half a metre to the right of where the car stood, two metres ahead of its middle.
  const { moments } = readPath(pathOf(stageId, 'sedan', THERE_AND_BACK));
  const { xM, zM } = moments.at(-1)!;
  return {
    stageId, outcome: 'fail', failureReason, obstacleId,
    path: pathOf(stageId, 'sedan', THERE_AND_BACK, { failedAt: [xM + 0.8, zM - 2] }),
  };
};

describe('an attempt seen from above (#205)', () => {
  it('is left out for an attempt without a path', () => {
    expect(createPathView(base, new AbortController().signal)).toBeNull();
  });

  it('draws the bay and the car in their true shape, at one scale', () => {
    const { figure, part } = show({ path: pathOf(1, 'sedan', THERE_AND_BACK) });
    const svg = figure.querySelector('svg.path-drawing')!;
    expect(svg.hasAttribute('preserveAspectRatio')).toBe(false);
    const [bay] = part('bay');
    expect([bay!.getAttribute('width'), bay!.getAttribute('height')]).toEqual(['3', '6']);
    const body = part('car')[0]!.querySelector('[data-part="body"]')!;
    expect([body.getAttribute('width'), body.getAttribute('height')]).toEqual(['1.8', '4.6']);
  });

  it('shows the whole way, the bay and the place in the picture', () => {
    const { figure } = show(failed('collision', 'stage1-parked-left'));
    const [left, top, width, height] = figure.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number);
    // The car starts at z = 9 with 2.485 m behind its middle; the bay ends at z = -8.
    expect(top).toBeLessThan(-8);
    expect(top! + height!).toBeGreaterThan(9 + 2.485);
    expect(left).toBeLessThan(-1.5);
    expect(left! + width!).toBeGreaterThan(1.5);
  });

  it.each([[1, 0], [2, 180], [3, -90]] as const)(
    'turns lesson %i so that the car sets off upwards', (stageId, degrees) => {
      const { part } = show({ stageId, path: pathOf(stageId, 'sedan', THERE_AND_BACK) });
      const turned = Number(/^rotate\((-?[\d.]+)\)$/.exec(part('map')[0]!.getAttribute('transform')!)![1]);
      expect(((turned - degrees) % 360 + 360) % 360).toBeCloseTo(0, 1);
    });

  it('tells the way forward from the way back, and marks the stops', () => {
    const { part, words } = show({ path: pathOf(1, 'sedan', THERE_AND_BACK) });
    expect(part('forward')[0]!.getAttribute('d')).toMatch(/^M/);
    expect(part('back')[0]!.getAttribute('d')).toMatch(/^M/);
    expect(part('stop')).toHaveLength(1);
    expect(words).toContain(`${vi.pathForward} 8.0 m`);
    expect(words).toContain(`${vi.pathBack} 2.0 m`);
    expect(words.find((row) => row!.startsWith(vi.pathStops))).toMatch(/^.+ 1 lần: giây (9\.9|10\.0|10\.1)$/);
  });

  it('leaves out what there was none of', () => {
    const { part, words } = show({ path: pathOf(1, 'sedan', [{ speedMps: 1, forS: 5 }]) });
    expect(part('back')).toEqual([]);
    expect(part('stop')).toEqual([]);
    expect(words.join()).not.toContain(vi.pathBack);
    expect(words).toContain(vi.pathNoStops);
  });

  it('counts many stops without listing them all', () => {
    const legs = Array.from({ length: 18 }, (_, i) => ({ speedMps: i % 2 ? 0 : 1, forS: 1 }));
    const { words } = show({ path: pathOf(1, 'sedan', legs) });
    expect(words).toContain(`${vi.pathStops} 8 lần`);
  });

  it('says where the bay was from the start', () => {
    expect(show({ path: pathOf(1, 'sedan', THERE_AND_BACK) }).words)
      .toContain(`${vi.pathBay}: ${vi.baySideFront}, cách chỗ bắt đầu 14.0 m`);
    document.body.replaceChildren();
    expect(show({ stageId: 2, path: pathOf(2, 'sedan', THERE_AND_BACK) }).words)
      .toContain(`${vi.pathBay}: ${vi.baySideRear}, cách chỗ bắt đầu 17.0 m`);
  });

  describe('the place of the failure', () => {
    it.each([
      ['collision', 'stage1-parked-left', vi.pathCollision, true],
      ['curb-contact', 'roadside-curb-right', vi.pathCurbContact, true],
      ['wheel-stop-mounted', 'stage1-wheel-stop', vi.pathWheelStop, true],
      ['out-of-bounds', null, vi.pathOutOfBounds, true],
      ['tipped', null, vi.pathTipped, false],
      ['speed-envelope', null, vi.pathSpeed, false],
      ['missed-observation', null, vi.pathMissedObservation, false],
    ] as const)('is marked and named: %s', (reason, obstacleId, label, onCar) => {
      const { part, words } = show(failed(reason, obstacleId));
      expect(part('failure')).toHaveLength(1);
      expect(part('closest')).toEqual([]);
      const when = 'giây 15.0';
      expect(words).toContain(onCar
        ? `${label}: ở ${vi.baySideFrontRight} của xe, ${when}` : `${label}: ${when}`);
    });

    it('shows the edge of the driving area only when the car left it', () => {
      const out = show(failed('out-of-bounds'));
      expect(out.part('bounds')).toHaveLength(1);
      expect(out.words).toContain(vi.pathBounds);
      document.body.replaceChildren();
      const hit = show(failed('collision', 'stage1-parked-left'));
      expect(hit.part('bounds')).toEqual([]);
      expect(hit.words).not.toContain(vi.pathBounds);
    });

    it('stands out in what the car touched', () => {
      const { part } = show(failed('collision', 'stage1-parked-left'));
      expect(part('solid').filter((solid) => solid.hasAttribute('data-touched'))).toHaveLength(1);
    });
  });

  describe('after a success', () => {
    it('marks the closest pass, with the distance of the recap', () => {
      const { part, words } = show({ path: pathOf(1, 'sedan', THERE_AND_BACK, { behindM: 0.35 }) });
      expect(part('failure')).toEqual([]);
      expect(part('closest')).toHaveLength(1);
      expect(words).toContain(`${vi.historyClosestClearance}: 0.35 m, ở ${vi.baySideRear} của xe, giây 15.0`);
    });

    it('says why nothing is marked when the sensors measured nothing', () => {
      const { part, words } = show({ closestSampledClearanceM: null, path: pathOf(1, 'sedan', THERE_AND_BACK) });
      expect(part('closest')).toEqual([]);
      expect(words).toContain(vi.pathNothingNear);
    });
  });

  describe('what stood around', () => {
    it('is drawn as the lesson has it', () => {
      const { part } = show({ path: pathOf(1, 'sedan', THERE_AND_BACK) });
      const kinds = part('solid').map((solid) => solid.getAttribute('data-kind'));
      expect(kinds).toContain('wheel-stop');
      expect(kinds.filter((kind) => kind === 'obstacle').length).toBeGreaterThanOrEqual(2);
      expect(kinds).not.toContain('ground');
    });

    it('is left out when the lesson has another bay today', () => {
      const path = pathOf(1, 'sedan', THERE_AND_BACK);
      const { part } = show({ ...failed('out-of-bounds'), path: { ...path, bay: [0, -520, 150, 300, 0] } });
      expect(part('bay')).toHaveLength(1);
      expect(part('solid')).toEqual([]);
      expect(part('bounds')).toEqual([]);
    });

    it.each(Object.keys(scenarios).map(Number) as StageId[])('leaves the way free in lesson %i', (stageId) => {
      // Neither the floor nor a deck above it may cover the picture, and the rest of the map stays out of it.
      const { part, figure } = show({ stageId, path: pathOf(stageId, 'sedan', [{ speedMps: 0, forS: 1 }]) });
      const [, , width, height] = figure.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number);
      for (const solid of part('solid')) {
        const area = Number(solid.getAttribute('width')) * Number(solid.getAttribute('height'));
        expect(area).toBeLessThan(width! * height! * 4);
      }
      expect(part('solid').length).toBeLessThan(40);
    });
  });

  describe('the slider', () => {
    const carAt = (figure: HTMLElement) => figure.querySelector('[data-part="car"]')!.getAttribute('transform');
    const move = (slider: HTMLInputElement, value: number) => {
      slider.value = String(value);
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    };

    it('starts where the attempt ended and has a name', () => {
      const { figure, slider } = show({ path: pathOf(1, 'sedan', THERE_AND_BACK) });
      expect(slider.value).toBe(slider.max);
      expect(slider.min).toBe('0');
      expect(slider.step).toBe('1');
      expect(slider.labels![0]!.textContent).toBe(vi.pathSlider);
      expect(carAt(figure)).toBe('translate(0 3) rotate(0)');
    });

    it('moves the car along the path and says where it is', () => {
      const { figure, slider } = show({ path: pathOf(1, 'sedan', THERE_AND_BACK) });
      move(slider, 0);
      expect(carAt(figure)).toBe('translate(0 9) rotate(0)');
      expect(slider.getAttribute('aria-valuetext'))
        .toBe(`0.0 giây, ${vi.pathAtStart}, cách giữa ô đỗ 14.0 m`);
      const { stops } = readPath(pathOf(1, 'sedan', THERE_AND_BACK));
      move(slider, stops[0]!.moment);
      expect(slider.getAttribute('aria-valuetext')).toMatch(/^10\.\d giây, dừng 3\.\d giây, cách giữa ô đỗ 6\.0 m$/);
      move(slider, stops[0]!.moment - 5);
      expect(slider.getAttribute('aria-valuetext')).toContain(`giây, ${vi.pathForwardNow}, cách`);
      move(slider, stops[0]!.moment + 5);
      expect(slider.getAttribute('aria-valuetext')).toContain(`giây, ${vi.pathBackNow}, cách`);
      expect(figure.querySelector('.setting-value')!.textContent).toBe(slider.getAttribute('aria-valuetext'));
    });

    it('says at the end that the attempt is over', () => {
      const { slider } = show({ path: pathOf(1, 'sedan', THERE_AND_BACK) });
      expect(slider.getAttribute('aria-valuetext')).toBe(`15.0 giây, ${vi.pathAtEnd}, cách giữa ô đỗ 8.0 m`);
    });

    it('stops listening with the screen', () => {
      const { figure, slider, listeners } = show({ path: pathOf(1, 'sedan', THERE_AND_BACK) });
      const before = carAt(figure);
      listeners.abort();
      move(slider, 0);
      expect(carAt(figure)).toBe(before);
    });
  });

  it('has a name, and leaves the words to the list beside the picture', () => {
    const { figure } = show({ path: pathOf(1, 'sedan', THERE_AND_BACK) });
    expect(document.getElementById(figure.getAttribute('aria-labelledby')!)!.textContent).toBe(vi.pathTitle);
    const svg = figure.querySelector('svg.path-drawing')!;
    expect(svg.getAttribute('role')).toBe('img');
    expect(document.getElementById(svg.getAttribute('aria-labelledby')!)!.textContent).toBe(vi.pathTitle);
    expect(document.getElementById(svg.getAttribute('aria-describedby')!)!.classList).toContain('path-legend');
    for (const swatch of document.querySelectorAll('.path-legend svg')) {
      expect(swatch.getAttribute('aria-hidden')).toBe('true');
    }
  });
});
