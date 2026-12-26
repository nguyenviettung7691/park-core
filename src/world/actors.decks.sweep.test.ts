import { describe, expect, it } from 'vitest';
import type { ActorDefinition, FloorProfile, Vec3Data } from '../contracts';
import { profiles } from '../vehicle/profiles';
import { car as npcCar, passDetour, waitDetour, waitOrReverseDetour } from './actor-schedules';
import { poseLearner } from './actor-schedules-test-utils';
import {
  activeActorCount, actorBoxes, actorPoses, createActorWorld, stepActors, MAX_AMBIENT_ACTIVE,
  type ActorWorldState, type LearnerState,
} from './actors';
import { orientedRectangle, polygonsOverlap } from './footprint';
import { casesNow, everyCase } from './sweep-test-utils';

const DT = 1 / 120;

function actor(id: string, path: ActorDefinition['path'], cruiseMps = 1.4): ActorDefinition {
  return {
    id, kind: 'pedestrian', halfExtentsM: [0.25, 0.9, 0.2], path, cruiseMps,
    detour: { kind: 'turn-back' },
  };
}

function run(state: ActorWorldState, input: LearnerState, steps: number): ActorWorldState {
  let current = state;
  for (let i = 0; i < steps; i += 1) current = stepActors(current, input, DT).state;
  return current;
}

const RECORDED: readonly string[] = [
  '3.8000 2.1500 -10.0000 0.0000 | 0.0000 1.9645 -9.9158 0.1244 | 4.0000 3.7250 -24.0000 0.0000 | 4.0000 9.7250 -24.0000 0.0000',
  '-1.8000 2.1500 -10.0000 0.0000 | -0.0000 0.7250 -40.0000 0.0000 | -30.0000 3.7250 -24.0000 0.0000 | -30.0000 9.7250 -24.0000 0.0000',
  '-6.0000 0.9000 -10.0000 0.0000 | -0.0000 0.7250 -40.0000 0.0000 | 8.0000 3.7250 -24.0000 0.0000 | 8.0000 9.7250 -24.0000 0.0000',
  '3.9281 2.1500 -10.0000 0.0000 | 0.0000 0.8232 -0.2210 0.0726 b | -20.0000 3.7250 -24.0000 0.0000 | -20.0000 9.7250 -24.0000 0.0000',
  '-1.8000 2.1500 -10.0000 0.0000 | 0.0000 0.7250 -25.8758 0.0000 | 12.0000 3.7250 -24.0000 0.0000 | 12.0000 9.7250 -24.0000 0.0000',
];

describe('decks above each other, and circuits', () => {
  const { sedan } = profiles;
  const HALF_BASE_M = sedan.wheelbaseM / 2;
  const HALF_HEIGHT_M = sedan.bodySizeM[1] / 2;
  const DECK_M = 2.8;
  const CRUISE_MPS = 2.78;
  const slope = Math.atan(1 / 8);
  type Timed = { actor: ActorDefinition; startS: number; periodS: number };
  const at0 = (definition: ActorDefinition, startS = 0, periodS = 100_000): Timed =>
    ({ actor: definition, startS, periodS });
  const worldOf = (...entries: Timed[]) => createActorWorld({ kind: 'ambient', entries }, 'realistic');
  const away = poseLearner(sedan, 500, 0);
  /** A learner whose body centre is 0.52 m above floorY, as the simulation has it. */
  const learnerOn = (floorY: number, x: number, z: number, yawRad = 0, speedMps = 0): LearnerState => {
    const flat = poseLearner(sedan, x, z, yawRad);
    return {
      ...flat, signedSpeedMps: speedMps,
      footprint: flat.footprint.map(([px, , pz]): Vec3Data => [px, floorY + 0.52, pz]),
    };
  };
  const planBoxes = (world: ActorWorldState) => new Map(actorBoxes(world).map((box) => [box.id,
    orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad)]));

  // A 20 x 20 m square on y = 0, a 1:8 ramp up to 2.8 m, and the same square on the deck there.
  const TWO_DECKS: ActorDefinition['path'] = [
    [0, 0], [0, -20], [20, -20], [20, 0], [0, 0],
    [-22.4, 0], [-22.4, 8], [0, 8],
    [0, 0], [0, -20], [20, -20], [20, 0], [0, 0],
  ];
  const TWO_DECKS_Y = [0, 0, 0, 0, 0, ...Array<number>(8).fill(DECK_M)];
  const FOOT_M = 80, HEAD_M = 102.4;
  /** Distance along the path to (0, 0) on the deck; the same place below is at 0. */
  const DECK_START_M = HEAD_M + 8 + 22.4 + 8;
  const heightAt = (m: number) => DECK_M * Math.min(1, Math.max(0, (m - FOOT_M) / (HEAD_M - FOOT_M)));
  const tour = (options: Parameters<typeof npcCar>[4] = {}) =>
    npcCar('car-tour', TWO_DECKS, CRUISE_MPS, waitDetour, { pathY: TWO_DECKS_Y, ...options });
  /** An actor that stands where it is for the whole test. */
  const still = (id: string, kind: 'car' | 'pedestrian', x: number, z: number, floorY: number,
    levels: 'floorY' | 'pathY' = 'floorY'): ActorDefinition => {
    const path: ActorDefinition['path'] = [[x, z], [x + 1, z]];
    if (kind === 'pedestrian') return { ...actor(id, path, 1e-6), floorY };
    return npcCar(id, path, 1e-6, waitDetour, levels === 'pathY' ? { pathY: [floorY, floorY] } : { floorY });
  };

  it('follows its path heights up the ramp, pitched atan(1/8), level again on the deck', () => {
    let world = worldOf(at0(tour()));
    let onSlope = 0, levelAbove = 0;
    for (; actorPoses(world)[0].visible; world = stepActors(world, away, DT).state) {
      const [pose] = actorPoses(world);
      const { distanceM } = world.cursors[0];
      const front = heightAt(distanceM + HALF_BASE_M), rear = heightAt(distanceM - HALF_BASE_M);
      expect(pose.positionM[1]).toBeCloseTo((front + rear) / 2 + HALF_HEIGHT_M, 9);
      expect(pose.pitchRad).toBeCloseTo(Math.atan((front - rear) / sedan.wheelbaseM), 9);
      const [box] = actorBoxes(world);
      expect(box.pitchRad ?? 0).toBe(pose.pitchRad);
      if (Math.abs(pose.pitchRad - slope) < 1e-9) onSlope += 1;
      if (distanceM > HEAD_M + HALF_BASE_M && pose.pitchRad === 0) levelAbove += 1;
    }
    expect(onSlope).toBeGreaterThan(500);
    expect(levelAbove).toBeGreaterThan(500);
  });

  it('tells the weather and cover the height it drives at', () => {
    const seen: number[] = [];
    let world = createActorWorld({ kind: 'ambient', entries: [at0(tour())] }, 'realistic',
      { speedScaleAt: (_x, _z, y) => { seen.push(y); return 1; } });
    world = run(world, away, 60 / DT);
    expect(Math.min(...seen)).toBe(0);
    expect(Math.max(...seen)).toBeCloseTo(DECK_M, 9);
  });

  it.each(['learner', 'car', 'car with pathY', 'walker'] as const)(
    'ignores a %s straight above or below it, and stops for one on its own deck', (what) => {
      const x = 10, z = -20;
      const place = (floorY: number) => {
        const input = what === 'learner' ? learnerOn(floorY, x, z, Math.PI / 2) : away;
        const others = what === 'learner' ? [] : what === 'walker' ? [at0(still('other', 'pedestrian', x, z, floorY))]
          : [at0(still('other', 'car', x, z, floorY, what === 'car' ? 'floorY' : 'pathY'))];
        let world = worldOf(...others, at0(tour()));
        const mine = others.length;
        const held: number[] = [];
        let contact = false;
        for (let i = 0; i < 130 / DT && !world.cursors[mine].finished; i += 1) {
          const result = stepActors(world, input, DT);
          world = result.state;
          contact ||= result.contactId !== null;
          if (world.cursors[mine].speedMps === 0 && !world.cursors[mine].finished) held.push(world.cursors[mine].distanceM);
        }
        return { heldAtM: held[0] ?? null, contact, finished: world.cursors[mine].finished };
      };
      // On the lower deck it stops on its first time by; on the upper it goes by below, then stops there.
      const below = place(0), above = place(DECK_M);
      expect(below).toMatchObject({ contact: false, finished: false });
      expect(below.heldAtM).toBeGreaterThan(20);
      expect(below.heldAtM).toBeLessThan(30);
      expect(above).toMatchObject({ contact: false, finished: false });
      expect(above.heldAtM! - below.heldAtM!).toBeCloseTo(DECK_START_M, 1);
      // On a deck above both it is never met.
      expect(place(2 * DECK_M)).toEqual({ heldAtM: null, contact: false, finished: true });
    });

  it('is ignored in turn by a walker and a car on the deck below', () => {
    const above = still('car-above', 'car', 0, -10, DECK_M, 'pathY');
    const walker: ActorDefinition = { ...actor('walker', [[-8, -10], [8, -10]]), floorY: 0 };
    const yielding: ActorDefinition = {
      ...actor('turner', [[-8, -10.4], [8, -10.4]]), yields: [{ kind: 'crossing' }],
      detour: { kind: 'turn-back', heldAgain: 'turn-round' },
    };
    const flat = npcCar('car-flat', [[0, 10], [0, -40]], CRUISE_MPS, waitDetour);
    for (const one of [walker, yielding, flat]) {
      let world = worldOf(at0(above), at0(one));
      const alone = worldOf(at0(one));
      let solo = alone;
      for (let i = 0; i < 25 / DT; i += 1) {
        world = stepActors(world, away, DT).state;
        solo = stepActors(solo, away, DT).state;
        expect(actorPoses(world)[1]).toEqual(actorPoses(solo)[0]);
      }
      expect(world.cursors[1].finished).toBe(true);
    }
  });

  it('touches a learner on its own deck only', () => {
    const contactAt = (floorY: number) => {
      let world = worldOf(at0(tour()));
      const contacts: number[] = [];
      for (let i = 0; i < 100 / DT; i += 1) {
        // The learner is there only while the car is on top of the place, too late to stop.
        const [x, , z] = actorPoses(world)[0].positionM;
        const result = stepActors(world, Math.hypot(x - 10, z + 20) < 0.5 ? learnerOn(floorY, 10, -20) : away, DT);
        world = result.state;
        if (result.contactId !== null) contacts.push(world.cursors[0].distanceM);
      }
      return contacts;
    };
    const below = contactAt(0), above = contactAt(DECK_M);
    expect(below.length).toBeGreaterThan(0);
    expect(Math.max(...below)).toBeLessThan(FOOT_M);
    expect(above.length).toBeGreaterThan(0);
    expect(Math.min(...above)).toBeGreaterThan(HEAD_M);
  });

  it.each([['up', TWO_DECKS, TWO_DECKS_Y, FOOT_M + 14],
    ['down', [...TWO_DECKS].reverse(), [...TWO_DECKS_Y].reverse(), 2 * DECK_START_M - 60.8 - FOOT_M - 14]] as const)(
    'stops for a learner standing on the ramp ahead, driving %s', (_name, path, pathY, learnerM) => {
      const definition = npcCar('car-ramp', path, 5.56, waitDetour, { pathY });
      let world = worldOf(at0(definition));
      const input = learnerOn(DECK_M * 14 / 22.4, -14, 0, Math.PI / 2);
      for (let i = 0; i < 60 / DT; i += 1) {
        const result = stepActors(world, input, DT);
        world = result.state;
        expect(result.contactId).toBeNull();
      }
      const { speedMps, distanceM } = world.cursors[0];
      expect(speedMps).toBe(0);
      expect(learnerM - distanceM).toBeGreaterThan(sedan.bodySizeM[2]);
      expect(learnerM - distanceM).toBeLessThan(sedan.bodySizeM[2] + 2);
      expect(Math.abs(actorPoses(world)[0].pitchRad)).toBeCloseTo(slope, 9);
      world = run(world, away, 90 / DT);
      expect(world.cursors[0].finished).toBe(true);
    });

  it('backs out along the ramp, tail first, on the floor all the way', () => {
    const definition = npcCar('car-back', TWO_DECKS, CRUISE_MPS, waitOrReverseDetour, { pathY: TWO_DECKS_Y });
    let world = worldOf(at0(definition));
    const input = learnerOn(DECK_M * 14 / 22.4, -14, 0, -Math.PI / 2); // facing down the ramp
    let reversedOnSlope = 0;
    let before = actorPoses(world)[0];
    for (let i = 0; i < 90 / DT; i += 1) {
      world = stepActors(world, input, DT).state;
      const [pose] = actorPoses(world);
      if (!pose.visible) break;
      expect(Math.abs(pose.positionM[1] - before.positionM[1])).toBeLessThan(0.01);
      expect(Math.abs(pose.pitchRad - before.pitchRad)).toBeLessThan(0.01);
      if (pose.reversing && Math.abs(pose.pitchRad - slope) < 1e-9) reversedOnSlope += 1;
      before = pose;
    }
    expect(reversedOnSlope).toBeGreaterThan(60);
  });

  it('is nose to nose with a learner in its way, not going its way on the deck above', () => {
    // Just past the learner the path is up on the next deck, and comes back right over it.
    const path: ActorDefinition['path'] = [[0, 6], [0, -5], [0.8, -5.6], [0.8, 6]];
    const definition = npcCar('car-back', path, CRUISE_MPS, waitOrReverseDetour, { pathY: [0, 0, DECK_M, DECK_M] });
    let world = worldOf(at0(definition));
    for (let i = 0; i < 20 / DT; i += 1) {
      const result = stepActors(world, learnerOn(0, 0.8, -5.6, Math.PI), DT);
      world = result.state;
      expect(result.contactId).toBeNull();
    }
    const [{ detour, finished }] = world.cursors;
    expect(detour?.reversed, 'backs out').toBe(true);
    expect(finished, 'at its start').toBe(true);
  });

  it.each([['turn-back', { kind: 'turn-back' }], ['offset', { kind: 'offset', lateralM: 1 }],
    ['pass', passDetour(3, [70, 110])]] as const)('keeps to the floor on a %s detour on the ramp', (_name, detour) => {
    const definition = npcCar('car-detour', TWO_DECKS, CRUISE_MPS, detour, { pathY: TWO_DECKS_Y });
    let world = worldOf(at0(definition));
    const input = learnerOn(DECK_M * 14 / 22.4, -14, 0, Math.PI / 2);
    let onDetour = 0;
    for (let i = 0; i < 60 / DT; i += 1) {
      world = stepActors(world, input, DT).state;
      const { detour: taken } = world.cursors[0];
      const [{ positionM: [x, y, z], pitchRad, visible }] = actorPoses(world);
      if (taken === null || !visible || x > -2 || x < -20 || Math.abs(z) > 3.5) continue;
      onDetour += 1;
      expect(y - HALF_HEIGHT_M).toBeCloseTo(-x / 8, 1);
      expect(Math.abs(pitchRad)).toBeCloseTo(slope, 1);
    }
    expect(onDetour).toBeGreaterThan(60);
  });

  it('gives way at a stretch on its own deck only', () => {
    // The stretch is on the upper deck, x = 6 to 14 on the square's far side.
    const stretch = [DECK_START_M + 26, DECK_START_M + 34] as const;
    const heldBy = (other: ActorDefinition | null, input: LearnerState, currentOnly = false) => {
      const giver = tour({ giveWayM: stretch, giveWayCurrentOnly: currentOnly, giveWayToLearner: true });
      let world = worldOf(...(other ? [at0(other)] : []), at0(giver));
      const mine = other ? 1 : 0;
      for (let i = 0; i < 100 / DT; i += 1) world = stepActors(world, input, DT).state;
      const { speedMps, distanceM } = world.cursors[mine];
      return speedMps === 0 && distanceM < stretch[0] && distanceM > stretch[0] - 2;
    };
    for (const currentOnly of [false, true]) {
      for (const levels of ['floorY', 'pathY'] as const) {
        expect(heldBy(still('other', 'car', 12, -20, 0, levels), away, currentOnly)).toBe(false);
        expect(heldBy(still('other', 'car', 12, -20, DECK_M, levels), away, currentOnly)).toBe(true);
      }
    }
    // The learner's box is clear of the car's look ahead: only the stretch holds it.
    expect(heldBy(null, learnerOn(DECK_M, 12.5, -20, Math.PI / 2))).toBe(true);
    expect(heldBy(null, learnerOn(2 * DECK_M, 12.5, -20, Math.PI / 2))).toBe(false);
  });

  it('counts a learner driving on along a route on its own deck, not under it', () => {
    const stretch = [DECK_START_M + 26, DECK_START_M + 34] as const;
    // It comes up the other way round the corner at (20, -20): only the route turns it into the stretch.
    const route = (floorY: number) => npcCar('car-route', [[20, 20], [20, -20], [-20, -20]], CRUISE_MPS, waitDetour,
      { pathY: [floorY, floorY, floorY] });
    const held = (floorY: number, routeY: number) => {
      let world = worldOf(at0(tour({ giveWayM: stretch, giveWayToLearner: true })), at0(route(routeY), 90_000));
      let least = Infinity;
      for (let i = 0; i < 100 / DT; i += 1) {
        world = stepActors(world, learnerOn(floorY, 20, -8, 0, 5), DT).state;
        const { distanceM, speedMps } = world.cursors[0];
        if (distanceM > stretch[0] - 3 && distanceM < stretch[0]) least = Math.min(least, speedMps);
      }
      return least === 0;
    };
    expect(held(DECK_M, DECK_M)).toBe(true);
    expect(held(2 * DECK_M, 2 * DECK_M)).toBe(false);
    // The route turns off on another deck: here the learner would go straight on, past the stretch.
    expect(held(DECK_M, 2 * DECK_M)).toBe(false);
  });

  it('moves the actors of two decks, whatever they do there, as if the other deck were not there', () => {
    let seed = 7;
    const step = 2 * DT;
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    // One lane driven by a car that passes a stopped learner, crossed by a car and by a walker that turns round.
    const deckOf = (floorY: number): Timed[] => {
      const shift = () => (random() - 0.5) * 4;
      const start = () => random() * 6;
      const crossZ = -20 + shift(), walkZ = -12 + shift();
      const pass = npcCar(`car-pass-${floorY}`, [[0, 10], [0, -50]], CRUISE_MPS, passDetour(3, [2, 58]),
        { pathY: [floorY, floorY] });
      const cross = npcCar(`car-cross-${floorY}`, [[-20, crossZ], [25, crossZ]], 1 + random() * 2, waitDetour,
        { pathY: [floorY, floorY], giveWayM: [15, 25] });
      const walker: ActorDefinition = {
        ...actor(`walker-${floorY}`, [[-8, walkZ], [4, walkZ], [4, walkZ - 6]]), floorY, yields: [{ kind: 'crossing' }],
        detour: { kind: 'turn-back', heldAgain: 'turn-round' },
      };
      return [at0(pass, start(), 30), at0(random() < 0.5 ? cross : walker, start(), 24)];
    };
    const line = (world: ActorWorldState, k: number) => {
      const { distanceM, speedMps, stepAside, finished, detour } = world.cursors[k];
      return `${distanceM} ${speedMps} ${stepAside} ${finished} ${detour === null}`;
    };
    let passes = 0;
    for (let round = 0; round < (everyCase ? 12 : 4); round += 1) {
      const lower = deckOf(0), upper = deckOf(DECK_M);
      const learnerZ = -8 - random() * 16, floorY = round % 2 === 0 ? 0 : DECK_M;
      const input = learnerOn(floorY, (random() - 0.5) * 2, learnerZ, (random() - 0.5) * 0.4);
      let both = worldOf(...lower, ...upper), low = worldOf(...lower), high = worldOf(...upper);
      for (let i = 0; i < 40 / step; i += 1) {
        const now = i * step > 5 && i * step < 32 ? input : away;
        both = stepActors(both, now, step).state;
        low = stepActors(low, now, step).state;
        high = stepActors(high, now, step).state;
        const seen = [0, 1, 2, 3].map((k) => line(both, k));
        const wanted = [line(low, 0), line(low, 1), line(high, 0), line(high, 1)];
        if (seen.join() !== wanted.join()) expect(seen, `round ${round}, ${(i * step).toFixed(2)} s`).toEqual(wanted);
        if (both.cursors[0].stepAside || both.cursors[2].stepAside) passes += 1;
      }
    }
    expect(passes).toBeGreaterThan(everyCase ? 300 : 50);
  });

  it.each(['car', 'learner'] as const)(
    'gives way to a %s that passes under it first and then climbs into its stretch', (what) => {
      // Were it on the deck it would come up to the giver's own box first, and not count: it would queue.
      const under: ActorDefinition['path'] = [[4, 0], [0, 0], [-10, 0], [-10, -12], [20, -12]];
      const climbing = npcCar('car-climbing', under, 5.56, waitDetour,
        { pathY: [0, 0, DECK_M, DECK_M, DECK_M], model: 'sedan' });
      const giver = npcCar('car-giver', [[0, 1], [0, -40]], CRUISE_MPS, waitDetour,
        { pathY: [DECK_M, DECK_M], giveWayM: [2.5, 18], giveWayToLearner: true });
      let world = worldOf(at0(climbing, what === 'car' ? 0 : 1000), at0(giver));
      const input = what === 'car' ? away : learnerOn(0, 0, 0, Math.PI / 2, 5.56);
      world = run(world, input, 2 / DT);
      expect(world.cursors[1].speedMps).toBe(0);
      expect(world.cursors[1].distanceM).toBeLessThan(2.5);
    });

  it('lets a walker step round a learner beneath a car that stands on the deck above', () => {
    const walker: ActorDefinition = {
      ...actor('walker', [[-6, 0], [30, 0]]), floorY: 0, yields: [{ kind: 'crossing' }],
      detour: { kind: 'turn-back', heldAgain: 'turn-round' },
    };
    const input = learnerOn(0, 3, 0);
    const waiting = run(worldOf(at0(walker)), input, 8 / DT);
    expect(waiting.cursors[0].speedMps).toBe(0);
    // Clear of the walker's box as it stands, in the way of it turned aside.
    const { halfExtentsM: [halfWidthM] } = still('car', 'car', 0, 0, 0);
    const x = actorPoses(waiting)[0].positionM[0] + 0.23 + halfWidthM;
    const above = npcCar('car-above', [[x, 0], [x, -1]], 1e-6, waitDetour, { pathY: [DECK_M, DECK_M] });
    const roundIt = (...others: Timed[]) => {
      const world = run(worldOf(at0(walker), ...others), input, 16 / DT);
      return { stepAside: world.cursors[0].stepAside, at: actorPoses(world)[0].positionM };
    };
    expect(roundIt().stepAside).toBe(true);
    expect(roundIt(at0(above))).toEqual(roundIt());
  });

  it('starts while another car or the learner is on the deck above its start, not on its own', () => {
    const area = { centerM: [30, 0, 0], halfWidthM: 4, halfLengthM: 4, headingRad: 0 } as const;
    const started = (input: LearnerState, ...others: ActorDefinition[]) => {
      const world = createActorWorld({
        kind: 'ambient', entries: [...others.map((one) => at0(one)), { ...at0(tour(), 1), startClearOf: area }],
      }, 'realistic');
      return actorPoses(run(world, input, 2 / DT)).at(-1)!.visible;
    };
    for (const [x, z] of [[0, 0], [30, 0]] as const) {
      expect(started(learnerOn(0, x, z))).toBe(false);
      expect(started(learnerOn(DECK_M, x, z))).toBe(true);
    }
    expect(started(away, still('other', 'car', 0, 0, 0))).toBe(false);
    expect(started(away, still('other', 'car', 0, 0, DECK_M))).toBe(true);
  });

  /** The 20 x 20 m square with 5 m corners, from the middle of its west side or shiftM further on. */
  const roundSquare = (shiftM = 0): [number, number][] => {
    const corners: [number, number, number][] = [[5, -15, Math.PI], [15, -15, Math.PI * 1.5], [15, -5, 0], [5, -5, Math.PI / 2]];
    const points: [number, number][] = [[0, -10 - shiftM]];
    for (const [cx, cz, from] of corners) {
      for (let k = 0; k <= 9; k += 1) {
        const angle = from + (Math.PI / 2) * (k / 9);
        points.push([cx + 5 * Math.cos(angle), cz + 5 * Math.sin(angle)]);
      }
    }
    return [...points, [0, -10 - shiftM]];
  };
  const lengthOf = (path: ActorDefinition['path']) => path.slice(1).reduce((sum, [x, z], i) =>
    sum + Math.hypot(x - path[i][0], z - path[i][1]), 0);
  const lapsOf = <T,>(points: readonly T[], laps: number): T[] =>
    [points[0], ...Array.from({ length: laps }, () => points.slice(1)).flat()];
  const LOOP = roundSquare();
  const LOOP_M = lengthOf(LOOP);
  /** Lowest at the seam, 1 m up on the far side: a height that would jump if the seam were wrong. */
  const LOOP_Y = LOOP.map(([x]) => x / 20);

  it('laps a circuit 5 times without a jump in position, yaw or height, and keeps giving way each lap', () => {
    const stretch = [20, 32] as const; // round the far corner, where the crossing cars pass
    const circuit = npcCar('car-loop', LOOP, CRUISE_MPS, waitDetour,
      { pathY: LOOP_Y, circuit: true, giveWayM: stretch });
    // Slow traffic across the stretch, one after another.
    const crossing = npcCar('car-cross', [[24, -24], [12, -12]], 1, waitDetour);
    let world = worldOf({ ...at0(circuit, 77), periodS: 5 }, at0(crossing, 0, 11));
    let before = actorPoses(world)[0];
    let laps = 0, travelledM = 0;
    const heldOnLap = new Set<number>();
    for (let i = 0; laps < 5; i += 1) {
      if (i > 400 / DT) expect.fail(`only ${laps} laps`);
      const fromM = world.cursors[0].distanceM;
      world = stepActors(world, away, DT).state;
      const [pose] = actorPoses(world);
      const { distanceM, speedMps } = world.cursors[0];
      const stepM = Math.hypot(pose.positionM[0] - before.positionM[0], pose.positionM[2] - before.positionM[2]);
      // Plain comparisons: an expect for each of them takes most of the test's time.
      const smooth = stepM < CRUISE_MPS * DT + 1e-6
        && Math.abs(pose.strideM - before.strideM - speedMps * DT) < 5e-10
        && Math.abs(Math.sin(pose.yawRad - before.yawRad)) < Math.sin(Math.PI / 18) + 1e-9
        && Math.abs(pose.positionM[1] - before.positionM[1]) < 0.003
        && Math.abs(pose.pitchRad - before.pitchRad) < 0.02
        && pose.visible;
      if (!smooth) expect({ pose, speedMps }, `a jump on lap ${laps} at ${distanceM} m`).toEqual({ pose: before, speedMps });
      if (distanceM < fromM) laps += 1;
      if (speedMps === 0 && distanceM > stretch[0] - 2 && distanceM < stretch[0]) heldOnLap.add(laps);
      const boxes = planBoxes(world);
      if (boxes.has('car-cross')) expect(polygonsOverlap(boxes.get('car-loop')!, boxes.get('car-cross')!)).toBe(false);
      travelledM += stepM;
      before = pose;
    }
    expect(travelledM).toBeGreaterThan(4.9 * LOOP_M);
    expect([...heldOnLap]).toEqual([0, 1, 2, 3, 4]);
  });

  it.each(casesNow([
    ['nothing in its way', () => away, []],
    ['a learner standing just past the seam',
      (t: number) => (t > 20 && t < 45 ? learnerOn(0, 0, -16.6) : away), []],
    ['a learner standing across the seam',
      (t: number) => (t > 20 && t < 45 ? learnerOn(0, 0.4, -10, 0.3) : away), []],
    ['a car crossing just past the seam that gives way to it', () => away,
      [at0(npcCar('car-cross', [[-20, -14], [-12, -14], [14, -14]], CRUISE_MPS, waitDetour, { giveWayM: [15, 25] }), 17)]],
    ['a car standing in a stretch across the seam', () => away,
      [at0(npcCar('car-cross', [[-12, -10.5], [-1, -10.5], [12, -10.5]], 0.6, waitDetour), 1)]],
    ['a car crossing a stretch just past the seam', () => away,
      [at0(npcCar('car-cross', [[-12, -17], [-1, -17], [12, -17]], 0.6, waitDetour), 6)]],
    ['walkers with no eye for cars crossing past the seam', () => away,
      [0, 4.5].map((startS) => at0(actor(`walker-${startS}`, [[-6, -14.5], [6, -14.5]]), 16 + startS, 9))],
    ['a walker crossing just past the seam', () => away,
      [at0({ ...actor('walker', [[-6, -13], [6, -13]]), yields: [{ kind: 'crossing' }] }, 21.5, 9)]],
  ] as const, (_, i) => i % 3 === 1))('drives over its seam as along an endless road, with %s', (name, input, others) => {
    const LAPS = 6;
    // Both orders: projections count for the later entry. And a stretch of each kind, over the seam or
    // beginning so soon past it that the car must brake for it before the seam.
    for (const [first, fromM] of [[true, -4], [false, -4], [true, 0.5]] as const) {
      const lap0 = fromM < 0 ? 1 : 0;
      const stretchAt = (lap: number) => [lap * LOOP_M + fromM, lap * LOOP_M + fromM + 8] as const;
      // Of two cars that share a pinch only one gives way in full.
      const currentOnly = first || others.some(({ actor: { giveWayM } }) => giveWayM !== undefined);
      const options = { giveWayM: stretchAt(lap0), giveWayCurrentOnly: currentOnly };
      const circuit = npcCar('car-loop', LOOP, CRUISE_MPS, waitDetour, { pathY: LOOP_Y, circuit: true, ...options });
      const road = npcCar('car-loop', lapsOf(LOOP, LAPS), CRUISE_MPS, waitDetour, {
        pathY: lapsOf(LOOP_Y, LAPS), ...options,
        furtherGiveWays: Array.from({ length: LAPS - 2 }, (_, k) =>
          ({ stretchM: stretchAt(k + lap0 + 1), currentOnly })),
      });
      const stopped = new Set<string>();
      const build = (one: ActorDefinition) => worldOf(...(first ? [at0(one), ...others] : [...others, at0(one)]));
      const mine = first ? 0 : others.length;
      let looped = build(circuit), endless = build(road);
      for (let i = 0; i < 75 / DT; i += 1) {
        const learnerNow = input(i * DT);
        const a = stepActors(looped, learnerNow, DT), b = stepActors(endless, learnerNow, DT);
        looped = a.state;
        endless = b.state;
        const seen = actorPoses(looped), wanted = actorPoses(endless);
        // Plain comparisons: an expect for each of them takes most of the test's time.
        const same = a.contactId === b.contactId && a.nearMissIds.join() === b.nearMissIds.join()
          && seen.every((pose, k) => {
            const want = wanted[k];
            if (pose.visible && looped.cursors[k].speedMps === 0) stopped.add(pose.id);
            return pose.visible === want.visible && pose.braking === want.braking
              && Math.hypot(...pose.positionM.map((v, axis) => v - want.positionM[axis])) < 1e-6
              && Math.abs(pose.strideM - want.strideM) < 1e-6
              // At a vertex the two may be a rounding error to either side of it.
              && Math.abs(Math.sin(pose.yawRad - want.yawRad)) < 0.18
              // The endless road has no bend, and no slope, before its start.
              && (k === mine && endless.cursors[mine].distanceM < LOOP_M / 2
                || (Math.abs(pose.pitchRad - want.pitchRad) < 1e-6 && Math.abs(pose.steerRad - want.steerRad) < 1e-6
                  && pose.indicator === want.indicator));
          });
        if (!same) {
          expect({ at: i * DT, contactId: a.contactId, near: a.nearMissIds, poses: seen })
            .toEqual({ at: i * DT, contactId: b.contactId, near: b.nearMissIds, poses: wanted });
          expect.fail(`differs at ${i * DT} s`);
        }
      }
      expect(endless.cursors[mine].distanceM).toBeGreaterThan(1.5 * LOOP_M);
      expect(stopped.size > 0, 'someone had to stop').toBe(name !== 'nothing in its way');
    }
  });

  it('slows, steers and signals for a corner that lies on its seam as on an endless road', () => {
    const from = 14; // a point inside the second corner
    const loop = [...LOOP.slice(from), ...LOOP.slice(1, from + 1)];
    let looped = worldOf(at0(npcCar('car', loop, 8, waitDetour, { circuit: true })));
    let endless = worldOf(at0(npcCar('car', lapsOf(loop, 7), 8, waitDetour)));
    let slowest = Infinity, steepest = 0;
    for (let i = 0; i < 60 / DT; i += 1) {
      looped = stepActors(looped, away, DT).state;
      endless = stepActors(endless, away, DT).state;
      if (endless.cursors[0].distanceM < LOOP_M / 2) continue;
      const [seen] = actorPoses(looped), [wanted] = actorPoses(endless);
      // The endless road began in mid-corner, where the circuit was already slowed: it runs a little ahead.
      const lagM = wanted.strideM - seen.strideM;
      expect(Math.abs(lagM)).toBeLessThan(1);
      const { distanceM, speedMps } = looped.cursors[0];
      if (distanceM > 3 && distanceM < LOOP_M - 3) continue;
      slowest = Math.min(slowest, speedMps);
      steepest = Math.max(steepest, Math.abs(seen.steerRad));
      expect(Math.abs(speedMps - endless.cursors[0].speedMps)).toBeLessThan(0.3);
      expect(Math.abs(seen.steerRad - wanted.steerRad)).toBeLessThan(0.1);
      expect(seen.indicator).toBe('right');
    }
    expect(slowest).toBeLessThan(3.5);
    expect(steepest).toBeGreaterThan(0.4);
  });

  it('waits for a learner in a long stretch over its seam, round the corner from both its ends', () => {
    const stretch = [LOOP_M - 4, LOOP_M + 40] as const;
    let world = worldOf(at0(npcCar('car-loop', LOOP, CRUISE_MPS, waitDetour,
      { circuit: true, giveWayM: stretch, giveWayToLearner: true })));
    // The car starts inside the stretch and has long passed the place when the learner comes to it.
    world = run(world, away, 18 / DT);
    world = run(world, learnerOn(0, 10, -20, Math.PI / 2), 60 / DT);
    const { speedMps, distanceM } = world.cursors[0];
    expect(speedMps).toBe(0);
    expect(distanceM).toBeGreaterThan(stretch[0] - 2);
    expect(distanceM).toBeLessThan(stretch[0]);
  });

  it('lets a car across its seam queue behind the one that gives way there', () => {
    // The giver's stretch lies ahead of it; the circuit car would reach the stretch in time, but only
    // through the giver, which stands with the seam behind it.
    const giver = npcCar('car-giver', [[0, -13], [0, -40]], CRUISE_MPS, waitDetour, { giveWayM: [3.5, 14] });
    const circuit = npcCar('car-loop', LOOP, CRUISE_MPS, waitDetour, { circuit: true });
    let world = worldOf(at0(circuit), at0(giver, 20));
    world = run(world, away, 45 / DT);
    expect(world.cursors[1].activeSinceS).not.toBeNull();
    expect(world.cursors[1].finished).toBe(true);
  });

  it('is on the road at time 0 and counts towards MAX_AMBIENT_ACTIVE', () => {
    const circuit = npcCar('car-loop', LOOP, CRUISE_MPS, waitDetour, { circuit: true });
    const others = Array.from({ length: MAX_AMBIENT_ACTIVE }, (_, i) =>
      at0(npcCar(`car-${i}`, [[40 + 10 * i, 0], [40 + 10 * i, -400]], 1, waitDetour)));
    // Last in the list, with a start that would never come.
    let world = worldOf(...others, { actor: circuit, startS: 1e6, periodS: 1 });
    expect(actorPoses(world).map(({ visible }) => visible)).toEqual([true, true, true, true, false, true]);
    expect(activeActorCount(world)).toBe(MAX_AMBIENT_ACTIVE);
    world = run(world, away, 60 / DT);
    expect(activeActorCount(world)).toBe(MAX_AMBIENT_ACTIVE);
    expect(world.cursors.at(-1)).toMatchObject({ finished: false, cycle: 0, activeSinceS: 0 });
  });

  it('refuses paths with heights and circuits that cannot work', () => {
    const line: ActorDefinition['path'] = [[0, 0], [0, -20]];
    const make = (definition: ActorDefinition) => () => worldOf(at0(definition));
    const heights = { pathY: [0, 1] } as const;
    const wrong: readonly [RegExp, ActorDefinition][] = [
      [/one height per path point/, npcCar('car', line, 2, waitDetour, { pathY: [0] })],
      ...[NaN, Infinity].map((y) =>
        [/finite/, npcCar('car', line, 2, waitDetour, { pathY: [0, y] })] as [RegExp, ActorDefinition]),
      [/two heights at one place/,
        npcCar('car', [[0, 0], [0, -20], [0, -20], [0, -40]], 2, waitDetour, { pathY: [0, 0, 2.8, 2.8] })],
      [/not with floorY or floor/, npcCar('car', line, 2, waitDetour, { ...heights, floorY: 0 })],
      [/not with floorY or floor/, npcCar('car', line, 2, waitDetour, { ...heights, floor: [] })],
      [/cars only/, { ...actor('walker', line), ...heights }],
      [/cars only/, { ...actor('walker', LOOP), circuit: true }],
      [/closed/, npcCar('car', line, 2, waitDetour, { circuit: true })],
      [/closed/, npcCar('car', LOOP, 2, waitDetour, { circuit: true, pathY: LOOP.map((_, i) => i / 100) })],
      [/'wait' without headOn/, npcCar('car', LOOP, 2, waitOrReverseDetour, { circuit: true })],
      [/'wait' without headOn/, npcCar('car', LOOP, 2, { kind: 'turn-back' }, { circuit: true })],
      [/stretch/, npcCar('car', LOOP, 2, waitDetour, { circuit: true, giveWayM: [LOOP_M - 4, 4] })],
      [/stretch/, npcCar('car', LOOP, 2, waitDetour, { circuit: true, giveWayM: [LOOP_M + 1, LOOP_M + 4] })],
    ];
    for (const [message, definition] of wrong) expect(make(definition), String(message)).toThrow(message);
    expect(() => createActorWorld({ kind: 'lesson', entries: [{
      actor: npcCar('car', LOOP, 2, waitDetour, { circuit: true }), trigger: 'moving-off', delayS: 0,
      checkMoment: 'moving-off', side: 'left',
    }] }, 'coach')).toThrow(/free drive/);
  });

  it('leaves actors without pathY or circuit as before', () => {
    // Recorded with the engine as it was before paths had heights (1069c71).
    const RAMP: FloorProfile = [{ x: [-4, 4], z: [-24, 0], y: [3, 0] }];
    const entries = [
      at0({ ...actor('walker', [[-6, -10], [6, -10]]), yields: [{ kind: 'crossing' }], floor: RAMP }, 1, 12),
      at0(npcCar('car-ramp', [[0, 12], [0, -40]], 5.56, waitDetour, { floor: RAMP, giveWayM: [30, 44] }), 0, 20),
      at0(npcCar('car-cross', [[-20, -24], [-6, -24], [30, -24]], 4, waitDetour, { floorY: 3 }), 2, 15),
      at0(npcCar('car-deck', [[-20, -24], [30, -24]], 4, { kind: 'offset', lateralM: 1 }, { floorY: 9 }), 2, 15),
    ];
    let world = createActorWorld({ kind: 'ambient', entries }, 'realistic');
    const seen: string[] = [];
    for (let i = 1; i <= 40 / DT; i += 1) {
      const t = i * DT;
      const z = 8 - Math.min(14, Math.max(0, t - 22) * 1.5);
      const input = t < 14 || t > 34 ? away : { ...learnerOn(0, 0.4, z), signedSpeedMps: z > -6 && t > 22 ? 1.5 : 0 };
      world = stepActors(world, input, DT).state;
      if (i % (8 / DT) === 0) {
        seen.push(actorPoses(world).map(({ positionM: [px, py, pz], pitchRad, braking, visible }) =>
          `${visible ? '' : '-'}${[px, py, pz, pitchRad].map((v) => v.toFixed(4)).join(' ')}${braking ? ' b' : ''}`).join(' | '));
      }
    }
    expect(seen).toEqual(RECORDED);
  });
});
