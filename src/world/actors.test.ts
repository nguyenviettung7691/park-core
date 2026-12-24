import { describe, expect, it } from 'vitest';
import type {
  ActorDefinition,
  ActorSchedule,
  FloorProfile,
  Gear,
  Indicator,
  LessonActorEntry,
  Vec3Data,
} from '../contracts';
import {
  activeActorCount,
  actorBoxes,
  actorPoses,
  actorTimeS,
  createActorWorld,
  rulesForScenario,
  stepActors,
  ACCEL_MPS2,
  BLOCKED_WAIT_S,
  HELD_BY_LEARNER_MAX_S,
  CAR_DECEL_MPS2,
  LESSON_LIFETIME_S,
  NEAR_MISS_REARM_S,
  COMFORT_DECEL_MPS2,
  GIVE_WAY_MAX_S,
  PASS_STANDOFF_M,
  type ActorPose,
  type ActorWorldState,
  type LearnerState,
} from './actors';
import { scenarios } from '../lessons/scenarios';
import { ambientSchedules, car as npcCar, passDetour, turnRoundDetour, waitDetour, waitOrReverseDetour } from './actor-schedules';
import { poseLearner } from './actor-schedules-test-utils';
import { orientedRectangle, polygonsOverlap } from './footprint';
import { toBoxWorld } from './oriented-box';
import { profiles } from '../vehicle/profiles';

const DT = 1 / 120;

function actor(id: string, path: ActorDefinition['path'], cruiseMps = 1.4): ActorDefinition {
  return {
    id, kind: 'pedestrian', halfExtentsM: [0.25, 0.9, 0.2], path, cruiseMps,
    detour: { kind: 'turn-back' },
  };
}

function entry(
  trigger: LessonActorEntry['trigger'],
  overrides: Partial<LessonActorEntry> & { path?: ActorDefinition['path']; cruiseMps?: number } = {},
): LessonActorEntry {
  const { path = [[0, 0], [10, 0]], cruiseMps, ...rest } = overrides;
  return {
    actor: actor('walker', path, cruiseMps), trigger, delayS: 0,
    checkMoment: 'moving-off', side: 'left', ...rest,
  };
}

const lesson = (...entries: LessonActorEntry[]): ActorSchedule => ({ kind: 'lesson', entries });

function learner(overrides: Partial<{
  gear: Gear; parkingBrake: boolean; speed: number; indicator: Indicator;
}> = {}): LearnerState {
  const { gear = 'P', parkingBrake = true, speed = 0, indicator = 'off' } = overrides;
  return {
    footprint: [[99, 0, 99], [101, 0, 99], [101, 0, 101], [99, 0, 101]],
    headingRad: 0, signedSpeedMps: speed, gear, parkingBrake, indicator,
  };
}

function run(state: ActorWorldState, input: LearnerState, steps: number): ActorWorldState {
  let current = state;
  for (let i = 0; i < steps; i += 1) current = stepActors(current, input, DT).state;
  return current;
}

describe('scripted actors', () => {
  it('untriggered lesson actors are hidden', () => {
    const world = createActorWorld(lesson(entry('moving-off'), entry('first-stop')), 'coach');
    expect(actorPoses(world).every((pose) => !pose.visible)).toBe(true);
    expect(activeActorCount(world)).toBe(0);
    expect(activeActorCount(run(world, learner(), 240))).toBe(0);
  });

  it('moving-off fires once gear D or R, brake released and |speed| > 0.2', () => {
    let world = createActorWorld(lesson(entry('moving-off', { path: [[3, 4], [9, 4]] })), 'coach');
    world = run(world, learner({ gear: 'D', parkingBrake: true, speed: 1 }), 10);
    expect(activeActorCount(world)).toBe(0);
    world = run(world, learner({ gear: 'N', parkingBrake: false, speed: 1 }), 10);
    expect(activeActorCount(world)).toBe(0);
    world = run(world, learner({ gear: 'D', parkingBrake: false, speed: 0.1 }), 10);
    expect(activeActorCount(world)).toBe(0);
    world = stepActors(world, learner({ gear: 'D', parkingBrake: false, speed: 1 }), DT).state;
    expect(activeActorCount(world)).toBe(1);
    const pose = actorPoses(world)[0];
    expect(pose.visible).toBe(true);
    expect(pose.positionM[0]).toBeCloseTo(3, 9);
    expect(pose.positionM[2]).toBeCloseTo(4, 9);
    expect(pose.positionM[1]).toBeCloseTo(0.9, 9);
  });

  it('moving-off also fires in reverse', () => {
    const world = stepActors(
      createActorWorld(lesson(entry('moving-off')), 'coach'),
      learner({ gear: 'R', parkingBrake: false, speed: -0.5 }), DT,
    ).state;
    expect(activeActorCount(world)).toBe(1);
  });

  it('trigger fires at most once', () => {
    const quick = { path: [[0, 0], [0.5, 0]] as ActorDefinition['path'], cruiseMps: 5 };
    const check = (trigger: LessonActorEntry['trigger'], on: LearnerState, off: LearnerState) => {
      let world = createActorWorld(lesson(entry(trigger, quick)), 'coach');
      let seenActive = false;
      let finished = false;
      for (const input of [on, off, on]) {
        for (let i = 0; i < 60; i += 1) {
          world = stepActors(world, input, DT).state;
          const count = activeActorCount(world);
          if (finished) expect(count, `${trigger} re-fired`).toBe(0);
          else if (count === 1) seenActive = true;
          else if (seenActive) finished = true;
        }
      }
      expect(seenActive).toBe(true);
      expect(finished).toBe(true);
    };
    check('reverse-selected', learner({ gear: 'R' }), learner({ gear: 'D' }));
    check('indicator-right', learner({ indicator: 'right' }), learner());
    check('indicator-left', learner({ indicator: 'left' }), learner());
  });

  it('first-stop needs prior motion', () => {
    const still = run(createActorWorld(lesson(entry('first-stop')), 'coach'), learner(), 600);
    expect(activeActorCount(still)).toBe(0);

    let world = createActorWorld(lesson(entry('first-stop')), 'coach');
    world = run(world, learner({ gear: 'D', parkingBrake: false, speed: 1 }), 120);
    expect(activeActorCount(world)).toBe(0);
    world = run(world, learner({ gear: 'D', parkingBrake: false, speed: 0.1 }), 50);
    expect(activeActorCount(world)).toBe(0);
    world = run(world, learner({ gear: 'D', parkingBrake: false, speed: 0.1 }), 10);
    expect(activeActorCount(world)).toBe(1);
  });

  it('delay is honoured on simulation time', () => {
    let world = createActorWorld(lesson(entry('reverse-selected', { delayS: 1.5 })), 'coach');
    world = stepActors(world, learner({ gear: 'R' }), DT).state;
    const triggerS = actorTimeS(world);
    const input = learner({ gear: 'R' });
    while (actorTimeS(world) < triggerS + 1.49 - 1e-9) world = stepActors(world, input, DT).state;
    expect(actorPoses(world)[0].visible).toBe(false);
    while (actorTimeS(world) < triggerS + 1.5 - 1e-9) world = stepActors(world, input, DT).state;
    expect(actorTimeS(world)).toBeCloseTo(triggerS + 1.5, 6);
    expect(actorPoses(world)[0].visible).toBe(true);
  });

  it('follows the polyline at cruise speed', () => {
    let world = createActorWorld(
      lesson(entry('moving-off', { path: [[0, 0], [10, 0], [10, 10]], cruiseMps: 1.4 })),
      'coach',
    );
    world = stepActors(world, learner({ gear: 'D', parkingBrake: false, speed: 1 }), DT).state;
    const first = actorPoses(world)[0];
    expect(first.yawRad).toBeCloseTo(Math.atan2(-1, 0), 9); // along +x
    world = run(world, learner({ gear: 'D', parkingBrake: false, speed: 1 }), 1200);
    const pose = actorPoses(world)[0];
    expect(pose.visible).toBe(true);
    expect(Math.abs(pose.positionM[0] - 10)).toBeLessThan(0.02);
    expect(Math.abs(pose.positionM[2] - 4)).toBeLessThan(0.02);
    expect(pose.yawRad).toBeCloseTo(Math.PI, 9); // local -z faces +z
    expect(Math.abs(pose.strideM - 14)).toBeLessThan(0.02);
    const [box] = actorBoxes(world);
    expect(box.centerM).toEqual(pose.positionM);
    expect(box.yawRad).toBe(pose.yawRad);
  });

  it('finishes at the path end and hides', () => {
    let world = createActorWorld(
      lesson(entry('moving-off', { path: [[0, 0], [2, 0]], cruiseMps: 1 })), 'coach',
    );
    const input = learner({ gear: 'D', parkingBrake: false, speed: 1 });
    world = run(world, input, 200);
    expect(activeActorCount(world)).toBe(1);
    world = run(world, input, 60);
    expect(activeActorCount(world)).toBe(0);
    expect(actorPoses(world)[0].visible).toBe(false);
    expect(actorBoxes(world)).toEqual([]);
    expect(activeActorCount(run(world, input, 600))).toBe(0);
  });

  it('forceTriggersAtS treats every lesson trigger as fired at that time', () => {
    const world = createActorWorld(
      lesson(entry('first-stop'), entry('indicator-left', { delayS: 1 })), 'coach',
      { forceTriggersAtS: 2 },
    );
    expect(activeActorCount(world)).toBe(0);
    let current = run(world, learner(), 240);
    expect(actorPoses(current).map((pose) => pose.visible)).toEqual([true, false]);
    current = run(current, learner(), 120);
    expect(actorPoses(current).map((pose) => pose.visible)).toEqual([true, true]);
  });

  it('ambient entries start at startS and repeat each periodS', () => {
    const schedule: ActorSchedule = {
      kind: 'ambient',
      entries: [{ actor: actor('passer', [[0, 0], [2, 0]], 1), startS: 5, periodS: 30 }],
    };
    let world = createActorWorld(schedule, 'realistic');
    const input = learner();
    const visibleAt = (timeS: number) => {
      while (actorTimeS(world) < timeS - 1e-9) world = stepActors(world, input, DT).state;
      return actorPoses(world)[0].visible;
    };
    expect(visibleAt(4.9)).toBe(false);
    expect(visibleAt(5.01)).toBe(true);
    expect(visibleAt(10)).toBe(false);
    expect(visibleAt(34.9)).toBe(false);
    expect(visibleAt(35.01)).toBe(true);
    expect(visibleAt(40)).toBe(false);
  });

  it('same inputs give identical state', () => {
    const schedule = lesson(
      entry('moving-off', { path: [[0, 0], [5, 0], [5, 5]] }),
      entry('indicator-right', { delayS: 0.7 }),
    );
    const script = (step: number): LearnerState => learner({
      gear: step < 100 ? 'P' : step < 1500 ? 'D' : 'R',
      parkingBrake: step < 100,
      speed: step < 100 ? 0 : step % 400 < 200 ? 1 : 0,
      indicator: step > 700 && step < 900 ? 'right' : 'off',
    });
    const record = () => {
      let world = createActorWorld(schedule, 'coach');
      const frames: unknown[] = [];
      for (let step = 0; step < 3000; step += 1) {
        world = stepActors(world, script(step), DT).state;
        frames.push(actorPoses(world));
      }
      return frames;
    };
    expect(record()).toEqual(record());
  });

  it('reports no contact or near miss for a distant learner and freezes state', () => {
    const world = createActorWorld(lesson(entry('moving-off')), 'coach');
    const result = stepActors(world, learner(), DT);
    expect(result.contactId).toBeNull();
    expect(result.nearMissIds).toEqual([]);
    expect(Object.isFrozen(result.state)).toBe(true);
  });

  it('coach rules on the easy tier only', () => {
    for (const scenario of Object.values(scenarios)) {
      expect(rulesForScenario(scenario), String(scenario.stageId))
        .toBe(scenario.strictness === 'easy' ? 'coach' : 'realistic');
    }
  });

  describe('yield, contact and detours', () => {
    const CAR_SPEED = 20 / 3.6;

    function car(id: string, path: ActorDefinition['path']): ActorDefinition {
      return {
        id, kind: 'car', halfExtentsM: [0.9, 0.7, 2.2], path, cruiseMps: CAR_SPEED,
        detour: { kind: 'turn-back' },
      };
    }

    const forced = (definition: ActorDefinition): ActorSchedule => lesson({
      actor: definition, trigger: 'moving-off', delayS: 0, checkMoment: 'moving-off', side: 'left',
    });

    function rectangle(minX: number, maxX: number, minZ: number, maxZ: number, speed = 0) {
      return {
        footprint: [[minX, 0, minZ], [maxX, 0, minZ], [maxX, 0, maxZ], [minX, 0, maxZ]],
        headingRad: 0, signedSpeedMps: speed, gear: 'D' as Gear, parkingBrake: false,
        indicator: 'off' as Indicator,
      } satisfies LearnerState;
    }

    const start = (definition: ActorDefinition, rules: 'coach' | 'realistic') => createActorWorld(
      forced(definition), rules, { forceTriggersAtS: 0 },
    );
    const speedOf = (world: ActorWorldState) => world.cursors[0].speedMps;
    const distanceOf = (world: ActorWorldState) => world.cursors[0].distanceM;

    it('realistic car brakes at 6 m/s²', () => {
      let world = start(car('car-a', [[0, 0], [0, -80]]), 'realistic');
      // Learner box across the path, near edge 10 m ahead of the origin.
      const blocker = rectangle(-3, 3, -13, -10);
      let braked = 0;
      let previous = speedOf(world);
      for (let i = 0; i < 300; i += 1) {
        const result = stepActors(world, blocker, DT);
        world = result.state;
        expect(result.contactId).toBeNull();
        if (actorPoses(world)[0].braking && previous > 0.06) {
          expect(previous - speedOf(world)).toBeCloseTo(CAR_DECEL_MPS2 * DT, 9);
          braked += 1;
        }
        previous = speedOf(world);
      }
      expect(braked).toBeGreaterThan(50);
      expect(speedOf(world)).toBe(0);
    });

    it('realistic rules allow a late cut-in', () => {
      let world = start(car('car-a', [[0, 0], [0, -80]]), 'realistic');
      world = run(world, learner(), 60);
      const front = actorBoxes(world)[0].centerM[2] - 2.2;
      const cutIn = rectangle(-3, 3, front - 3, front - 1);
      let contact: string | null = null;
      for (let i = 0; i < 60 && contact === null; i += 1) {
        const result = stepActors(world, cutIn, DT);
        world = result.state;
        contact = result.contactId;
      }
      expect(contact).toBe('car-a');
    });

    it('coach rules never let actor motion cause contact', () => {
      let world = start(car('car-a', [[0, 0], [0, -80]]), 'coach');
      world = run(world, learner(), 60);
      const front = actorBoxes(world)[0].centerM[2] - 2.2;
      const cutIn = rectangle(-3, 3, front - 3, front - 1);
      let held = false;
      let heldAt = 0;
      for (let i = 0; i < 240; i += 1) {
        const result = stepActors(world, cutIn, DT);
        world = result.state;
        expect(result.contactId).toBeNull();
        if (held) expect(distanceOf(world)).toBe(heldAt);
        else if (speedOf(world) === 0) { held = true; heldAt = distanceOf(world); }
      }
      expect(held).toBe(true);
    });

    it('coach rules: learner driving into a stopped pedestrian is a contact', () => {
      let world = start(actor('ped-1', [[0, 0], [10, 0]]), 'coach');
      const wall = rectangle(4, 6, -1, 1);
      for (let i = 0; i < 480; i += 1) {
        const result = stepActors(world, wall, DT);
        world = result.state;
        expect(result.contactId).toBeNull();
      }
      expect(speedOf(world)).toBe(0);
      const front = actorBoxes(world)[0].centerM[0] + 0.2;
      const driven = stepActors(world, rectangle(front - 0.4, front + 2, -1, 1, 1), DT);
      expect(driven.contactId).toBe('ped-1');
    });

    it('near miss emitted once per encounter, only when the learner was moving', () => {
      let world = start(actor('ped-1', [[0, 0], [10, 0]]), 'realistic');
      const emitted: string[] = [];
      let minX = 8;
      for (let i = 0; i < 600; i += 1) {
        if (i < 420) minX -= 1 * DT;
        const result = stepActors(world, rectangle(minX, minX + 1.5, -1, 1, i < 420 ? 1 : 0), DT);
        world = result.state;
        emitted.push(...result.nearMissIds);
      }
      expect(emitted).toEqual(['ped-1']);

      let still = start(actor('ped-1', [[0, 0], [10, 0]]), 'realistic');
      const quiet: string[] = [];
      for (let i = 0; i < 240; i += 1) {
        const result = stepActors(still, rectangle(1, 2.5, -1, 1), DT);
        still = result.state;
        quiet.push(...result.nearMissIds);
      }
      expect(quiet).toEqual([]);
    });

    describe('near-miss latch per encounter', () => {
      /** Learner moving at 1 m/s either in the actor's corridor or well clear of it. */
      const blockedLearner = () => rectangle(0.8, 2.3, -1, 1, 1);
      const clearLearner = () => rectangle(0.8, 2.3, 20, 22, 1);
      const phase = (world: ActorWorldState, input: () => LearnerState, seconds: number,
        emitted: string[]): ActorWorldState => {
        let current = world;
        for (let i = 0; i < Math.round(seconds / DT); i += 1) {
          const result = stepActors(current, input(), DT);
          current = result.state;
          emitted.push(...result.nearMissIds);
        }
        return current;
      };

      it('braking flicker inside one encounter records one near miss', () => {
        let world = start(actor('ped-1', [[0, 0], [30, 0]]), 'realistic');
        const emitted: string[] = [];
        world = phase(world, blockedLearner, 0.5, emitted);
        world = phase(world, clearLearner, 0.3, emitted);
        world = phase(world, blockedLearner, 0.5, emitted);
        world = phase(world, clearLearner, 0.3, emitted);
        phase(world, blockedLearner, 0.5, emitted);
        expect(emitted).toEqual(['ped-1']);
      });

      it('re-arms after the corridor has been clear for NEAR_MISS_REARM_S', () => {
        let world = start(actor('ped-1', [[0, 0], [30, 0]]), 'realistic');
        const emitted: string[] = [];
        world = phase(world, blockedLearner, 0.5, emitted);
        world = phase(world, clearLearner, NEAR_MISS_REARM_S + 0.05, emitted);
        phase(world, blockedLearner, 0.5, emitted);
        expect(emitted).toEqual(['ped-1', 'ped-1']);
      });
    });

    const detours: readonly [string, ActorDefinition['detour']][] = [
      ['turn-back', { kind: 'turn-back' }],
      ['offset', { kind: 'offset', lateralM: 4 }],
    ];
    it.each(detours)('stationary blocker → 3 s wait → %s detour', (name, detour) => {
      let world = start({ ...actor('ped-1', [[0, 0], [30, 0]], 2), detour }, 'realistic');
      const blocker = rectangle(4, 5, 0.2, 0.6);
      let stoppedStep = -1;
      let switchStep = -1;
      const after: Vec3Data[] = [];
      for (let step = 1; step <= 1800 && activeActorCount(world) === 1; step += 1) {
        const result = stepActors(world, blocker, DT);
        world = result.state;
        expect(result.contactId).toBeNull();
        if (stoppedStep < 0 && speedOf(world) < 0.05) stoppedStep = step;
        if (switchStep < 0 && world.cursors[0].detour !== null) switchStep = step;
        if (switchStep >= 0 && activeActorCount(world) === 1) after.push(actorPoses(world)[0].positionM);
      }
      expect(stoppedStep).toBeGreaterThan(0);
      expect(Math.abs(switchStep - stoppedStep - BLOCKED_WAIT_S / DT)).toBeLessThanOrEqual(1);
      expect(activeActorCount(world)).toBe(0);
      expect(after.length).toBeGreaterThan(10);
      const startX = after[0][0];
      if (name === 'turn-back') {
        expect(after[after.length - 1][0]).toBeLessThan(startX - 1);
        expect(after.every((p, i) => i === 0 || p[0] <= after[i - 1][0] + 1e-9)).toBe(true);
        expect(after.every((p) => Math.abs(p[2]) < 1e-9)).toBe(true);
      } else {
        // Left of +x travel is -z: the path ends 4 m to the left.
        const minZ = Math.min(...after.map((p) => p[2]));
        expect(minZ).toBeCloseTo(-4, 1);
        expect(after.every((p) => p[2] <= 1e-9)).toBe(true);
        // Ramps over 4 / tan(20 deg) = 10.99 m, never yawing more than 20 degrees.
        const transitionM = 4 / Math.tan(Math.PI / 9);
        const ramp = after.filter((p) => p[0] < startX + transitionM - 1e-6);
        expect(ramp.some((p) => p[2] < -0.5 && p[2] > -3.5)).toBe(true);
        expect(ramp.every((p) => p[2] > -4 + 1e-6)).toBe(true);
        const settled = after.filter((p) => p[0] > startX + transitionM + 1e-6);
        expect(settled.length).toBeGreaterThan(5);
        for (const p of settled) expect(p[2]).toBeCloseTo(-4, 6);
        for (let i = 1; i < after.length; i += 1) {
          const dx = after[i][0] - after[i - 1][0];
          const dz = after[i][2] - after[i - 1][2];
          if (Math.hypot(dx, dz) > 1e-9) {
            expect(Math.abs(Math.atan2(dz, dx))).toBeLessThanOrEqual(Math.PI / 9 + 1e-6);
          }
        }
      }
    });

    it('a small offset still side-steps over the 2 m minimum transition', () => {
      const detour = { kind: 'offset', lateralM: 0.5 } as const;
      let world = start({ ...actor('ped-1', [[0, 0], [30, 0]], 2), detour }, 'realistic');
      const blocker = rectangle(4, 5, 0.2, 0.6);
      const after: Vec3Data[] = [];
      for (let step = 1; step <= 1800 && activeActorCount(world) === 1; step += 1) {
        world = stepActors(world, blocker, DT).state;
        if (world.cursors[0].detour !== null && activeActorCount(world) === 1) {
          after.push(actorPoses(world)[0].positionM);
        }
      }
      const startX = after[0][0];
      expect(Math.min(...after.map((p) => p[2]))).toBeCloseTo(-0.5, 6);
      for (const p of after.filter((q) => q[0] > startX + 2 + 1e-6)) expect(p[2]).toBeCloseTo(-0.5, 6);
      expect(after.some((p) => p[0] < startX + 2 - 0.1 && p[2] < -0.1 && p[2] > -0.45)).toBe(true);
    });

    it('blocking both path and detour finishes the actor through the detour-blocked rule', () => {
      const detour = { kind: 'offset', lateralM: 2 } as const;
      let world = start({ ...actor('ped-1', [[0, 0], [10, 0]]), detour }, 'realistic');
      const wide = rectangle(4, 5, -6, 6);
      let goneAtS = -1;
      for (let step = 1; step <= 120 * 20; step += 1) {
        const result = stepActors(world, wide, DT);
        world = result.state;
        expect(result.contactId).toBeNull();
        if (goneAtS < 0 && activeActorCount(world) === 0) goneAtS = actorTimeS(world);
      }
      expect(goneAtS).toBeGreaterThan(2 * BLOCKED_WAIT_S);
      expect(goneAtS).toBeLessThan(LESSON_LIFETIME_S - 3);
    });

    it('the 15 s lifetime cap clears an actor a creeping learner keeps braking', () => {
      // Learner at 0.3 m/s is never stationary, so only the cap can end the encounter.
      let world = start(actor('ped-1', [[0, 0], [10, 0]]), 'realistic');
      let goneAtS = -1;
      for (let step = 1; step <= 120 * 20; step += 1) {
        const result = stepActors(world, rectangle(4, 5, -6, 6, 0.3), DT);
        world = result.state;
        expect(result.contactId).toBeNull();
        if (goneAtS < 0 && activeActorCount(world) === 0) goneAtS = actorTimeS(world);
      }
      expect(Math.abs(goneAtS - LESSON_LIFETIME_S)).toBeLessThanOrEqual(DT + 1e-9);
    });

    it('an ambient actor that detoured starts its next cycle on the scheduled path', () => {
      const schedule: ActorSchedule = {
        kind: 'ambient',
        entries: [{ actor: actor('ped-1', [[0, 0], [10, 0]]), startS: 0, periodS: 20 }],
      };
      let world = createActorWorld(schedule, 'realistic');
      const blocker = rectangle(4, 5, -0.3, 0.3);
      let detoured = false;
      while (actorTimeS(world) < 19.9) {
        world = stepActors(world, blocker, DT).state;
        if (world.cursors[0].detour !== null) detoured = true;
      }
      expect(detoured).toBe(true);
      expect(activeActorCount(world)).toBe(0);
      while (actorTimeS(world) < 20.02) world = stepActors(world, rectangle(50, 51, 50, 51), DT).state;
      const cursor = world.cursors[0];
      expect(cursor.cycle).toBe(1);
      expect(cursor.detour).toBeNull();
      expect(cursor.blockedS).toBe(0);
      expect(cursor.strideBaseM).toBe(0);
      expect(cursor.braking).toBe(false);
      const pose = actorPoses(world)[0];
      expect(pose.visible).toBe(true);
      expect(pose.positionM[0]).toBeGreaterThan(0);
      expect(pose.positionM[0]).toBeLessThan(0.1);
      expect(pose.positionM[2]).toBe(0);
      expect(pose.strideM).toBeCloseTo(pose.positionM[0], 9);
    });

    it('braking flag mirrors deceleration', () => {
      let world = start(car('car-a', [[0, 0], [0, -200]]), 'realistic');
      const blocker = rectangle(-3, 3, -13, -10);
      const far = learner();
      let previous = speedOf(world);
      let sawBraking = false;
      let sawRecovery = false;
      for (let i = 0; i < 480; i += 1) {
        const present = i < 240;
        world = stepActors(world, present ? blocker : far, DT).state;
        const { braking } = actorPoses(world)[0];
        const speed = speedOf(world);
        if (braking) {
          sawBraking = true;
          expect(speed).toBeLessThanOrEqual(previous);
        } else if (speed < CAR_SPEED - 1e-9) {
          sawRecovery = true;
          expect(speed - previous).toBeCloseTo(ACCEL_MPS2.car * DT, 9);
        }
        previous = speed;
      }
      expect(sawBraking && sawRecovery).toBe(true);
    });
  });

  describe('give-way stretch (giveWayM)', () => {
    const CRUISE = 20 / 3.6;
    const STRETCH: readonly [number, number] = [20, 50];
    const driver = (path: ActorDefinition['path'], cruiseMps: number, extra: Partial<ActorDefinition> = {},
      id = 'car-gw'): ActorDefinition => ({
      id, kind: 'car', halfExtentsM: [0.9, 0.7, 2.2], path, cruiseMps,
      detour: { kind: 'turn-back' }, ...extra,
    });
    /** The give-way car runs z = 0 -> -80 at x = 0; the other overlaps its lane laterally (x = 1.5). */
    const ambient = (other: ActorDefinition, otherStartS: number, gw: readonly [number, number] = STRETCH):
    ActorSchedule => ({
      kind: 'ambient', entries: [
        { actor: driver([[0, 0], [0, -80]], CRUISE, { giveWayM: gw }), startS: 0, periodS: 1000 },
        { actor: other, startS: otherStartS, periodS: 1000 },
      ],
    });
    const slowInStretch = (id: string) => driver([[1.5, -40], [1.5, -79]], 0.2, {}, id);
    const gwOf = (world: ActorWorldState) => world.cursors[0];

    it('waits short of the stretch while another car is in it, braking normally', () => {
      let world = createActorWorld(ambient(slowInStretch('car-other'), 0), 'realistic');
      let previous = gwOf(world).speedMps;
      let braked = 0;
      for (let i = 0; i < 20 * 120; i += 1) {
        world = stepActors(world, learner(), DT).state;
        const cursor = gwOf(world);
        if (cursor.braking && previous > 0.06) {
          expect(previous - cursor.speedMps).toBeCloseTo(CAR_DECEL_MPS2 * DT, 9);
          braked += 1;
        }
        previous = cursor.speedMps;
        expect(cursor.distanceM).toBeLessThan(STRETCH[0]);
      }
      expect(braked).toBeGreaterThan(30);
      expect(gwOf(world).speedMps).toBe(0);
      expect(gwOf(world).distanceM).toBeGreaterThan(STRETCH[0] - 3);
    });

    it('stops short of a further stretch too: for a car standing in it, or for one on its way as well', () => {
      const stretchM: readonly [number, number] = [50, 60];
      const other = driver([[1.5, -56], [1.5, -79]], 0.2, {}, 'car-other');
      const oncoming = driver([[1.5, -79], [1.5, -30]], 3, {}, 'car-oncoming');
      /** Where the car has got to while the other is still about, and whether it ever stopped. */
      const run = (car: ActorDefinition, currentOnly: boolean) => {
        const first = driver([[0, 0], [0, -80]], CRUISE, {
          giveWayM: [10, 20], furtherGiveWays: [{ stretchM, currentOnly }] });
        let world = createActorWorld({ kind: 'ambient', entries: [
          { actor: first, startS: 0, periodS: 1000 }, { actor: car, startS: 0, periodS: 1000 }] }, 'realistic');
        let stoppedAtM: number | null = null;
        for (let i = 0; i < 12 * 120; i += 1) {
          world = stepActors(world, learner(), DT).state;
          if (gwOf(world).speedMps === 0) stoppedAtM ??= gwOf(world).distanceM;
        }
        return stoppedAtM;
      };
      for (const currentOnly of [true, false]) {
        const stoppedAtM = run(other, currentOnly);
        expect(stoppedAtM).toBeGreaterThan(stretchM[0] - 1);
        expect(stoppedAtM).toBeLessThan(stretchM[0]);
      }
      expect(run(oncoming, false)).toBeLessThan(stretchM[0]);
    });

    it('stops short of the stretch, then proceeds through it once the other car has cleared', () => {
      // The other car runs through the stretch at 2 m/s and leaves it (front past z = -54.4) at
      // about 12 s, long after the give-way car has stopped at the line (about 4 s).
      const brief = driver([[1.5, -30], [1.5, -56]], 2, {}, 'car-brief');
      let world = createActorWorld(ambient(brief, 0), 'realistic');
      let stoppedAtS: number | null = null;
      let movedOnAtS: number | null = null;
      for (let i = 0; i < 25 * 120; i += 1) {
        world = stepActors(world, learner(), DT).state;
        const cursor = gwOf(world);
        if (cursor.speedMps === 0 && cursor.distanceM < STRETCH[0]) stoppedAtS ??= (i + 1) * DT;
        if (stoppedAtS !== null && cursor.speedMps > 0) movedOnAtS ??= (i + 1) * DT;
      }
      expect(stoppedAtS).not.toBeNull();
      expect(movedOnAtS).not.toBeNull();
      expect(movedOnAtS! - stoppedAtS!).toBeGreaterThan(5);
      expect(gwOf(world).detour).toBeNull();
      expect(gwOf(world).distanceM).toBeGreaterThan(STRETCH[1]);
    });

    it('waits for an oncoming car it could not clear the stretch before, counting its pull-away', () => {
      // Held at the line by a car that vanishes in the stretch at 10 s. Then an oncoming car is
      // ~6.6 s of cruise from the stretch: crossing 30 m from rest at 2 m/s^2 takes ~6.8 s, so the
      // give-way car must keep waiting (a cruise-only estimate, ~5.4 s, would let it go).
      const blocker = driver([[1.5, -40], [1.5, -41]], 0.1, {}, 'car-blocker');
      const oncoming = driver([[1.5, -140], [1.5, -30]], CRUISE, {}, 'car-oncoming');
      const schedule: ActorSchedule = {
        kind: 'ambient', entries: [
          { actor: driver([[0, 0], [0, -80]], CRUISE, { giveWayM: STRETCH }), startS: 0, periodS: 1000 },
          { actor: blocker, startS: 0, periodS: 1000 },
          { actor: oncoming, startS: 1.19, periodS: 1000 },
        ],
      };
      let world = createActorWorld(schedule, 'realistic');
      world = run(world, learner(), 10 * 120);
      expect(world.cursors[1].finished).toBe(true);
      expect(gwOf(world).speedMps).toBe(0);
      world = run(world, learner(), 2 * 120);
      expect(gwOf(world).distanceM).toBeLessThan(STRETCH[0]);
      expect(gwOf(world).speedMps).toBe(0);
    });

    it('gives up after GIVE_WAY_MAX_S and takes its detour', () => {
      let world = createActorWorld(ambient(slowInStretch('car-slow'), 0), 'realistic');
      let stoppedAtS: number | null = null;
      let detourAtS: number | null = null;
      for (let i = 0; i < 40 * 120 && detourAtS === null; i += 1) {
        world = stepActors(world, learner(), DT).state;
        const cursor = gwOf(world);
        if (cursor.speedMps < 0.05) stoppedAtS ??= (i + 1) * DT;
        if (cursor.detour !== null) detourAtS = (i + 1) * DT;
      }
      expect(stoppedAtS).not.toBeNull();
      expect(detourAtS).not.toBeNull();
      expect(detourAtS! - stoppedAtS!).toBeGreaterThanOrEqual(GIVE_WAY_MAX_S - 2 * DT);
      expect(detourAtS! - stoppedAtS!).toBeLessThanOrEqual(GIVE_WAY_MAX_S + 2 * DT);
    });

    it('does not count give-way time towards a later hold by another actor', () => {
      // Held at the line for about 8 s, the give-way car then has a walker cross just ahead of its
      // bumper for about 2 s: it waits for the walker (less than BLOCKED_WAIT_S), not turns back.
      const walker = actor('ped-gw-cross', [[-4, -22.4], [4, -22.4]]);
      const schedule: ActorSchedule = {
        kind: 'ambient', entries: [
          { actor: driver([[0, 0], [0, -80]], CRUISE, { giveWayM: STRETCH }), startS: 0, periodS: 1000 },
          { actor: slowInStretch('car-slow'), startS: 0, periodS: 1000 },
          { actor: walker, startS: 10, periodS: 1000 },
        ],
      };
      let world = createActorWorld(schedule, 'realistic');
      let sawWalkerAhead = false;
      for (let i = 0; i < 16 * 120; i += 1) {
        world = stepActors(world, learner(), DT).state;
        const walkerX = actorPoses(world)[2].positionM[0];
        if (actorPoses(world)[2].visible && Math.abs(walkerX) < 1) sawWalkerAhead = true;
        expect(gwOf(world).detour, `at ${((i + 1) * DT).toFixed(2)} s`).toBeNull();
      }
      expect(sawWalkerAhead).toBe(true);
    });

    it('never stops for the rule once inside the stretch', () => {
      // The give-way car is already inside the stretch when the other car appears ahead of it.
      let world = createActorWorld(ambient(slowInStretch('car-late'), 1.5, [0, 50]), 'realistic');
      world = run(world, learner(), 2 * 120);
      expect(actorPoses(world).filter(({ visible }) => visible)).toHaveLength(2);
      expect(gwOf(world).distanceM).toBeGreaterThan(8);
      expect(gwOf(world).braking).toBe(false);
      expect(gwOf(world).speedMps).toBe(CRUISE);
    });

    describe('for the learner (giveWayToLearner)', () => {
      const giving = (extra: Partial<ActorDefinition> = {}) => driver([[0, 0], [0, -80]], CRUISE,
        { giveWayM: STRETCH, detour: waitDetour, giveWayToLearner: true, ...extra });
      /** A learner whose middle is at (x, z), driving at a signed speed. */
      const at = (x: number, z: number, yawRad: number, speedMps = 0): LearnerState =>
        ({ ...poseLearner(profiles.sedan, x, z, yawRad), signedSpeedMps: speedMps });
      /** Whether the car waits short of the stretch for 12 s for a learner who never gets any nearer. */
      const waitsFor = (input: LearnerState, actor = giving(), others: readonly ActorDefinition[] = []) => {
        const schedule: ActorSchedule = { kind: 'ambient', entries: [{ actor, startS: 0, periodS: 1000 },
          ...others.map((other) => ({ actor: other, startS: 500, periodS: 1000 }))] };
        const world = run(createActorWorld(schedule, 'realistic'), input, 12 * 120);
        if (gwOf(world).distanceM < STRETCH[0]) expect(gwOf(world).speedMps).toBe(0);
        return gwOf(world).distanceM < STRETCH[0];
      };
      const EAST = -Math.PI / 2, WEST = Math.PI / 2;

      it('waits for one driving towards the stretch, forwards or in reverse, not one driving away or standing short of it', () => {
        expect(waitsFor(at(-12, -35, EAST, 3))).toBe(true);
        expect(waitsFor(at(-12, -35, WEST, -3))).toBe(true);
        expect(waitsFor(at(-12, -35, EAST))).toBe(false);
        expect(waitsFor(at(-4, -35, EAST))).toBe(false);
        expect(waitsFor(at(-12, -35, WEST, 3))).toBe(false);
        // Too slow to be there before the car has cleared it.
        expect(waitsFor(at(-12, -35, EAST, 0.5))).toBe(false);
      });

      it('waits at its line for one standing in the stretch', () => {
        expect(waitsFor(at(0, -45, EAST))).toBe(true);
      });

      it('does not wait without the opt-in, nor at a stretch it only keeps clear of cars in', () => {
        const coming = at(-12, -35, EAST, 3);
        expect(waitsFor(coming, giving({ giveWayToLearner: undefined }))).toBe(false);
        expect(waitsFor(coming, giving({ giveWayCurrentOnly: true }))).toBe(false);
        expect(waitsFor(coming, giving({ giveWayM: undefined,
          furtherGiveWays: [{ stretchM: STRETCH, currentOnly: true }] }))).toBe(false);
        expect(waitsFor(coming, giving({ giveWayM: undefined,
          furtherGiveWays: [{ stretchM: STRETCH, currentOnly: false }] }))).toBe(true);
      });

      it('takes a learner on a car\'s route to follow it round, and one off every route to go straight on', () => {
        // The other car's route comes south at x = -12 and turns east across the stretch.
        const lane = driver([[-12, -70], [-12, -35], [20, -35]], CRUISE, { detour: waitDetour }, 'car-lane');
        const southward = at(-12, -44, Math.PI, 3);
        expect(waitsFor(southward)).toBe(false);
        expect(waitsFor(southward, giving(), [lane])).toBe(true);
        // Straight on it would cross the stretch; the route turns off short of it.
        const turnsOff = driver([[-30, -35], [-8, -35], [-8, 40]], CRUISE, { detour: waitDetour }, 'car-off');
        expect(waitsFor(at(-14, -35, EAST, 3), giving(), [turnsOff])).toBe(false);
      });

      it('does not count a learner coming up behind it', () => {
        expect(waitsFor(at(0, 8, 0, 2))).toBe(false);
        expect(waitsFor(at(0.8, 8, 0, 2))).toBe(false);
      });
    });
  });

  describe('floors', () => {
    const onL0 = (): LearnerState => ({
      footprint: [[-1, 0.52, -1], [1, 0.52, -1], [1, 0.52, 1], [-1, 0.52, 1]],
      headingRad: 0, signedSpeedMps: 1, gear: 'D', parkingBrake: false, indicator: 'off',
    });
    const walker = (floorY?: number) => {
      const base = entry('moving-off', { path: [[-5, 0], [5, 0]] });
      return lesson(floorY === undefined ? base
        : { ...base, actor: { ...base.actor, floorY } });
    };

    it('ignores a learner on another floor: no braking, no contact', () => {
      let world = createActorWorld(walker(5.6), 'coach');
      let contact = false, braked = false, centreY: number | null = null;
      for (let i = 0; i < 1200; i += 1) {
        const result = stepActors(world, onL0(), DT);
        world = result.state;
        contact ||= result.contactId !== null;
        braked ||= actorPoses(world)[0]!.braking;
        centreY ??= actorBoxes(world)[0]?.centerM[1] ?? null;
      }
      expect(contact).toBe(false);
      expect(braked).toBe(false);
      expect(centreY).toBeCloseTo(5.6 + 0.9, 9);
    });

    it('lets actors on different floors pass through each other in plan, at spawn and on the way', () => {
      const far = learner();
      const walk = (id: string, path: ActorDefinition['path'], floorY?: number): ActorDefinition =>
        (floorY === undefined ? actor(id, path) : { ...actor(id, path), floorY });
      // b walks head-on into a; c starts on a's start while a is still on its first START_CLEAR_M,
      // then turns off a's line (away from b, on c's own floor).
      const entries = [
        { actor: walk('a', [[-5, 0], [5, 0]]), startS: 0, periodS: 1000 },
        { actor: walk('b', [[5, 0], [-5, 0]], 5.6), startS: 0, periodS: 1000 },
        { actor: walk('c', [[-5, 0], [-5, -8]], 5.6), startS: 0.5, periodS: 1000 },
      ];
      const trace = (chosen: typeof entries) => {
        let world = createActorWorld({ kind: 'ambient', entries: chosen }, 'realistic');
        const poses: string[][] = [];
        for (let i = 0; i < 10 / DT; i += 1) {
          world = stepActors(world, far, DT).state;
          poses.push(actorPoses(world).map(({ id, visible, positionM }) =>
            `${id} ${visible} ${positionM.map((v) => v.toFixed(6)).join(',')}`));
        }
        return poses;
      };
      const together = trace(entries);
      const alone = entries.map((one) => trace([one]));
      together.forEach((poses, step) => {
        expect(poses, `step ${step}`).toEqual(alone.map((solo) => solo[step]![0]));
      });
    });

    it('still brakes for a learner on the same floor when floorY is absent', () => {
      let world = createActorWorld(walker(), 'coach');
      let braked = false;
      for (let i = 0; i < 1200; i += 1) {
        world = stepActors(world, onL0(), DT).state;
        braked ||= actorPoses(world)[0]!.braking;
      }
      expect(braked).toBe(true);
    });
  });
});

describe('car motion', () => {
  const CRUISE = 5.56;
  const far = learner();
  const RIGHT_CORNER: ActorDefinition['path'] = [[0, 0], [0, -20], [20, -20]];
  const LEFT_CORNER: ActorDefinition['path'] = [[0, 0], [0, -20], [-20, -20]];
  const VERTEX_M = 20;
  const driver = (path: ActorDefinition['path'], extra: Partial<ActorDefinition> = {}): ActorDefinition => ({
    id: 'car-m', kind: 'car', halfExtentsM: [1.02, 0.725, 2.3], path, cruiseMps: CRUISE,
    detour: { kind: 'turn-back' }, model: 'sedan', ...extra,
  });
  const ambientOf = (...actors: ActorDefinition[]): ActorSchedule => ({
    kind: 'ambient', entries: actors.map((a) => ({ actor: a, startS: 0, periodS: 1000 })),
  });
  /** Steps until the first actor finishes, recording its distance, speed and pose each step. */
  const trace = (world: ActorWorldState, maxS = 30) => {
    const samples: { d: number; v: number; braking: boolean; steer: number; indicator: Indicator }[] = [];
    let current = world;
    for (let i = 0; i < maxS / DT && actorPoses(current)[0].visible; i += 1) {
      current = stepActors(current, far, DT).state;
      const [pose] = actorPoses(current);
      if (!pose.visible) break;
      const cursor = current.cursors[0];
      samples.push({
        d: cursor.distanceM, v: cursor.speedMps, braking: pose.braking, steer: pose.steerRad,
        indicator: pose.indicator,
      });
    }
    return samples;
  };

  it('ambient car slows before a corner and lights brake lamps while easing', () => {
    const samples = trace(createActorWorld(ambientOf(driver(RIGHT_CORNER)), 'realistic'));
    expect(samples.some(({ d, braking }) => braking && d < VERTEX_M)).toBe(true);
    const nearVertex = samples.filter(({ d }) => d >= VERTEX_M - 2 && d < VERTEX_M);
    expect(nearVertex.length).toBeGreaterThan(0);
    expect(Math.max(...nearVertex.map(({ v }) => v))).toBeLessThan(CRUISE);
    // Comfort deceleration, not the hard emergency rate.
    samples.forEach((sample, i) => {
      if (i > 0) expect(samples[i - 1].v - sample.v).toBeLessThanOrEqual(COMFORT_DECEL_MPS2 * DT + 1e-9);
    });
    // Back up to cruise on the straight after the corner.
    expect(samples[samples.length - 1].v).toBeCloseTo(CRUISE, 9);
  });

  it('ambient car speed scales by speedScaleAt', () => {
    const world = createActorWorld(ambientOf(driver([[0, 0], [0, -200]])), 'realistic', {
      speedScaleAt: () => 0.5,
    });
    const samples = trace(world, 10);
    expect(samples[samples.length - 1].v).toBeCloseTo(CRUISE * 0.5, 9);
    expect(Math.max(...samples.map(({ v }) => v))).toBeLessThanOrEqual(CRUISE * 0.5 + 1e-9);
  });

  it('speedScaleAt gets the car position and floor', () => {
    const calls: [number, number, number][] = [];
    const world = createActorWorld(ambientOf(driver([[3, 0], [3, -200]], { floorY: 2.5 })), 'realistic', {
      speedScaleAt: (x, z, floorY) => { calls.push([x, z, floorY]); return 1; },
    });
    stepActors(world, far, DT);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every(([x, z, y]) => x === 3 && z <= 0 && y === 2.5)).toBe(true);
  });

  it('lesson car ignores corner and weather caps', () => {
    const schedule: ActorSchedule = {
      kind: 'lesson',
      entries: [{
        actor: driver(RIGHT_CORNER), trigger: 'moving-off', delayS: 0, checkMoment: 'moving-off',
        side: 'left',
      }],
    };
    const world = createActorWorld(schedule, 'realistic', {
      forceTriggersAtS: 0, speedScaleAt: () => 0.5,
    });
    const samples = trace(world);
    expect(samples.every(({ v }) => v === CRUISE)).toBe(true);
    expect(samples.some(({ d }) => d >= VERTEX_M - 0.1 && d < VERTEX_M)).toBe(true);
  });

  it('pose steers into a corner and back', () => {
    const samples = trace(createActorWorld(ambientOf(driver(LEFT_CORNER)), 'realistic'));
    const STEER_MAX = 35 * Math.PI / 180;
    for (const { d, steer } of samples) {
      expect(Math.abs(steer)).toBeLessThanOrEqual(STEER_MAX + 1e-12);
      if (Math.abs(d - VERTEX_M) < 1) expect(steer).toBeGreaterThan(0.1);
      if (Math.abs(d - VERTEX_M) > 2) expect(steer).toBe(0);
    }
    expect(samples.some(({ d }) => Math.abs(d - VERTEX_M) < 1)).toBe(true);
    const right = trace(createActorWorld(ambientOf(driver(RIGHT_CORNER)), 'realistic'));
    expect(right.filter(({ d }) => Math.abs(d - VERTEX_M) < 1).every(({ steer }) => steer < -0.1)).toBe(true);
  });

  it('steer follows the wheelbase of the car model on a gentle bend', () => {
    // A 10 degree bend: its turn is spread over a triangular weight 2 m either side, so the
    // curvature d metres from the vertex is turn * (2 - d) / 4 (turn / 2 m at the vertex).
    const bend = 10 * Math.PI / 180;
    const path: ActorDefinition['path'] = [[0, 0], [0, -20], [-20 * Math.sin(bend), -20 - 20 * Math.cos(bend)]];
    const steerNearVertex = (model: 'sedan' | 'cuv', wheelbaseM: number) => {
      const samples = trace(createActorWorld(ambientOf(driver(path, { model })), 'realistic'));
      const near = samples.filter(({ d }) => Math.abs(d - VERTEX_M) < 2);
      expect(near.length).toBeGreaterThan(10);
      for (const { d, steer } of near) {
        expect(steer, `at ${d}`).toBeCloseTo(Math.atan(wheelbaseM * bend * (2 - Math.abs(d - VERTEX_M)) / 4), 9);
      }
    };
    steerNearVertex('sedan', 2.7);
    steerNearVertex('cuv', 2.61);
  });

  it('pose indicates before a turn', () => {
    const samples = trace(createActorWorld(ambientOf(driver(LEFT_CORNER)), 'realistic'));
    for (const { d, indicator } of samples) {
      if (d >= VERTEX_M - 12 && d < VERTEX_M) expect(indicator, `at ${d}`).toBe('left');
      else expect(indicator, `at ${d}`).toBe('off');
    }
    expect(samples.some(({ d }) => d < VERTEX_M - 12)).toBe(true);
    const right = trace(createActorWorld(ambientOf(driver(RIGHT_CORNER)), 'realistic'));
    expect(right.filter(({ d }) => d >= VERTEX_M - 12 && d < VERTEX_M)
      .every(({ indicator }) => indicator === 'right')).toBe(true);
  });

  describe('two-way +X car lane changes', () => {
    const east = ambientSchedules['two-way'].find(({ actor }) => actor.id === 'car-two-way-east')!.actor;
    const points = east.path;
    const cum = [0];
    for (let i = 1; i < points.length; i += 1) {
      cum.push(cum[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    }
    const atX = (x: number) => cum[points.findIndex(([px]) => px === x)];
    // It moves left (towards -z) past the parked row, then back right, from one junction to the next.
    const out = { fromM: atX(-20.11), toM: atX(-9.5) };
    const back = { fromM: atX(15.4), toM: atX(25.2) };
    const samples = trace(createActorWorld(ambientOf(east), 'realistic'))
      .filter(({ d }) => d > atX(-30) + 4 && d < atX(30));

    it('indicates the side of each lane change before it and stops once it is done', () => {
      expect(samples.length).toBeGreaterThan(0);
      for (const { d, indicator } of samples) {
        if (d >= out.fromM - 12 && d < out.toM) expect(indicator, `at ${d}`).toBe('left');
        // Done with that it is already near the junction, where it turns right.
        else if (d >= back.fromM - 12) expect(indicator, `at ${d}`).toBe('right');
        else expect(indicator, `at ${d}`).toBe('off');
      }
      expect(samples.some(({ d }) => d >= back.toM)).toBe(true);
    });

    it('slows at most mildly through its lane changes in clear weather', () => {
      expect(Math.min(...samples.filter(({ d }) => d < back.toM).map(({ v }) => v))).toBeGreaterThanOrEqual(4.5);
    });

    it('eases the wheels through its lane changes: modest peak, no flick', () => {
      const peak = Math.max(...samples.filter(({ d }) => d < back.toM).map(({ steer }) => Math.abs(steer)));
      expect(peak).toBeGreaterThan(0.05);
      expect(peak).toBeLessThanOrEqual(15 * Math.PI / 180);
      samples.forEach((sample, i) => {
        if (i > 0) expect(Math.abs(sample.steer - samples[i - 1].steer), `at ${sample.d}`).toBeLessThanOrEqual(0.01);
      });
    });
  });

  it('pedestrians never steer or indicate', () => {
    const walker: ActorDefinition = {
      id: 'ped-m', kind: 'pedestrian', halfExtentsM: [0.25, 0.9, 0.2], path: LEFT_CORNER,
      cruiseMps: 1.4, detour: { kind: 'turn-back' },
    };
    const samples = trace(createActorWorld(ambientOf(walker), 'realistic'));
    expect(samples.every(({ steer, indicator }) => steer === 0 && indicator === 'off')).toBe(true);
  });

  it('indicates to the offset side during an offset detour transition', () => {
    // A car blocked by a stopped learner detours 3 m to the left of travel.
    const definition = driver([[0, 0], [0, -80]], { detour: { kind: 'offset', lateralM: 3 } });
    let world = createActorWorld(ambientOf(definition), 'realistic');
    const blocker: LearnerState = {
      footprint: [[-1, 0, -25], [1, 0, -25], [1, 0, -21], [-1, 0, -21]],
      headingRad: 0, signedSpeedMps: 0, gear: 'P', parkingBrake: true, indicator: 'off',
    };
    let sawDetourLeft = false;
    for (let i = 0; i < 20 / DT; i += 1) {
      world = stepActors(world, blocker, DT).state;
      const cursor = world.cursors[0];
      const [pose] = actorPoses(world);
      if (cursor.detour !== null && pose.visible && cursor.distanceM < cursor.detour.cumulativeM[1]) {
        expect(pose.indicator).toBe('left');
        sawDetourLeft = true;
      }
    }
    expect(sawDetourLeft).toBe(true);
  });
});

describe('ambient pedestrian yield-or-go', () => {
  const WALK_PATH: ActorDefinition['path'] = [[0, -15], [0, 15]];
  const CRUISE = 1.4;
  const walker = (extra: Partial<ActorDefinition> = {}): ActorDefinition => ({
    id: 'ped-y', kind: 'pedestrian', halfExtentsM: [0.25, 0.9, 0.2], path: WALK_PATH,
    cruiseMps: CRUISE, detour: { kind: 'turn-back' },
    yields: [{ kind: 'along', side: 'right', lateralM: 1 }], ...extra,
  });
  const ambientWalker = (extra: Partial<ActorDefinition> = {}): ActorSchedule => ({
    kind: 'ambient', entries: [{ actor: walker(extra), startS: 0, periodS: 999 }],
  });
  /** Axis-aligned learner footprint, heading -z (0) or -x (pi / 2). */
  const box = (minX: number, maxX: number, minZ: number, maxZ: number, speed: number,
    headingRad = 0): LearnerState => ({
    footprint: [[minX, 0, minZ], [maxX, 0, minZ], [maxX, 0, maxZ], [minX, 0, maxZ]],
    headingRad, signedSpeedMps: speed, gear: speed === 0 ? 'P' : 'D', parkingBrake: speed === 0,
    indicator: 'off',
  });
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  /** A 1 m wide learner driving -z along x = 0 at 6 m/s, front starting at z = 25. */
  const fastCar = (step: number) => {
    const front = 25 - 6 * step * DT;
    return box(-0.5, 0.5, front, front + 4, 6);
  };
  const fastScenario = () => {
    let world = createActorWorld(ambientWalker(), 'realistic');
    const trace: { pose: ReturnType<typeof actorPoses>[number]; front: number; contact: boolean }[] = [];
    for (let step = 1; step <= 40 / DT; step += 1) {
      const input = fastCar(step);
      const result = stepActors(world, input, DT);
      world = result.state;
      trace.push({
        pose: actorPoses(world)[0], front: input.footprint[0][2], contact: result.contactId !== null,
      });
    }
    return { world, trace };
  };

  it('walker steps aside for a fast car and walks on after it passes', () => {
    const { world, trace } = fastScenario();
    expect(trace.some(({ contact }) => contact)).toBe(false);
    // Before the learner's front reaches the walker, the walker is a metre to the right (-x).
    const reached = trace.findIndex(({ pose, front }) =>
      pose.visible && front <= pose.positionM[2] + 0.2);
    expect(reached).toBeGreaterThan(0);
    expect(Math.abs(trace[reached].pose.positionM[0])).toBeGreaterThanOrEqual(0.9);
    expect(trace[reached].pose.positionM[0]).toBeLessThan(0);
    expect(world.cursors[0].finished).toBe(true);
    // It walked on past where it stepped aside.
    const last = trace.filter(({ pose }) => pose.visible).at(-1)!;
    expect(last.pose.positionM[2]).toBeCloseTo(15, 1);
    expect(last.pose.positionM[0]).toBe(0);
  });

  it('a walker waiting at its step-aside edge faces the lane, then walks on facing its path', () => {
    let world = createActorWorld(ambientWalker(), 'realistic');
    let waited = 0;
    let walkedOn = 0;
    for (let step = 1; step <= 40 / DT && !world.cursors[0].finished; step += 1) {
      world = stepActors(world, fastCar(step), DT).state;
      const cursor = world.cursors[0];
      const [pose] = actorPoses(world);
      if (!pose.visible) continue;
      const atEdge = cursor.stepAside && Math.abs(pose.positionM[0] + 1) < 1e-9;
      if (atEdge && cursor.speedMps === 0) {
        // Stepped right (-x) off a +z path: the lane is to its left, +x (yaw -pi / 2).
        expect(wrap(pose.yawRad + Math.PI / 2), `step ${step}`).toBeCloseTo(0, 9);
        waited += 1;
      } else if (cursor.speedMps > 0.05) {
        // Moving: facing along its path (or the step out and back), never the lane.
        expect(Math.abs(wrap(pose.yawRad - Math.PI)), `step ${step}`).toBeLessThan(Math.PI / 4);
        if (waited > 0) walkedOn += 1;
      }
    }
    expect(waited).toBeGreaterThan(0);
    expect(walkedOn).toBeGreaterThan(0);
  });

  it('walker goes confidently past a slow distant car', () => {
    let world = createActorWorld(ambientWalker(), 'realistic');
    for (let step = 1; step <= 25 / DT && !world.cursors[0].finished; step += 1) {
      // Crossing the walker's line at z = 0, heading -x at 1 m/s: still 15 m off when the walker
      // crosses (about 10 s in).
      const front = 25 - step * DT;
      world = stepActors(world, box(front, front + 4, -1, 1, 1, Math.PI / 2), DT).state;
      const [pose] = actorPoses(world);
      if (!pose.visible) break;
      expect(pose.positionM[0]).toBe(0);
      expect(pose.braking).toBe(false);
    }
    expect(world.cursors[0].finished).toBe(true);
  });

  it('walker stopped beside a stopped car walks on', () => {
    let world = createActorWorld(ambientWalker(), 'realistic');
    let step = 1;
    // Drive in until the walker is stepped aside and stopped.
    for (; step <= 20 / DT; step += 1) {
      world = stepActors(world, fastCar(step), DT).state;
      const cursor = world.cursors[0];
      if (cursor.stepAside && cursor.speedMps === 0) break;
    }
    expect(world.cursors[0].stepAside).toBe(true);
    const [pose] = actorPoses(world);
    expect(pose.positionM[0]).toBeLessThan(-0.9);
    // The learner stops level with the walker.
    const z = pose.positionM[2];
    const parked = box(-0.5, 0.5, z - 2, z + 2, 0);
    const before = world.cursors[0].distanceM;
    world = run(world, parked, Math.round(2 / DT));
    expect(world.cursors[0].distanceM).toBeGreaterThan(before + 0.5);
  });

  // Full-size cars (1.8 x 4.6) centred on the walker's line, along and across its path.
  const parkedCars: readonly [string, LearnerState][] = [
    ['along', box(-0.9, 0.9, 4, 8.6, 0)],
    ['across', box(-2.3, 2.3, 4, 5.8, 0)],
  ];
  it.each(parkedCars)('walker blocked by a car parked %s its path walks round', (_, parked) => {
    let world = createActorWorld(ambientWalker(), 'realistic');
    const visible: ReturnType<typeof actorPoses>[number][] = [];
    let stoppedAtS = -1;
    let leftAtS = -1;
    let finishedAtS = -1;
    for (let step = 1; step <= 60 / DT; step += 1) {
      const result = stepActors(world, parked, DT);
      world = result.state;
      expect(result.contactId).toBeNull();
      const [pose] = actorPoses(world);
      if (!pose.visible) { finishedAtS = actorTimeS(world); break; }
      visible.push(pose);
      if (stoppedAtS < 0 && world.cursors[0].speedMps === 0) stoppedAtS = actorTimeS(world);
      if (leftAtS < 0 && Math.abs(pose.positionM[0]) > 1e-9) leftAtS = actorTimeS(world);
    }
    expect(stoppedAtS).toBeGreaterThan(0);
    // The hold counts from below the stopped speed, a few steps before it reaches 0.
    expect(leftAtS - stoppedAtS).toBeGreaterThanOrEqual(HELD_BY_LEARNER_MAX_S - 0.1);
    expect(visible.some((p) => p.positionM[2] > parked.footprint[2][2])).toBe(true);
    expect(world.cursors[0].finished).toBe(true);
    expect(visible.at(-1)!.positionM[2]).toBeCloseTo(15, 1);
    expect(finishedAtS).toBeLessThanOrEqual(30 / CRUISE + HELD_BY_LEARNER_MAX_S + 3);
    for (let i = 1; i < visible.length; i += 1) {
      expect(Math.abs(wrap(visible[i].yawRad - visible[0].yawRad))).toBeLessThan(Math.PI / 2);
    }
  });

  it('a walk-round needs HELD_BY_LEARNER_MAX_S of genuine blocked time, not yield time', () => {
    // A crossing walker held at the kerb by a learner across its line that rocks through zero:
    // creeping at 0.6 m/s it is a 'yield' (the walker waits, without end), stopped a 'blocked'.
    let world = createActorWorld(ambientWalker({
      path: [[0, -25], [0, 15]], yields: [{ kind: 'crossing', roomM: [4.5, 4.5] }],
    }), 'realistic');
    const across = (speed: number) => box(-2.3, 2.3, -14, -12.2, speed, Math.PI / 2);
    let blockedHeldS = 0;
    let leftAfterS: number | null = null;
    // Stopped first for 2 s, then 11 s creeping, then alternating 1 s stopped / 1 s creeping.
    const speedAt = (t: number) => t < 2 ? 0 : t < 13 ? 0.6 : Math.floor(t - 13) % 2 === 0 ? 0 : 0.6;
    for (let step = 1; step <= 60 / DT && leftAfterS === null; step += 1) {
      const t = step * DT;
      const input = across(speedAt(t));
      const walkerStopped = world.cursors[0].activeSinceS !== null && world.cursors[0].speedMps < 0.05;
      world = stepActors(world, input, DT).state;
      expect(world.cursors[0].finished).toBe(false);
      if (world.cursors[0].detour !== null) leftAfterS = blockedHeldS;
      else if (walkerStopped && input.signedSpeedMps === 0) blockedHeldS += DT;
    }
    expect(leftAfterS).not.toBeNull();
    // It waited at the kerb (stopped, short of the learner) the whole time it was blocked.
    expect(leftAfterS!).toBeGreaterThanOrEqual(HELD_BY_LEARNER_MAX_S - 0.2);
    // ...and walked round once that reached HELD_BY_LEARNER_MAX_S: the hold stays bounded.
    expect(leftAfterS!).toBeLessThanOrEqual(HELD_BY_LEARNER_MAX_S + 0.5);
  });

  it('walker steps aside for each of two fast cars in turn', () => {
    let world = createActorWorld(ambientWalker({ path: [[0, -15], [0, 40]] }), 'realistic');
    let secondFront: number | null = null;
    let secondStartStep = 0;
    const detours = new Set<unknown>();
    const reachedX: number[] = [];
    let reachedFirst = false;
    for (let step = 1; step <= 60 / DT && !world.cursors[0].finished; step += 1) {
      const cursor = world.cursors[0];
      // Car 2 sets off once the walker is back on its line after the first step-aside.
      if (secondFront === null && cursor.stepAside && cursor.detour !== null
        && cursor.distanceM > cursor.detour.aside!.backM) {
        secondFront = actorPoses(world)[0].positionM[2] + 30;
        secondStartStep = step;
      }
      const input = secondFront === null ? fastCar(step) : (() => {
        const front = secondFront - 6 * (step - secondStartStep) * DT;
        return box(-0.5, 0.5, front, front + 4, 6);
      })();
      const result = stepActors(world, input, DT);
      world = result.state;
      expect(result.contactId).toBeNull();
      const [pose] = actorPoses(world);
      if (!pose.visible) break;
      if (world.cursors[0].stepAside) detours.add(world.cursors[0].detour);
      const front = input.footprint[0][2];
      const reaching = front <= pose.positionM[2] + 0.2;
      if (reaching && (secondFront === null ? !reachedFirst : reachedX.length < 2)) {
        reachedX.push(pose.positionM[0]);
        reachedFirst = true;
      }
    }
    expect(secondFront).not.toBeNull();
    expect(detours.size).toBe(2);
    expect(reachedX).toHaveLength(2);
    for (const x of reachedX) expect(x).toBeLessThanOrEqual(-0.9);
    expect(world.cursors[0].finished).toBe(true);
  });

  it('walker waiting at the edge for a rocking car walks on along the edge', () => {
    let world = createActorWorld(ambientWalker(), 'realistic');
    for (let step = 1; step <= 20 / DT; step += 1) {
      world = stepActors(world, fastCar(step), DT).state;
      if (world.cursors[0].stepAside && world.cursors[0].speedMps === 0) break;
    }
    const z = actorPoses(world)[0].positionM[2];
    const startM = world.cursors[0].distanceM;
    const edgeEndM = world.cursors[0].detour!.aside!.toM;
    // The learner rocks back and forth at 0.6 m/s right beside the walker.
    let movedAtS = -1;
    const t0 = actorTimeS(world);
    for (let step = 1; step <= (HELD_BY_LEARNER_MAX_S + 5) / DT; step += 1) {
      const speed = Math.floor(step * DT) % 2 === 0 ? 0.6 : -0.6;
      const result = stepActors(world, box(-0.5, 0.5, z - 2, z + 2, speed), DT);
      world = result.state;
      expect(result.contactId).toBeNull();
      const cursor = world.cursors[0];
      if (movedAtS < 0 && cursor.distanceM > startM + 0.1) movedAtS = actorTimeS(world) - t0;
      // Out of the lane all along the edge.
      if (cursor.distanceM <= edgeEndM) expect(actorPoses(world)[0].positionM[0]).toBeLessThan(-0.9);
    }
    expect(movedAtS).toBeGreaterThan(HELD_BY_LEARNER_MAX_S - 0.1);
    expect(movedAtS).toBeLessThan(HELD_BY_LEARNER_MAX_S + 1);
    expect(world.cursors[0].distanceM).toBeGreaterThanOrEqual(edgeEndM);
  });

  it('crossing walker waits at the kerb for a creeping car, never stepping into its sweep', () => {
    let world = createActorWorld(ambientWalker({ yields: [{ kind: 'crossing' }] }), 'realistic');
    // Heading -x across the walker's line at 0.6 m/s: its 3 s sweep reaches x = -0.3.
    const creeping = box(1.5, 5.9, -1, 1, 0.6, Math.PI / 2);
    let stopped = false;
    for (let step = 1; step <= 25 / DT; step += 1) {
      const result = stepActors(world, creeping, DT);
      world = result.state;
      expect(result.contactId).toBeNull();
      const [pose] = actorPoses(world);
      // The walker's box stays short of the sweep band z in [-1, 1].
      expect(pose.positionM[2] + 0.2).toBeLessThan(-1);
      expect(Math.abs(pose.positionM[0])).toBeLessThan(1e-9);
      if (world.cursors[0].speedMps === 0) stopped = true;
    }
    expect(stopped).toBe(true);
    expect(world.cursors[0].finished).toBe(false);
  });

  it('committed walker speeds up and keeps going', () => {
    let world = createActorWorld(ambientWalker(), 'realistic');
    while (actorPoses(world)[0].positionM[2] < -0.5) world = stepActors(world, learner(), DT).state;
    // A fast learner crossing the walker's line, heading -x: the walker is inside its sweep.
    const crossing = box(3, 7.4, -1, 1, 5, Math.PI / 2);
    let peak = 0;
    for (let step = 0; step < 3 / DT; step += 1) {
      world = stepActors(world, crossing, DT).state;
      const [pose] = actorPoses(world);
      const committed = pose.positionM[2] - 0.2 < 1;
      if (!committed) break;
      expect(world.cursors[0].speedMps).toBeGreaterThan(1.3);
      peak = Math.max(peak, world.cursors[0].speedMps);
    }
    expect(peak).toBeGreaterThan(1.4);
    expect(peak).toBeLessThanOrEqual(1.4 * 1.3 + 1e-9);
  });

  it('lesson walkers keep the old rule even with yields', () => {
    const schedule: ActorSchedule = {
      kind: 'lesson',
      entries: [{
        actor: {
          ...actor('ped-1', [[0, 0], [30, 0]], 2),
          yields: [{ kind: 'along', side: 'right', lateralM: 1 }],
        },
        trigger: 'moving-off', delayS: 0, checkMoment: 'moving-off', side: 'left',
      }],
    };
    let world = createActorWorld(schedule, 'realistic', { forceTriggersAtS: 0 });
    const blocker = box(4, 5, 0.2, 0.6, 0);
    let stoppedStep = -1;
    let switchStep = -1;
    for (let step = 1; step <= 1800 && activeActorCount(world) === 1; step += 1) {
      world = stepActors(world, blocker, DT).state;
      if (stoppedStep < 0 && world.cursors[0].speedMps < 0.05) stoppedStep = step;
      if (switchStep < 0 && world.cursors[0].detour !== null) switchStep = step;
    }
    expect(stoppedStep).toBeGreaterThan(0);
    expect(Math.abs(switchStep - stoppedStep - BLOCKED_WAIT_S / DT)).toBeLessThanOrEqual(1);
    expect(world.cursors[0].stepAside).toBe(false);
  });

  it('determinism: the same ambient scenario gives the same poses', () => {
    const first = fastScenario().trace.map(({ pose }) => pose);
    const second = fastScenario().trace.map(({ pose }) => pose);
    expect(second).toEqual(first);
  });
});

describe('blocked cars wait or pass', () => {
  const RIGHT_X = 0.3, LEFT_X = -2.6, START_Z = 60;
  const lane = (x: number): ActorDefinition['path'] => [[x, START_Z], [x, -START_Z]];
  const BETWEEN = [10, 110] as const;
  const away = poseLearner(profiles.sedan, 60, 0);
  const at = (x: number, z: number, speed = 0): LearnerState =>
    ({ ...poseLearner(profiles.sedan, x, z), signedSpeedMps: speed });
  const waiting = npcCar('car-right', lane(RIGHT_X), 5.56, waitDetour);
  const passing = (between: readonly [number, number] = BETWEEN) =>
    npcCar('car-right', lane(RIGHT_X), 5.56, passDetour(2.9, between), { model: 'cuv' });
  const other = (startS: number, path = lane(LEFT_X)) =>
    ({ actor: npcCar('car-left', path, 5.56, waitDetour), startS, periodS: 1000 });
  const world = (definition: ActorDefinition, ...others: { actor: ActorDefinition; startS: number;
    periodS: number }[]) => createActorWorld({
    kind: 'ambient', entries: [{ actor: definition, startS: 0, periodS: 1000 }, ...others],
  }, 'realistic');

  /**
   * Runs until every actor has gone or maxS. Each step: no visible car moves back up the street,
   * nothing touches the learner and no two cars overlap. Returns the first car's visible poses.
   */
  function drive(state: ActorWorldState, input: (timeS: number) => LearnerState, maxS: number) {
    let current = state;
    const poses: { timeS: number; x: number; z: number; indicator: Indicator }[] = [];
    const lastZ = new Map<string, number>();
    for (let i = 0; i < maxS / DT; i += 1) {
      const learnerNow = input(actorTimeS(current));
      const result = stepActors(current, learnerNow, DT);
      current = result.state;
      const timeS = actorTimeS(current);
      actorPoses(current).forEach((pose, index) => {
        if (!pose.visible) return;
        const [x, , z] = pose.positionM;
        const previous = lastZ.get(pose.id) ?? Infinity;
        if (z > previous) expect.fail(`${pose.id} went back at ${timeS.toFixed(2)} s`);
        lastZ.set(pose.id, z);
        if (index === 0) poses.push({ timeS, x, z, indicator: pose.indicator });
      });
      const shapes = actorBoxes(current).map((box) =>
        orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad));
      if (result.contactId !== null || shapes.some((shape) => polygonsOverlap(shape, learnerNow.footprint))) {
        expect.fail(`touched the learner at ${timeS.toFixed(2)} s`);
      }
      if (shapes.some((a, j) => shapes.slice(j + 1).some((b) => polygonsOverlap(a, b)))) {
        expect.fail(`cars overlap at ${timeS.toFixed(2)} s`);
      }
    }
    return { state: current, poses, last: poses[poses.length - 1] };
  }
  const visible = (state: ActorWorldState) => actorPoses(state)[0].visible;
  /** Finished at its path's end, not part-way. */
  const drovePast = ({ state, last }: ReturnType<typeof drive>) => {
    expect(visible(state)).toBe(false);
    expect(last.z).toBeLessThan(-START_Z + 0.1);
  };

  it('wait: holds behind a stopped learner for 60 s, never turning back or vanishing', () => {
    const result = drive(world(waiting), () => at(RIGHT_X, 0), 75);
    expect(visible(result.state)).toBe(true);
    expect(result.poses.every(({ x }) => x === RIGHT_X)).toBe(true);
    // One metre short of the learner, as any other car.
    expect(result.last.z).toBeGreaterThan(5.5);
    expect(result.last.z).toBeLessThan(6);
  });

  it.each([['wait', waiting], ['pass', passing()]] as const)(
    '%s: a held lesson car still leaves at the lesson lifetime', (_kind, definition) => {
      const start = createActorWorld(lesson({
        actor: definition, trigger: 'moving-off', delayS: 0, checkMoment: 'moving-off', side: 'left',
      }), 'realistic', { forceTriggersAtS: 0 });
      const { state, last } = drive(start, () => at(-1.15, 0), LESSON_LIFETIME_S + 5);
      expect(visible(state)).toBe(false);
      expect(Math.abs(last.timeS - LESSON_LIFETIME_S)).toBeLessThanOrEqual(2 * DT);
    });

  it('wait: holds behind another stopped car, then follows it', () => {
    const front = { ...waiting, id: 'car-front', path: [[RIGHT_X, 20], [RIGHT_X, -START_Z]] as const };
    const result = drive(world({ ...waiting, path: lane(RIGHT_X) },
      { actor: front, startS: 0, periodS: 1000 }), (t) => (t < 60 ? at(RIGHT_X, 0) : away), 90);
    expect(result.poses.some(({ timeS }) => timeS > 59)).toBe(true);
    drovePast(result);
  });

  it('wait: holds at a give-way past GIVE_WAY_MAX_S', () => {
    // A car held by the learner inside the stretch keeps it occupied.
    const giving = { ...waiting, giveWayM: [40, 70] as const };
    const crossing = { ...other(0, [[-20, 0], [20, 0]]) };
    const result = drive(world(giving, crossing),
      (t) => (t < 40 ? poseLearner(profiles.sedan, 6.5, 0, -Math.PI / 2) : away), 70);
    const held = result.poses.filter(({ timeS }) => timeS > 15 && timeS < 40);
    expect(held.length).toBeGreaterThan(20 / DT);
    expect(held.every(({ z }) => z === held[0].z && z > START_Z - 40)).toBe(true);
    drovePast(result);
  });

  it('wait: carries on within 3 s once the learner leaves', () => {
    const result = drive(world(waiting), (t) => (t < 40 ? at(RIGHT_X, 0) : away), 43);
    const before = result.poses.findLast(({ timeS }) => timeS < 40)!;
    expect(result.last.z).toBeLessThan(before.z - 5);
  });

  it('pass: goes round a learner stopped in its lane and returns to x = 0.3 +/- 0.05', () => {
    const result = drive(world(passing()), () => at(RIGHT_X, 0), 60);
    drovePast(result);
    expect(Math.min(...result.poses.map(({ x }) => x))).toBeCloseTo(LEFT_X, 6);
    // Held PASS_STANDOFF_M further back than the usual metre, for BLOCKED_WAIT_S.
    const outIndex = result.poses.findIndex(({ x }) => x < RIGHT_X);
    const heldZ = result.poses[outIndex - 1].z;
    const learnerTailZ = Math.max(...at(RIGHT_X, 0).footprint.map(([, , z]) => z));
    const gapM = heldZ - profiles.cuv.bodySizeM[2] / 2 - learnerTailZ;
    expect(Math.abs(gapM - (1 + PASS_STANDOFF_M))).toBeLessThan(0.1);
    const heldS = result.poses.slice(0, outIndex).filter(({ z }) => z - heldZ < 1e-3).length * DT;
    expect(Math.abs(heldS - BLOCKED_WAIT_S)).toBeLessThan(0.1);
    const after = result.poses.filter(({ z }) => z < -20);
    expect(after.length).toBeGreaterThan(0);
    for (const { x } of after) expect(Math.abs(x - RIGHT_X)).toBeLessThan(0.05);
  });

  it('pass: indicates left while pulling out and right while pulling back in', () => {
    const { poses } = drive(world(passing()), () => at(RIGHT_X, 0), 60);
    const out = poses.filter(({ x, z }) => z > 0 && x < RIGHT_X - 0.01 && x > LEFT_X + 0.01);
    const back = poses.filter(({ x, z }) => z < 0 && x < RIGHT_X - 0.01 && x > LEFT_X + 0.01);
    expect(out.length).toBeGreaterThan(0);
    expect(back.length).toBeGreaterThan(0);
    expect(new Set(out.map(({ indicator }) => indicator))).toEqual(new Set(['left']));
    expect(new Set(back.map(({ indicator }) => indicator))).toEqual(new Set(['right']));
    expect(poses.filter(({ z }) => z < -20).every(({ indicator }) => indicator === 'off')).toBe(true);
  });

  it('pass: passes a second time when the learner stops ahead again', () => {
    // The learner jumps ahead once the car is back in lane.
    let passed = false;
    let state = world(passing([10, 118]));
    let excursions = 0;
    let wasOut = false;
    for (let i = 0; i < 90 / DT && visible(state); i += 1) {
      const result = stepActors(state, at(RIGHT_X, passed ? -30 : 25), DT);
      state = result.state;
      expect(result.contactId).toBeNull();
      const [x, , z] = actorPoses(state)[0].positionM;
      const isOut = x < LEFT_X + 0.01;
      if (isOut && !wasOut) excursions += 1;
      wasOut = isOut;
      if (z < 5 && x > RIGHT_X - 0.01) passed = true;
    }
    expect(excursions).toBe(2);
    expect(visible(state)).toBe(false);
  });

  it.each(['sedan', 'cuv'] as const)('pass: never touches the learner, for a %s learner at x = 0.3, 0 and -0.3',
    (id) => {
      for (const x of [0.3, 0, -0.3]) {
        drovePast(drive(world(passing()), () => poseLearner(profiles[id], x, 0), 60));
      }
    });

  it('pass: waits while a learner stands across both lanes (x = -1.15)', () => {
    const result = drive(world(passing()), (t) => (t < 60 ? at(-1.15, 0) : away), 90);
    const held = result.poses.filter(({ timeS }) => timeS > 15 && timeS < 60);
    expect(held.every(({ x, z }) => x === RIGHT_X && z === held[0].z)).toBe(true);
    drovePast(result);
  });

  it('pass: waits for a car coming up from behind in the other lane, then goes', () => {
    // Alone it pulls out about 12 s in; the other car is then on its way up from behind.
    const outAtS = (...others: ReturnType<typeof other>[]) => {
      const result = drive(world(passing(), ...others), () => at(RIGHT_X, 0), 90);
      drovePast(result);
      return result.poses.find(({ x }) => x < RIGHT_X - 0.01)!;
    };
    const alone = outAtS();
    const behind = outAtS(other(alone.timeS - 4));
    expect(behind.timeS).toBeGreaterThan(alone.timeS + 5);
    expect(behind.z).toBeCloseTo(alone.z, 1);
  });

  it('pass: waits when the learner is outside betweenM, or too near its end to get back in lane', () => {
    // The learner stands 60 m along. Held about 47 m along, the car is back in lane about 74 m along.
    for (const between of [[62, 110], [10, 40], [10, 72]] as const) {
      const result = drive(world(passing(between)), () => at(RIGHT_X, 0), 60);
      expect(visible(result.state)).toBe(true);
      expect(result.poses.every(({ x }) => x === RIGHT_X)).toBe(true);
    }
    drovePast(drive(world(passing([10, 76])), () => at(RIGHT_X, 0), 60));
  });

  it('pass: a creeping learner (0.5 m/s) is never passed and never causes a turn-back', () => {
    const result = drive(world(passing()), (t) => at(RIGHT_X, 20 - 0.5 * t, 0.5), 60);
    expect(visible(result.state)).toBe(true);
    expect(result.poses.every(({ x }) => x === RIGHT_X)).toBe(true);
  });

  it('pass: two queued pass cars both get by a parked learner', () => {
    const second = { actor: { ...passing(), id: 'car-second' }, startS: 4, periodS: 1000 };
    const result = drive(world(passing(), second), () => at(RIGHT_X, 0), 90);
    drovePast(result);
    expect(activeActorCount(result.state)).toBe(0);
  });

  it('pass: gets by a parked learner with a wait car queued behind it', () => {
    const second = { actor: { ...waiting, id: 'car-second' }, startS: 4, periodS: 1000 };
    const result = drive(world(passing(), second), () => at(RIGHT_X, 0), 90);
    drovePast(result);
    expect(actorPoses(result.state)[1].visible).toBe(true);
  });

  /** A learner parked at z = 0 that sets off at fromS, drives distM forward at speed and stops. */
  const settingOff = (fromS: number, distM: number, speed: number) => (timeS: number) => {
    const movedM = Math.min(Math.max(0, timeS - fromS) * speed, distM);
    return at(RIGHT_X, -movedM, timeS >= fromS && movedM < distM ? speed : 0);
  };

  it('pass: never cuts in on a learner who sets off while it is passing', () => {
    for (const speed of [1, 2.5]) {
      for (const distM of [6, 14]) {
        for (let fromS = 12; fromS <= 17; fromS += 0.5) {
          drovePast(drive(world(passing()), settingOff(fromS, distM, speed), 45));
        }
      }
    }
  });

  it('pass: stops for a learner who changes into its lane ahead and stops there', () => {
    // The learner drives off from z = 0 and stops in the left lane at stopZ, turned back to yaw 0.
    const changingLane = (fromS: number, speed: number, stopZ: number) => (timeS: number) => {
      const done = Math.min(Math.max(0, timeS - fromS) * speed / -stopZ, 1);
      const isMoving = timeS >= fromS && done < 1;
      const yaw = isMoving ? Math.atan2(RIGHT_X - LEFT_X, -stopZ) : 0;
      return {
        ...poseLearner(profiles.sedan, RIGHT_X + (LEFT_X - RIGHT_X) * done, stopZ * done, yaw),
        signedSpeedMps: isMoving ? speed : 0,
      };
    };
    for (const fromS of [12, 12.5, 13]) {
      for (const speed of [2.5, 3.5]) {
        for (let stopZ = -14; stopZ <= -9; stopZ += 1) {
          drive(world(passing()), changingLane(fromS, speed, stopZ), 25);
        }
      }
    }
  });

  it.each([-12, -11, -10, -9, -8])(
    'pass: never meets a car that appears mid-pass and crosses the way back at z = %d', (z) => {
      for (let startS = 12; startS <= 17; startS += 0.5) {
        const crossing = {
          actor: npcCar('car-cross', [[-14, z], [14, z]], 3, waitDetour), startS, periodS: 1000,
        };
        drovePast(drive(world(passing(), crossing), () => at(RIGHT_X, 0), 40));
      }
    });

  /** A car crossing the street at z, from the left (fromX < 0) or the right. */
  const crosser = (fromX: number, z: number, speed: number, startS: number) => ({
    actor: npcCar('car-cross', [[fromX, z], [-fromX, z]], speed, waitDetour), startS, periodS: 1000,
  });

  it('pass: yields to a car already clearing its path, which will not stop for it', () => {
    drovePast(drive(world(passing(), crosser(-14, 4, 4.5, 12)), () => at(RIGHT_X, 0), 40));
  });

  it('pass: keeps its right of way once back in lane over a car that was yielding to it', () => {
    for (const [z, speed, startS] of [[-18, 5.56, 16.4], [-19, 4.5, 16.8], [-20, 3, 14.2]] as const) {
      // The crossing car comes first in the schedule.
      const state = createActorWorld({
        kind: 'ambient',
        entries: [crosser(-14, z, speed, startS), { actor: passing(), startS: 0, periodS: 1000 }],
      }, 'realistic');
      expect(activeActorCount(drive(state, () => at(RIGHT_X, 0), 45).state)).toBe(0);
    }
  });

  it('pass: goes back in past a car that waits beside it at its last return point', () => {
    for (const [z, startS] of [[-16, 12.8], [-16, 14.4], [-15, 13.2]] as const) {
      const state = world(passing([10, 85]), crosser(14, z, 3, startS));
      expect(activeActorCount(drive(state, () => at(RIGHT_X, 0), 45).state)).toBe(0);
    }
  });

  it('pass: stays out past the learner, signalling back in, until the way back is clear', () => {
    const { poses, state, last } = drive(world(passing()), settingOff(12, 6, 2.5), 45);
    drovePast({ state, poses, last });
    const out = poses.filter(({ x }) => x < LEFT_X + 1e-6);
    // Past a learner still at z = 0 it would come back in from z = -5.5.
    expect(out[out.length - 1].z).toBeLessThan(-7.5);
    expect(new Set(out.filter(({ z }) => z < -6).map(({ indicator }) => indicator)))
      .toEqual(new Set(['right']));
  });

  it('pass: waits at the last point it can still get back from, then goes back in', () => {
    // Back in lane 80 m along (z = -20) at the latest; the learner parks beside the way back.
    const input = (timeS: number) => (timeS < 45 ? settingOff(12, 14, 2.5)(timeS) : away);
    const result = drive(world(passing([10, 80])), input, 75);
    const held = result.poses.filter(({ timeS }) => timeS > 30 && timeS < 45);
    expect(held.every(({ x, z, indicator }) => Math.abs(x - LEFT_X) < 1e-6 && z === held[0].z
      && indicator === 'right')).toBe(true);
    expect(held[0].z).toBeCloseTo(-20 + 2.9 / Math.tan(Math.PI / 9), 1);
    drovePast(result);
    for (const { x, z } of result.poses) if (z < -20) expect(Math.abs(x - RIGHT_X)).toBeLessThan(0.05);
  });

  describe('give-way after a pass', () => {
    const CROSS_Z = -30;
    const crossLane: ActorDefinition['path'] = [[-20, CROSS_Z], [20, CROSS_Z]];
    const passer = { ...passing([10, 75]) };

    it('a car back from a pass still gives way at its stretch', () => {
      // Its stretch is z = -24 to -36, 84 to 96 m along; the crossing car creeps through it.
      const giving = { ...passer, giveWayM: [84, 96] as const };
      const crossing = { actor: npcCar('car-cross', [[-12, CROSS_Z], [20, CROSS_Z]], 1, waitDetour), startS: 8, periodS: 1000 };
      const result = drive(world(giving, crossing), () => at(RIGHT_X, 20), 90);
      expect(Math.min(...result.poses.map(({ x }) => x))).toBeCloseTo(LEFT_X, 6);
      const held = result.poses.filter(({ z }, i) => i > 0 && z < 0 && z === result.poses[i - 1].z);
      expect(held.length).toBeGreaterThan(1 / DT);
      expect(held.every(({ z }) => z > -24)).toBe(true);
      expect(held[0].z).toBeLessThan(-23);
      drovePast(result);
    });

    it('a car on or back from a pass is given way to, at every meeting offset', () => {
      let gaveWay = false;
      for (let startS = 8; startS <= 20; startS += 1) {
        const giving = { ...npcCar('car-cross', crossLane, 5.56, waitDetour), giveWayM: [14, 26] as const };
        let state = world(passer, { actor: giving, startS, periodS: 1000 });
        let heldSteps = 0;
        let previousX = -Infinity;
        for (let i = 0; i < 60 / DT; i += 1) {
          state = stepActors(state, at(RIGHT_X, 20), DT).state;
          const [first, second] = actorBoxes(state).map((box) =>
            orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad));
          if (second !== undefined && polygonsOverlap(first, second)) expect.fail(`overlap, start ${startS}`);
          const pose = actorPoses(state)[1];
          if (pose.visible && pose.positionM[0] === previousX) {
            heldSteps += 1;
            expect(previousX).toBeLessThan(-6);
          }
          previousX = pose.positionM[0];
        }
        expect(activeActorCount(state)).toBe(0);
        gaveWay ||= heldSteps > 0;
      }
      expect(gaveWay).toBe(true);
    });
  });
});

describe('starts that wait for the learner to leave an area', () => {
  const sedan = profiles.sedan;
  const AREA = { centerM: [0, 0, 0], halfWidthM: 4, halfLengthM: 4, headingRad: 0 } as const;
  const away = poseLearner(sedan, 60, 0);
  /** Its tail is 0.35 m inside the area. */
  const inside = poseLearner(sedan, 0, -6);
  /** Just past the area. */
  const past = poseLearner(sedan, 0, -6.6);
  const street = (x: number) => npcCar(`car-at-${x}`, [[x, 40], [x, -40]], 5.56, waitDetour);
  const held = (definition: ActorDefinition, startS: number) =>
    ({ actor: definition, startS, periodS: 1000, startClearOf: AREA });

  it('holds a due start while the learner overlaps the area, and no other entry', () => {
    let state = createActorWorld({
      kind: 'ambient', entries: [held(street(-10), 1), { actor: street(10), startS: 1, periodS: 1000 }],
    }, 'realistic');
    state = run(state, inside, 5 / DT);
    expect(actorPoses(state).map(({ visible }) => visible)).toEqual([false, true]);
    state = run(state, past, 1);
    expect(actorPoses(state).map(({ visible }) => visible)).toEqual([true, true]);
  });

  it('ignores a learner on another floor', () => {
    let state = createActorWorld({ kind: 'ambient', entries: [held(street(-10), 1)] }, 'realistic');
    const above = { ...inside, footprint: inside.footprint.map(([x, y, z]): Vec3Data => [x, y + 2.8, z]) };
    state = run(state, above, 2 / DT);
    expect(actorPoses(state)[0].visible).toBe(true);
  });

  it('releases several held starts in one lane one behind the other', () => {
    const second = { ...street(-10), id: 'car-second' };
    const third = { ...street(-10), id: 'car-third' };
    let state = createActorWorld({
      kind: 'ambient', entries: [held(street(-10), 1), held(second, 2), held(third, 3)],
    }, 'realistic');
    state = run(state, inside, 10 / DT);
    expect(activeActorCount(state)).toBe(0);
    let peak = 0;
    for (let i = 0; i < 60 / DT; i += 1) {
      state = stepActors(state, away, DT).state;
      const boxes = actorBoxes(state).map((box) =>
        orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad));
      peak = Math.max(peak, boxes.length);
      boxes.forEach((a, k) => boxes.slice(k + 1).forEach((b) => {
        if (polygonsOverlap(a, b)) expect.fail(`overlap at ${(i * DT).toFixed(2)} s`);
      }));
    }
    expect(peak).toBe(3);
    expect(state.cursors.every(({ finished }) => finished)).toBe(true);
  });

  it('a car giving way does not wait for a start that the learner behind it is holding back', () => {
    // The crossing car's stretch is the lane the held car would drive down; the learner queues
    // behind the crossing car, inside the area, and can only leave once that car has gone.
    const crossing = {
      ...npcCar('car-crossing', [[20, 0], [-30, 0]], 5.56, waitDetour), giveWayM: [15, 30] as const,
    };
    const queue = { ...AREA, centerM: [16, 0, 0] as const };
    /** Close enough to reach the stretch before the crossing car is through it. */
    const near = npcCar('car-near', [[0, 20], [0, -40]], 5.56, waitDetour);
    let state = createActorWorld({
      kind: 'ambient',
      entries: [{ ...held(near, 0.5), startClearOf: queue }, { actor: crossing, startS: 0, periodS: 1000 }],
    }, 'realistic');
    // Out of the crossing car's way until it has gone by.
    const behind = poseLearner(sedan, 18, 0, Math.PI / 2);
    state = run(state, poseLearner(sedan, 16, 6), 1.5 / DT);
    state = run(state, behind, 30 / DT);
    expect(state.cursors[1].finished).toBe(true);
    expect(actorPoses(state)[0].visible).toBe(false);
  });
});

describe('actors on a sloping floor', () => {
  const { sedan } = profiles;
  /** 1 in 8 ramp from street level (y = 3) at z = -24 down to y = 0 at z = 0. */
  const RAMP: FloorProfile = [
    { x: [21, 25.6], z: [-24, 0], y: [3, 0] },
    { x: [21, 25.6], z: [-42, -24], y: [3, 3] },
  ];
  const rampY = (z: number) => 3 - Math.min(1, Math.max(0, (z + 24) / 24)) * 3;
  const HALF_BASE_M = sedan.wheelbaseM / 2;
  const DOWN: ActorDefinition['path'] = [[23, -38], [23, 12]];
  const UP: ActorDefinition['path'] = [[23, 10], [23, -42]];
  const ambientOf = (...actors: ActorDefinition[]): ActorSchedule => ({
    kind: 'ambient', entries: actors.map((a) => ({ actor: a, startS: 0, periodS: 1000 })),
  });
  /** A learner on the ramp at z, its body centre 0.52 m above the floor under it. */
  const learnerOnRamp = (z: number, yawRad = Math.PI): LearnerState => {
    const flat = poseLearner(sedan, 23, z, yawRad);
    return { ...flat, footprint: flat.footprint.map(([x, , pz]) => [x, rampY(z) + 0.52, pz] as const) };
  };
  const overlapsLearner = (world: ActorWorldState, input: LearnerState) =>
    actorBoxes(world).some((box) => polygonsOverlap(input.footprint,
      orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad)));

  it('drives down a slope with its height and pitch on the floor at every step', () => {
    const scaleAt: [number, number][] = [];
    let world = createActorWorld(ambientOf(npcCar('car-down', DOWN, 5.56, waitDetour, { floor: RAMP })),
      'realistic', { speedScaleAt: (_x, z, y) => { scaleAt.push([z, y]); return 1; } });
    const halfHeightM = sedan.bodySizeM[1] / 2;
    let steepest = 0, steps = 0;
    for (; actorPoses(world)[0].visible; steps += 1) {
      const [pose] = actorPoses(world);
      const z = pose.positionM[2];
      const frontY = rampY(z + HALF_BASE_M), rearY = rampY(z - HALF_BASE_M); // it faces +z
      expect(pose.positionM[1]).toBeCloseTo((frontY + rearY) / 2 + halfHeightM, 9);
      expect(pose.pitchRad).toBeCloseTo(Math.atan((frontY - rearY) / sedan.wheelbaseM), 9);
      const [box] = actorBoxes(world);
      expect(box.pitchRad ?? 0).toBe(pose.pitchRad);
      steepest = Math.min(steepest, pose.pitchRad);
      world = stepActors(world, learner(), DT).state;
    }
    expect(steps).toBeGreaterThan(500);
    expect(steepest).toBeCloseTo(-Math.atan(1 / 8), 9);
    expect(scaleAt.length).toBeGreaterThan(0);
    for (const [z, y] of scaleAt) expect(y).toBeCloseTo(rampY(z), 9);
  });

  it.each([['up', UP], ['down', DOWN]] as const)(
    'stands the box of a car facing %s the slope on the floor point under it', (_name, path) => {
      let world = createActorWorld(ambientOf(npcCar('car-ramp', path, 5.56, waitDetour, { floor: RAMP })),
        'realistic');
      let onSlope = 0;
      for (; actorPoses(world)[0].visible; world = stepActors(world, learner(), DT).state) {
        const { positionM: [x, y, z] } = actorPoses(world)[0];
        const [box] = actorBoxes(world);
        const halfHeightM = box.halfExtentsM[1];
        const bottom = toBoxWorld(box, [0, -halfHeightM, 0]);
        [x, y - halfHeightM, z].forEach((value, axis) => expect(bottom[axis]).toBeCloseTo(value, 6));
        if (Math.abs(box.pitchRad ?? 0) > 0.12) onSlope += 1;
      }
      expect(onSlope).toBeGreaterThan(100);
    });

  it('stops for a learner standing 10 m down the slope, and never touches it', () => {
    // At 8 m/s the car must brake from 11 m away, where its own floor is 1.4 m above the learner's.
    const input = learnerOnRamp(-14);
    let world = createActorWorld(
      ambientOf(npcCar('car-down', DOWN, 8, waitDetour, { floor: RAMP })), 'realistic');
    for (let i = 0; i < 20 / DT; i += 1) {
      const result = stepActors(world, input, DT);
      world = result.state;
      expect(result.contactId).toBeNull();
      expect(overlapsLearner(world, input)).toBe(false);
    }
    const [held] = actorPoses(world);
    expect(held.visible).toBe(true);
    expect(world.cursors[0].speedMps).toBe(0);
    expect(held.positionM[2]).toBeGreaterThan(-24); // waiting on the slope, tilted
    expect(held.pitchRad).toBeCloseTo(-Math.atan(1 / 8), 9);
    // Once the learner has gone it carries on to the end.
    world = run(world, learner(), 20 / DT);
    expect(world.cursors[0].finished).toBe(true);
  });

  it('keeps a walker upright, and yielding to a learner on the slope', () => {
    const walker: ActorDefinition = {
      ...actor('walker', [[23, -20], [23, -2]]), floor: RAMP, yields: [{ kind: 'crossing' }],
    };
    const input = learnerOnRamp(-10);
    let world = createActorWorld(ambientOf(walker), 'realistic');
    for (let i = 0; i < 8 / DT; i += 1) {
      world = stepActors(world, input, DT).state;
      const [pose] = actorPoses(world);
      expect(pose.pitchRad).toBe(0);
      expect(pose.positionM[1]).toBeCloseTo(rampY(pose.positionM[2]) + 0.9, 9);
      expect(overlapsLearner(world, input)).toBe(false);
    }
    expect(world.cursors[0].speedMps).toBe(0);
    expect(actorPoses(world)[0].braking).toBe(true);
  });

  it('ignores nothing on a flat floor: poses and boxes without `floor` are unchanged', () => {
    const cars = [undefined, 2.5].map((floorY, i) => npcCar(`car-${i}`, [[10 * i, 0], [10 * i, -40]],
      5.56, waitDetour, floorY === undefined ? {} : { floorY }));
    const world = run(createActorWorld(ambientOf(...cars), 'realistic'), learner(), 120);
    const halfHeightM = sedan.bodySizeM[1] / 2;
    expect(actorPoses(world).map(({ pitchRad, positionM }) => [pitchRad, positionM[1]]))
      .toEqual([[0, halfHeightM], [0, 2.5 + halfHeightM]]);
    const boxes = actorBoxes(world);
    expect(boxes.map(({ centerM }) => centerM[1])).toEqual([halfHeightM, 2.5 + halfHeightM]);
    for (const box of boxes) expect(Object.keys(box)).not.toContain('pitchRad');
  });

  it.each([
    ['the one giving way', { floor: RAMP }, { floorY: 3 }],
    ['the one in the stretch', { floorY: 3 }, { floor: RAMP }],
  ] as const)('gives way between a car with a floor and one without: %s has it', (_name, own, other) => {
    const giveWayM = [34, 50] as const; // z = -24 to -40, the level top
    const gives = npcCar('car-gw', UP, 5.56, waitDetour, { ...own, giveWayM });
    const inStretch = npcCar('car-other', [[24.5, -30], [24.5, -39]], 0.2, waitDetour, other);
    const world = run(createActorWorld(ambientOf(gives, inStretch), 'realistic'), learner(), 15 / DT);
    expect(world.cursors[0].speedMps).toBe(0);
    expect(world.cursors[0].distanceM).toBeLessThan(giveWayM[0]);
    expect(world.cursors[0].distanceM).toBeGreaterThan(giveWayM[0] - 3);
  });
});

describe('cars that reverse out, and stretches for the learner alone', () => {
  const FACING_CAR = Math.PI;
  const at = (x: number, z: number, yawRad: number, speedMps = 0): LearnerState =>
    ({ ...poseLearner(profiles.sedan, x, z, yawRad), signedSpeedMps: speedMps });
  const away = at(500, 500, 0);

  const CRUISE = 2.78;
  const STRAIGHT: ActorDefinition['path'] = [[0, 40], [0, -40]];
  const BEND: ActorDefinition['path'] = [[-30, 20], [-2, 20], [-0.6, 19.4], [0, 18], [0, -40]];
  const one = (path: ActorDefinition['path'], options: Parameters<typeof npcCar>[4] = {}, id = 'car-a') =>
    npcCar(id, path, CRUISE, waitOrReverseDetour, options);
  const starting = (definition: ActorDefinition, startS = 0) =>
    ({ actor: definition, startS, periodS: 1000 });
  const worldOf = (...entries: ReturnType<typeof starting>[]) =>
    createActorWorld({ kind: 'ambient', entries }, 'realistic');

  /** Steps for maxS, failing when an actor touches the learner or another actor. */
  function drive(start: ActorWorldState, input: (timeS: number, state: ActorWorldState) => LearnerState,
    maxS: number, visit: (state: ActorWorldState) => void = () => undefined): ActorWorldState {
    let state = start;
    for (let i = 0; i < maxS / DT; i += 1) {
      const learnerNow = input(actorTimeS(state), state);
      const result = stepActors(state, learnerNow, DT);
      state = result.state;
      const timeS = actorTimeS(state).toFixed(2);
      if (result.contactId !== null) expect.fail(`${result.contactId} touched the learner at ${timeS} s`);
      const shapes = actorBoxes(state).map((box) =>
        orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad));
      if (shapes.some((a, j) => shapes.slice(j + 1).some((b) => polygonsOverlap(a, b)))) {
        expect.fail(`actors overlap at ${timeS} s`);
      }
      visit(state);
    }
    return state;
  }

  it('reverses out from a learner facing it: same yaw throughout, half speed, back to the route start', () => {
    const forwards: ActorPose[] = [];
    const back: { pose: ActorPose; speedMps: number }[] = [];
    let stoppedAtS = Infinity, reversedAtS = Infinity;
    const end = drive(worldOf(starting(one(BEND))), () => at(0, 0, FACING_CAR), 70, (state) => {
      const [pose] = actorPoses(state);
      const [cursor] = state.cursors;
      if (!pose.visible) return;
      if (pose.reversing) {
        reversedAtS = Math.min(reversedAtS, actorTimeS(state));
        back.push({ pose, speedMps: cursor.speedMps });
      } else {
        if (cursor.speedMps < 0.05) stoppedAtS = Math.min(stoppedAtS, actorTimeS(state));
        forwards.push(pose);
      }
    });
    expect(reversedAtS - stoppedAtS).toBeCloseTo(BLOCKED_WAIT_S, 1);
    expect(Math.max(...back.map(({ speedMps }) => speedMps))).toBeCloseTo(CRUISE / 2, 9);
    expect(end.cursors[0].finished).toBe(true);
    const last = back[back.length - 1].pose;
    expect(Math.hypot(last.positionM[0] + 30, last.positionM[2] - 20)).toBeLessThan(0.02);
    let fromM = Infinity;
    const cornersM = end.paths[0].cumulativeM;
    for (const { pose } of back) {
      // The stride runs backwards, so the wheels turn backwards.
      expect(pose.strideM).toBeLessThanOrEqual(fromM);
      fromM = pose.strideM;
      expect(pose.indicator).toBe('off');
      const there = forwards.reduce((best, way) =>
        (Math.abs(way.strideM - pose.strideM) < Math.abs(best.strideM - pose.strideM) ? way : best));
      expect(Math.hypot(pose.positionM[0] - there.positionM[0], pose.positionM[2] - there.positionM[2]))
        .toBeLessThan(0.05);
      expect(Math.abs(pose.steerRad - there.steerRad)).toBeLessThan(0.05);
      // Right at a corner of the route the nearest place on the way in may be round it.
      if (cornersM.some((m) => Math.abs(m - pose.strideM) < 0.05)) continue;
      expect(pose.yawRad).toBeCloseTo(there.yawRad, 9);
    }
  });

  it('only waits, for 120 s, behind a learner facing its own way or across its lane', () => {
    for (const yawRad of [0, Math.PI / 2, -Math.PI / 2, FACING_CAR - Math.PI * 0.3]) {
      const end = drive(worldOf(starting(one(STRAIGHT))), () => at(0, 0, yawRad), 135, (state) => {
        if (actorPoses(state)[0].reversing) expect.fail(`reversed from a learner at yaw ${yawRad}`);
      });
      expect(actorPoses(end)[0].visible).toBe(true);
      expect(end.cursors[0].speedMps).toBe(0);
    }
  });

  describe('round a corner', () => {
    // In along -Z, out along +X; the learner stands on the way out, at 90 degrees to the car.
    const SQUARE: ActorDefinition['path'] = [[0, 40], [0, 0], [40, 0]];
    const ROUNDED: ActorDefinition['path'] = [[0, 40], [0, 3], [0.4, 1.5], [1.5, 0.4], [3, 0], [40, 0]];
    const WAY_IN = Math.PI / 2, WAY_OUT = -Math.PI / 2;
    const reverses = (path: ActorDefinition['path'], learner: LearnerState) => {
      let reversed = false;
      const end = drive(worldOf(starting(one(path))), () => learner, 60, (state) => {
        reversed ||= actorPoses(state)[0].reversing;
      });
      // Held for good, or gone back: never past the learner.
      expect(end.cursors[0].finished).toBe(reversed);
      return reversed;
    };

    it.each([['square', SQUARE], ['rounded', ROUNDED]] as const)(
      'reverses from a learner facing its way in, and only waits for one facing its way out or across (%s)',
      (_name, path) => {
        expect(reverses(path, at(4.5, 0, WAY_IN))).toBe(true);
        expect(reverses(path, at(4.5, 0, WAY_OUT))).toBe(false);
        for (const yawRad of [0, Math.PI]) expect(reverses(path, at(4.5, 0, yawRad)), `yaw ${yawRad}`).toBe(false);
      });

    it('goes by the stretch the learner stands on, not a later one that comes back past it', () => {
      // Nearer to the way back, 3 m off, than to the way in, and facing up the way back alone.
      expect(reverses([[0, 40], [0, 0], [3, 0], [3, 40]], at(1.6, 10, 0))).toBe(false);
    });
  });

  it('reverses after HELD_BY_LEARNER_MAX_S from a learner who keeps creeping at it', () => {
    // Once the car has stopped a metre away the learner closes in, then rocks a quarter of a metre
    // to and fro, a second each way: never below 0.2 m/s, never out of the car's way.
    const creeping = (timeS: number) => {
      if (timeS < 14) return at(0, 0, FACING_CAR);
      if (timeS < 15) return at(0, 0.4 * (timeS - 14), FACING_CAR, 0.4);
      const phase = (timeS - 15) % 2;
      return phase < 1 ? at(0, 0.4 + 0.25 * phase, FACING_CAR, 0.25)
        : at(0, 0.4 + 0.25 * (2 - phase), FACING_CAR, -0.25);
    };
    let stoppedAtS = Infinity, reversedAtS = Infinity;
    drive(worldOf(starting(one(STRAIGHT))), creeping, 40, (state) => {
      const timeS = actorTimeS(state);
      if (state.cursors[0].speedMps < 0.05) stoppedAtS = Math.min(stoppedAtS, timeS);
      if (actorPoses(state)[0].reversing) reversedAtS = Math.min(reversedAtS, timeS);
    });
    expect(reversedAtS - stoppedAtS).toBeGreaterThanOrEqual(HELD_BY_LEARNER_MAX_S - 2 * DT);
    expect(reversedAtS - stoppedAtS).toBeLessThanOrEqual(HELD_BY_LEARNER_MAX_S + 2 * DT);
  });

  it('stops while reversing for a walker or the learner behind it, then goes on', () => {
    // A slow walker crosses the way back while the car is on it.
    const walker = actor('ped-behind', [[-4, 20], [4, 20]], 0.3);
    const facing = () => at(0, 0, FACING_CAR);
    let stoodS = 0;
    const count = (state: ActorWorldState) => {
      const [cursor] = state.cursors;
      if (actorPoses(state)[0].reversing && !cursor.finished && cursor.distanceM > 1
        && cursor.speedMps === 0) stoodS += DT;
    };
    let end = drive(worldOf(starting(one(STRAIGHT)), starting(walker, 13)), facing, 80, count);
    expect(stoodS).toBeGreaterThan(1);
    expect(end.cursors.every(({ finished }) => finished)).toBe(true);

    stoodS = 0;
    let behindS = 0;
    end = drive(worldOf(starting(one(STRAIGHT))), (_, state) => {
      // Once the car has backed 2 m the learner is behind it, for 30 s.
      const [cursor] = state.cursors;
      if (behindS === 0 && !(actorPoses(state)[0].reversing && cursor.distanceM > 2)) return facing();
      behindS += DT;
      return behindS < 30 ? at(0, 25, 0) : at(0, 0, FACING_CAR);
    }, 90, count);
    expect(stoodS).toBeGreaterThan(15);
    expect(end.cursors[0].finished).toBe(true);
  });

  it('reverses from a learner whose nose is inside the coach gap', () => {
    const start = createActorWorld({ kind: 'ambient', entries: [starting(one(STRAIGHT))] }, 'coach');
    // The car stops a metre short; the learner then closes up to 0.2 m of its nose.
    const end = drive(start, (timeS) => at(0, timeS < 14 ? 0 : 0.8, FACING_CAR), 60);
    expect(end.cursors[0].finished).toBe(true);
  });

  it('does not back into a car queueing behind it: both wait, and drive on once the learner has gone', () => {
    const queue = worldOf(starting(one(STRAIGHT)), starting(one(STRAIGHT, {}, 'car-b'), 6));
    let state = drive(queue, () => at(0, 0, FACING_CAR), 60, (now) => {
      if (actorPoses(now).some(({ reversing }) => reversing)) expect.fail('reversed at the car behind');
    });
    expect(activeActorCount(state)).toBe(2);
    state = drive(state, () => away, 40);
    expect(state.cursors.every(({ finished }) => finished)).toBe(true);
  });

  it.each([12, 14, 16, 18, 20, 22, 24, 26])(
    'keeps clear of cars crossing or joining its way back, whenever they come (%i s)', (startS) => {
      // One crosses; one joins the route and comes up it, towards the reversing car's tail.
      const crossing = one([[-20, 22], [20, 22]], {}, 'car-cross');
      const joining = one([[25, 30], [2, 30], [0.6, 29.4], [0, 28], [0, -40]], {}, 'car-join');
      for (const other of [crossing, joining]) {
        const end = drive(worldOf(starting(one(STRAIGHT)), starting(other, startS)),
          (timeS) => (timeS < 60 ? at(0, 0, FACING_CAR) : away), 110);
        expect(end.cursors.map(({ finished }) => finished), other.id).toEqual([true, true]);
      }
    });

  it('starts no car on the way back of a reversing one', () => {
    let reversed = false;
    drive(worldOf(starting(one(STRAIGHT)), starting(one(STRAIGHT, {}, 'car-b'), 18)),
      () => at(0, 0, FACING_CAR), 45, (state) => {
        const [first, second] = actorPoses(state);
        reversed ||= first.reversing;
        if (first.visible && second.visible) expect.fail('started in the way of the reversing car');
      });
    expect(reversed).toBe(true);
  });

  describe('a learnerOnly stretch', () => {
    const LINE_M = 30;
    const stretch = (learnerOnly?: true) => one([[0, 40], [0, -80]], {
      furtherGiveWays: [{ stretchM: [LINE_M, 50], currentOnly: false,
        ...(learnerOnly === undefined ? {} : { learnerOnly }) }],
    });
    /** Where the car is after 20 s: well past the line unless something holds it. */
    const reachedM = (input: LearnerState, ...others: ActorDefinition[]) =>
      run(worldOf(starting(stretch(true)), ...others.map((other) => starting(other))), input, 20 * 120)
        .cursors[0].distanceM;

    it('holds short of a learnerOnly stretch for a learner in it or driving into it, and not for another car', () => {
      expect(reachedM(at(0, -5, 0))).toBeLessThan(LINE_M);
      expect(reachedM(at(-12, 0, -Math.PI / 2, 3))).toBeLessThan(LINE_M);
      expect(reachedM(at(-12, 0, -Math.PI / 2))).toBeGreaterThan(LINE_M);
      // A car creeping along the stretch: it only stops behind it.
      const slow = npcCar('car-slow', [[0, -5], [0, -9]], 0.05, waitDetour);
      expect(reachedM(away, slow)).toBeGreaterThan(LINE_M);
      const plain = run(worldOf(starting(stretch()), starting(slow)), away, 20 * 120);
      expect(plain.cursors[0].distanceM).toBeLessThan(LINE_M);
    });

    it('passes a learnerOnly stretch when the learner stands beside it, clear of the swept boxes', () => {
      const beside = at(2.5, -2, 0);
      drive(worldOf(starting(stretch(true))), () => beside, 25, (state) => {
        expect(state.cursors[0].speedMps).toBe(CRUISE);
      });
      // Held by a learner in it, the car sets off the moment the learner is out of its way.
      const held = run(worldOf(starting(stretch(true))), at(0, -5, 0), 20 * 120);
      expect(held.cursors[0].speedMps).toBe(0);
      expect(stepActors(held, beside, DT).state.cursors[0].speedMps).toBeGreaterThan(0);
    });
  });

  it('sees a learner whom its box touches only on a short piece between two bends, or only at the very end of the range', () => {
    // 1.2 m aslant between two bends, where the box's corners swing out furthest; the range ends
    // between two of the 5 cm samples.
    const path: ActorDefinition['path'] = [[0, 40], [0, 4], [-0.85, 3.15], [-0.85, -80]];
    const LINE_M = 30, END_M = 45.03;
    const car = one(path, { furtherGiveWays: [{ stretchM: [LINE_M, END_M], currentOnly: false, learnerOnly: true }] });
    const lengths = path.slice(1).map(([x, z], i) => Math.hypot(x - path[i]![0], z - path[i]![1]));
    const boxAt = (distanceM: number) => {
      let i = 0, leftM = distanceM;
      while (leftM > lengths[i]!) { leftM -= lengths[i]!; i += 1; }
      const [[x0, z0], [x1, z1]] = [path[i]!, path[i + 1]!];
      const t = leftM / lengths[i]!;
      return orientedRectangle([x0 + (x1 - x0) * t, 0, z0 + (z1 - z0) * t], car.halfExtentsM[0],
        car.halfExtentsM[2], Math.atan2(x0 - x1, z0 - z1));
    };
    const samples = Array.from({ length: Math.ceil((END_M - LINE_M) / 0.05) }, (_, i) => LINE_M + i * 0.05);
    const straight = samples.filter((d) => d <= 36 || d > 36 + lengths[1]!).map(boxAt);
    const between = samples.filter((d) => d > 36 && d <= 36 + lengths[1]!).map(boxAt);
    const last = boxAt(END_M);
    const waiting = run(worldOf(starting(car)), at(0, 0, 0), 20 * 120);
    expect(waiting.cursors[0].speedMps).toBe(0);
    let onlyBetween = 0, onlyLast = 0, clear = 0;
    const probe = (x: number, z: number) => {
      const footprint = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
        .map(([dx, dz]): Vec3Data => [x + dx! * 0.004, 0, z + dz! * 0.004]);
      const meets = (boxes: readonly (readonly Vec3Data[])[]) => boxes.some((box) => polygonsOverlap(box, footprint));
      const [a, b, c] = [meets(straight), meets(between), meets([last])];
      if (b && !a && !c) onlyBetween += 1;
      if (c && !a && !b) onlyLast += 1;
      if (!a && !b && !c) clear += 1;
      const held = stepActors(waiting, { ...at(0, 0, 0), footprint }, DT).state.cursors[0].speedMps === 0;
      expect(held, `learner at (${x.toFixed(3)}, ${z.toFixed(3)})`).toBe(a || b || c);
    };
    for (let x = -3; x <= 2; x += 0.05) for (let z = 0; z <= 7; z += 0.05) probe(x, z);
    // Round the front of the box at the end of the range, by the millimetre.
    const frontZ = Math.min(...last.map(([, , z]) => z));
    for (let mm = -40; mm <= 20; mm += 1) probe(-0.85, frontZ + mm / 1000);
    expect(onlyBetween).toBeGreaterThan(20);
    expect(onlyLast).toBeGreaterThan(5);
    expect(clear).toBeGreaterThan(100);
  });

  it('leaves turn-back, wait and pass actors without the new fields exactly as before', () => {
    // One row every 4 s for 60 s of "x z yaw stride steer braking indicator", for a learner facing
    // the actor until 30 s.
    const path: ActorDefinition['path'] = [[0, 40], [0, -20], [10, -40], [10, -90]];
    const actors: Readonly<Record<string, ActorDefinition>> = {
      'turn-back': npcCar('car-a', path, 3, { kind: 'turn-back' }),
      wait: npcCar('car-a', path, 3, waitDetour, {
        giveWayM: [60, 85], giveWayToLearner: true,
        furtherGiveWays: [{ stretchM: [90, 100], currentOnly: false }],
      }),
      pass: npcCar('car-a', path, 3, passDetour(2.9, [5, 58])),
    };
    const rows = (definition: ActorDefinition): string[] => {
      let world = createActorWorld({
        kind: 'ambient', entries: [{ actor: definition, startS: 0, periodS: 1000 }],
      }, 'realistic');
      const out: string[] = [];
      for (let i = 1; i <= 60 * 120; i += 1) {
        world = stepActors(world, i <= 30 * 120 ? at(0, 10, FACING_CAR) : away, DT).state;
        if (i % 480 !== 0) continue;
        const [pose] = actorPoses(world);
        out.push(!pose.visible ? 'gone' : [
          ...[pose.positionM[0], pose.positionM[2], pose.yawRad, pose.strideM, pose.steerRad]
            .map((value) => value.toFixed(6)), pose.braking, pose.indicator].join(' '));
      }
      return out;
    };
    expect(Object.fromEntries(Object.entries(actors).map(([kind, one]) => [kind, rows(one)])))
      .toEqual(BEFORE);
  });
});

describe('walkers who meet', () => {
  // Each case is one the wandering learner (`actor-schedules.sweep-wander*.test.ts`) ran into.
  const walker = (id: string, path: ActorDefinition['path']): ActorDefinition => ({
    id, kind: 'pedestrian', halfExtentsM: [0.25, 0.85, 0.25], path, cruiseMps: 1.4, detour: turnRoundDetour,
    yields: [{ kind: 'crossing', roomM: [0, 0] }],
  });
  /** Which end of its route each walker left at; null when it is still out, or left anywhere else. */
  const leftAt = (state: ActorWorldState) => state.schedule.entries.map(({ actor: { path } }, i) => {
    if (!state.cursors[i]!.finished) return null;
    const [x, , z] = actorPoses(state)[i]!.positionM;
    const at = ([endX, endZ]: readonly [number, number]) => Math.hypot(x - endX, z - endZ) < 1e-9;
    return at(path[0]!) ? 'start' : at(path.at(-1)!) ? 'end' : null;
  });
  const away = poseLearner(profiles.sedan, 500, 500, 0);
  /** Runs walkers, each from its start time, until all are gone, failing when two overlap; `visit` sees every step. */
  function walk(entries: readonly (readonly [ActorDefinition, number])[], learnerNow: LearnerState, seconds: number,
    label: string, visit: (state: ActorWorldState) => void = () => undefined): ActorWorldState {
    let state = createActorWorld({ kind: 'ambient',
      entries: entries.map(([definition, startS]) => ({ actor: definition, startS, periodS: 1000 })) }, 'realistic');
    for (let i = 0; i < seconds / DT; i += 1) {
      state = stepActors(state, { ...learnerNow }, DT).state;
      const shapes = actorBoxes(state).map((box) =>
        orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad));
      if (shapes.some((a, j) => shapes.slice(j + 1).some((b) => polygonsOverlap(a, b)))) {
        expect.fail(`${label}: two walkers overlap at ${actorTimeS(state).toFixed(2)} s`);
      }
      visit(state);
      if (state.cursors.every(({ finished }) => finished)) break;
    }
    return state;
  }

  it.each([
    ['on a straight line', [[0, -15], [0, 15]]],
    ['round a corner', [[-9, -6], [0, -6], [0, 15]]],
  ] as const)('one turned back by the learner stops short of one coming after it (%s)', (_name, path) => {
    // Across the way at z = 8, with no room to walk round: the first turns back into the second.
    const across = poseLearner(profiles.sedan, 0, 8, Math.PI / 2);
    for (let startS = 5; startS <= 25; startS += 0.5) {
      let turnedBack = false, nearestM = Infinity;
      const turns = [0, 0], wasBack = [false, false];
      const end = walk([[walker('ped-a', path), 0], [walker('ped-b', path), startS]], across, 70, `after ${startS} s`,
        (state) => {
          turnedBack ||= state.cursors[0].detour !== null;
          state.cursors.forEach(({ detour }, i) => {
            if (wasBack[i] !== (detour !== null)) turns[i]! += 1;
            wasBack[i] = detour !== null;
          });
          const [a, b] = actorBoxes(state);
          if (b !== undefined) nearestM = Math.min(nearestM, Math.hypot(a.centerM[0] - b.centerM[0], a.centerM[2] - b.centerM[2]));
        });
      expect(turnedBack).toBe(true);
      expect(nearestM, `after ${startS} s: they meet`).toBeLessThan(2);
      // Nose to nose the one on its way out gives in, so neither goes to and fro.
      expect(turns, `after ${startS} s`).toEqual([1, 1]);
      expect(leftAt(end), `after ${startS} s: both get away, back where they came from`).toEqual(['start', 'start']);
    }
  }, 60_000);

  it('one coming out of a door waits for one about to pass it', () => {
    // The door is beside the way of the first, who passes it at 7.1 s.
    for (let startS = 5; startS <= 9; startS += 0.05) {
      const end = walk([[walker('ped-door', [[0, -0.36], [0, 12]]), startS], [walker('ped-passing', [[-10, 0], [10, 0]]), 0]],
        away, 30, `out at ${startS.toFixed(2)} s`);
      expect(leftAt(end)).toEqual(['end', 'end']);
      expect(end.cursors.map(({ detour }) => detour)).toEqual([null, null]);
    }
  }, 60_000);

  it('two on their ways back do not walk into each other where those cross', () => {
    // Both routes cross at (0, 0) and end behind the learner, who turns both back.
    const learnerNow = poseLearner(profiles.sedan, 4, 10, Math.PI / 2);
    for (let startS = 4; startS <= 10; startS += 0.1) {
      let bothTurnedBack = false;
      const end = walk([[walker('ped-a', [[-8, 0], [6, 0], [6, 14]]), 3], [walker('ped-b', [[0, -8], [0, 6], [3, 8], [3, 14]]), 3 + startS]],
        learnerNow, 70, `${startS.toFixed(1)} s later`, (state) => {
          bothTurnedBack ||= state.cursors.every(({ detour, finished }) => detour !== null && !finished);
        });
      expect(bothTurnedBack).toBe(true);
      expect(leftAt(end)).toEqual(['start', 'start']);
    }
  }, 60_000);

  it('one stepping aside does not slow down for one doing the same just behind and beside it', () => {
    const aside = (id: string, x: number, fromZ: number, lateralM: number): ActorDefinition => ({
      ...walker(id, [[x, fromZ], [x, -20]]), yields: [{ kind: 'along', side: 'right', lateralM, roomM: [1, 4] }],
    });
    // A learner nosing towards them from the left for 4 s, then gone.
    const nosing: LearnerState = { ...poseLearner(profiles.sedan, -3.2, 0, -Math.PI / 2), signedSpeedMps: 1, gear: 'D',
      parkingBrake: false };
    let state = createActorWorld({ kind: 'ambient', entries: [aside('ped-behind', -0.6, 10.8, 0.5),
      aside('ped-front', 0, 10, 0.4)].map((definition) => ({ actor: definition, startS: 0, periodS: 1000 })) }, 'realistic');
    let bothAside = false;
    for (let i = 0; i < 16 / DT; i += 1) {
      state = stepActors(state, i < 4 / DT ? nosing : away, DT).state;
      bothAside ||= state.cursors.every(({ stepAside }) => stepAside);
      expect(state.cursors[1].speedMps, `at ${actorTimeS(state).toFixed(2)} s`).toBeCloseTo(1.4, 6);
    }
    expect(bothAside).toBe(true);
  });

  describe('one held again on its way back', () => {
    const route: ActorDefinition['path'] = [[0, -20], [0, 15]];
    const across = poseLearner(profiles.sedan, 0, 8, Math.PI / 2);
    /** Crosses the way at z = -10, long after the walker has gone by, and is on it for 40 s. */
    const behind = npcCar('car-behind', [[-3, -10], [9, -10]], 0.15, waitDetour);
    /**
     * Runs one walker, checking every step: it never jumps, its stride runs on, and it turns round no more
     * often than every BLOCKED_WAIT_S. Returns where it left, how often it turned, and the paths it was on.
     */
    function follow(definition: ActorDefinition, learnerAt: (state: ActorWorldState) => LearnerState, others: ActorDefinition[] = []) {
      let state = createActorWorld({ kind: 'ambient', entries: [definition, ...others].map((one, i) =>
        ({ actor: one, startS: i * 20, periodS: 1000 })) }, 'realistic');
      const turnedAtS: number[] = [];
      for (let i = 0; i < 200 / DT && !state.cursors[0]!.finished; i += 1) {
        const [from, before] = [actorPoses(state)[0]!, state.cursors[0]!];
        state = stepActors(state, { ...learnerAt(state) }, DT).state;
        const [to, after] = [actorPoses(state)[0]!, state.cursors[0]!];
        const strideM = to.strideM - from.strideM;
        const movedM = Math.hypot(to.positionM[0] - from.positionM[0], to.positionM[2] - from.positionM[2]);
        const label = `at ${actorTimeS(state).toFixed(2)} s`;
        expect(strideM, label).toBeGreaterThanOrEqual(-1e-9);
        expect(strideM, label).toBeLessThanOrEqual(1.4 * 1.3 * DT + 1e-9);
        expect(movedM, label).toBeLessThanOrEqual(strideM + 1e-9);
        const back = ({ detour, stepAside }: typeof before) => detour !== null && !stepAside;
        if (back(before) !== back(after)) turnedAtS.push(actorTimeS(state));
      }
      turnedAtS.slice(1).forEach((atS, i) => expect(atS - turnedAtS[i]!).toBeGreaterThanOrEqual(BLOCKED_WAIT_S - 1e-6));
      return { left: leftAt(state)[0], turns: turnedAtS.length, state };
    }

    it('turns round each time, and leaves by its route\'s start when that is what comes free', () => {
      const { left, turns, state } = follow(walker('ped-a', route), () => across, [behind]);
      expect(left).toBe('start');
      expect(turns).toBeGreaterThanOrEqual(3);
      expect(state.cursors[0]!.detour).not.toBeNull();
    });

    it('goes on along its route, by its yield rules again, when that comes free', () => {
      const { left, turns, state } = follow(walker('ped-a', route), (now) => (actorTimeS(now) < 40 ? across : away), [behind]);
      expect(left).toBe('end');
      expect(turns).toBe(2);
      expect(state.cursors[0]!.detour).toBeNull();
    });

    it('is still removed where it stands without `heldAgain`', () => {
      const plain: ActorDefinition = { ...walker('ped-a', route), detour: { kind: 'turn-back' } };
      const { left, turns, state } = follow(plain, () => across, [behind]);
      expect([left, turns]).toEqual([null, 1]);
      expect(state.cursors[0]!.finished).toBe(true);
      expect(actorPoses(state)[0]!.positionM[2]).toBeLessThan(-5);
    });

    it.each(['start', 'end'] as const)('finds its way to its route\'s %s from one walk-round begun in another', (goal) => {
      // The learner stops just ahead of it three times: it walks round, round again, and turns back.
      const open: ActorDefinition = { ...walker('ped-a', route), yields: [{ kind: 'crossing', roomM: [9, 9] }] };
      let learnerNow = away, paths = 0, seen: unknown = null, turned = false;
      const { left, turns } = follow(open, (state) => {
        const { detour, stepAside, distanceM } = state.cursors[0]!;
        const { positionM: [x, , z], yawRad } = actorPoses(state)[0]!;
        if (detour !== seen) {
          [seen, learnerNow] = [detour, away];
          paths += 1;
          if (detour !== null && !stepAside) turned = true;
        }
        // Out on its first walk-round, then on the second; at last, for `end`, on its way back over the first.
        const stopM = paths === 0 ? 3 : paths < 3 ? detour!.aside!.fromM + 0.5
          : turned && goal === 'end' && paths === 3 ? detour!.leftFrom!.distanceM + 1 : Infinity;
        if (learnerNow === away && distanceM > stopM) {
          learnerNow = poseLearner(profiles.sedan, x - Math.sin(yawRad) * 3, z - Math.cos(yawRad) * 3, yawRad + Math.PI / 2);
        }
        return learnerNow;
      });
      expect(paths).toBeGreaterThanOrEqual(3);
      expect([left, turns]).toEqual([goal, goal === 'start' ? 1 : 2]);
    });

    it('comes back to its route\'s end from a walk-round that lasts until there', () => {
      const open: ActorDefinition = { ...walker('ped-a', route), yields: [{ kind: 'crossing', roomM: [9, 9] }] };
      // Its far side is 0.6 m short of the end: there is no room to come back before that.
      const { left, turns, state } = follow(open, () => poseLearner(profiles.sedan, -1.2, 12.2, 0));
      expect([left, turns]).toEqual(['end', 0]);
      expect(state.cursors[0]!.stepAside).toBe(true);
    });
  });
});

/** Recorded at 54b9c0c, before cars could reverse out. */
const BEFORE = {
  'turn-back': [
    '0.000000 28.000000 0.000000 12.000000 0.000000 false off',
    '0.000000 16.008750 0.000000 23.991250 0.000000 true off',
    '0.000000 15.728889 3.141593 24.903889 0.000000 false off',
    '0.000000 26.850000 3.141593 36.025000 0.000000 false off',
    '0.000000 38.850000 3.141593 48.025000 0.000000 false off',
    'gone',
    'gone',
    'gone',
    'gone',
    'gone',
    'gone',
    'gone',
    'gone',
    'gone',
    'gone',
  ],
  wait: [
    '0.000000 28.000000 0.000000 12.000000 0.000000 false off',
    '0.000000 16.008750 0.000000 23.991250 0.000000 true off',
    '0.000000 15.412500 0.000000 24.587500 0.000000 true off',
    '0.000000 15.412500 0.000000 24.587500 0.000000 true off',
    '0.000000 15.412500 0.000000 24.587500 0.000000 true off',
    '0.000000 15.412500 0.000000 24.587500 0.000000 true off',
    '0.000000 15.412500 0.000000 24.587500 0.000000 true off',
    '0.000000 11.650000 0.000000 28.350000 0.000000 false off',
    '0.000000 -0.350000 0.000000 40.350000 0.000000 false off',
    '0.000000 -12.350000 0.000000 52.350000 0.000000 false right',
    '1.945379 -23.890758 -0.463648 64.350000 0.000000 false off',
    '7.311942 -34.623885 -0.463648 76.350000 0.000000 false left',
    '10.000000 -45.989320 0.000000 88.350000 0.000000 false off',
    '10.000000 -57.989320 0.000000 100.350000 0.000000 false off',
    '10.000000 -69.989320 0.000000 112.350000 0.000000 false off',
  ],
  pass: [
    '0.000000 28.000000 0.000000 12.000000 0.000000 false off',
    '0.000000 22.412500 0.000000 17.587500 0.000000 true off',
    '-2.201755 16.363229 0.349066 24.025000 0.000000 false left',
    '-2.900000 4.486348 0.000000 36.025000 -0.386787 false right',
    '0.000000 -7.002304 0.000000 48.025000 0.000000 false off',
    '0.000000 -19.002304 0.000000 60.025000 -0.303962 false right',
    '4.920380 -29.840759 -0.463648 72.025000 0.000000 false left',
    '10.000000 -40.641624 0.000000 84.025000 0.401973 false off',
    '10.000000 -52.641624 0.000000 96.025000 0.000000 false off',
    '10.000000 -64.641624 0.000000 108.025000 0.000000 false off',
    '10.000000 -76.641624 0.000000 120.025000 0.000000 false off',
    '10.000000 -88.641624 0.000000 132.025000 0.000000 false off',
    'gone',
    'gone',
    'gone',
  ],
};
