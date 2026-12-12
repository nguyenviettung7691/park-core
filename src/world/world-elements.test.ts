import { describe, expect, it } from 'vitest';
import type { LearnerState } from './actors';
import { actorPoses, createActorWorld, stepActors } from './actors';
import { ambientSchedules, scheduleForMode } from './actor-schedules';
import { collidersForEnvironment } from './colliders';
import { mapLayouts } from './maps/index';
import { PROP_SPECS } from './props';
import {
  DEFAULT_WORLD_ELEMENTS,
  filterAmbient,
  filterProps,
  hasObstacles,
  isWorldElements,
} from './world-elements';

const ALL_OFF = { pedestrians: false, cars: false, obstacles: false };

describe('isWorldElements', () => {
  it('accepts valid values and rejects malformed ones', () => {
    expect(isWorldElements(DEFAULT_WORLD_ELEMENTS)).toBe(true);
    expect(isWorldElements({ pedestrians: false, cars: true, obstacles: false })).toBe(true);
    expect(isWorldElements(null)).toBe(false);
    expect(isWorldElements({})).toBe(false);
    expect(isWorldElements({ pedestrians: 'no', cars: true, obstacles: true })).toBe(false);
  });
});

describe('filterAmbient', () => {
  it('drops pedestrians only, or everything', () => {
    const entries = ambientSchedules['two-way'];
    const noPeds = filterAmbient(entries, { ...DEFAULT_WORLD_ELEMENTS, pedestrians: false });
    expect(noPeds.some((e) => e.actor.kind === 'pedestrian')).toBe(false);
    expect(noPeds.length).toBe(entries.filter((e) => e.actor.kind === 'car').length);
    expect(filterAmbient(entries, ALL_OFF)).toEqual([]);
  });

  it('scheduleForMode filters sandbox entries', () => {
    const { schedule } = scheduleForMode({
      kind: 'sandbox', environmentId: 'alley',
      worldElements: { pedestrians: true, cars: false, obstacles: true },
    });
    expect(schedule.entries.length).toBeGreaterThan(0);
    expect(schedule.entries.every((e) => e.actor.kind === 'pedestrian')).toBe(true);
  });

  it('an all-off schedule runs with zero actors', () => {
    const { schedule, rules } = scheduleForMode({
      kind: 'sandbox', environmentId: 'alley', worldElements: ALL_OFF,
    });
    let world = createActorWorld(schedule, rules);
    const learner: LearnerState = {
      footprint: [[99, 0, 99], [101, 0, 99], [101, 0, 101], [99, 0, 101]],
      headingRad: 0, signedSpeedMps: 0, gear: 'P', parkingBrake: true, indicator: 'off',
    };
    for (let i = 0; i < 600; i += 1) world = stepActors(world, learner, 1 / 120).state;
    expect(actorPoses(world).length).toBe(0);
  });
});

describe('props and colliders', () => {
  it('filterProps empties when obstacles are off', () => {
    expect(filterProps(mapLayouts.alley!.props, { ...DEFAULT_WORLD_ELEMENTS, obstacles: false }))
      .toEqual([]);
  });

  it('obstacles off drops prop colliders without poisoning the cache', () => {
    const props = mapLayouts.alley!.props;
    const solidIds = props.filter((p) => PROP_SPECS[p.kind].solid).map((p) => p.id);
    expect(solidIds.length).toBeGreaterThan(0);
    const off = collidersForEnvironment('alley', { ...DEFAULT_WORLD_ELEMENTS, obstacles: false });
    const offIds = new Set(off.map((b) => b.id));
    expect(props.some((p) => offIds.has(p.id))).toBe(false);
    const on = new Set(collidersForEnvironment('alley').map((b) => b.id));
    for (const id of solidIds) expect(on.has(id)).toBe(true);
  });
});

describe('hasObstacles', () => {
  it('is false without layout props', () => {
    expect(hasObstacles('garage')).toBe(false);
    expect(hasObstacles('roadside')).toBe(false);
    expect(hasObstacles('park')).toBe(true);
  });
});
