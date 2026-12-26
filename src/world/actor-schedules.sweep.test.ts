import { describe, expect, it } from 'vitest';
import type { EnvironmentId, LessonActorEntry, OrientedRegion, VehicleProfile } from '../contracts';
import { scenarios } from '../lessons/scenarios';
import { profiles } from '../vehicle/profiles';
import { rotate, vehicleFootprint } from '../vehicle/geometry';
import {
  ambientSchedules, car, NPC_CAR_HALF_EXTENTS_M, NPC_MIRROR_HOUSING_PAD_M, pathDistanceBetweenX,
  pedestrian, npcCarModels, scheduleForMode, turnBackDetour,
} from './actor-schedules';
import {
  activeActorCount, actorBoxes, actorPoses, createActorWorld, stepActors, BLOCKED_WAIT_S,
  GIVE_WAY_MAX_S, HELD_BY_LEARNER_MAX_S, type LearnerState,
} from './actors';
import { collidersForEnvironment, collidersForScenario } from './colliders';
import { orientedRectangle, polygonsOverlap } from './footprint';
import { colliderPolygon, verticalExtent } from './maps/layout-test-utils';
import {
  DT, CAR_WHEEL_HALF_WIDTH_M, CAR_WHEEL_HALF_LENGTH_M, DETOUR_MIN_TRANSITION_M, DETOUR_MAX_YAW_RAD,
  stages, vehicles, spawnPose, parked, simulate, lessonWorld, boxPolygon, poseLearner,
} from './actor-schedules-test-utils';
import { casesNow, everyCase } from './sweep-test-utils';

describe('actor schedules', () => {
  it('ids are unique and prefixed by kind', () => {
    const all = [
      ...stages.flatMap((stageId) => scenarios[stageId].actors.map(({ actor }) => actor)),
      ...Object.values(ambientSchedules).flatMap((entries) => entries.map(({ actor }) => actor)),
    ];
    const ids = all.map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const actor of all) {
      expect(actor.id.startsWith(actor.kind === 'car' ? 'car-' : 'ped-')).toBe(true);
    }
  });

  it('every lesson stage has 1-2 entries', () => {
    for (const stageId of stages) {
      const count = scenarios[stageId].actors.length;
      expect(count, `stage ${stageId}`).toBeGreaterThanOrEqual(1);
      expect(count, `stage ${stageId}`).toBeLessThanOrEqual(2);
    }
  });

  it('uses coach rules on the easy tier and realistic otherwise', () => {
    expect(scheduleForMode({ kind: 'lesson', scenario: scenarios[4] }).rules).toBe('coach');
    expect(scheduleForMode({ kind: 'lesson', scenario: scenarios[6] }).rules).toBe('realistic');
    expect(scheduleForMode({ kind: 'sandbox', environmentId: 'garage' }).rules)
      .toBe('realistic');
  });

  for (const profile of vehicles) {
    describe(`vehicle ${profile.id}`, () => {
      it('no more than 2 lesson actors active at once', () => {
        for (const stageId of stages) {
          let peak = 0;
          simulate(lessonWorld(stageId), profile, stageId, 20, (state) => {
            peak = Math.max(peak, activeActorCount(state));
          });
          expect(peak, `stage ${stageId}`).toBeLessThanOrEqual(2);
          expect(peak, `stage ${stageId}`).toBeGreaterThanOrEqual(1);
        }
      });

      it('actors never overlap each other', () => {
        for (const stageId of stages) {
          simulate(lessonWorld(stageId), profile, stageId, 20, (state) => {
            const boxes = actorBoxes(state);
            for (let a = 0; a < boxes.length; a += 1) {
              for (let b = a + 1; b < boxes.length; b += 1) {
                expect(polygonsOverlap(boxPolygon(boxes[a]), boxPolygon(boxes[b])),
                  `stage ${stageId} ${boxes[a].id}/${boxes[b].id}`).toBe(false);
              }
            }
          });
        }
      });

      it('unobstructed lesson actors finish within 15 s of their trigger', () => {
        for (const stageId of stages) {
          let lastActiveS = 0;
          let contact: string | null = null;
          let timeS = 0;
          simulate(lessonWorld(stageId), profile, stageId, 20, (state, contactId) => {
            timeS += DT;
            if (activeActorCount(state) > 0) lastActiveS = timeS;
            contact ??= contactId;
          });
          expect(lastActiveS, `stage ${stageId}`).toBeLessThanOrEqual(15);
          expect(contact, `stage ${stageId}`).toBeNull();
        }
      });

      it('the actor is in its check region at the check moment', () => {
        for (const stageId of stages) {
          const scenario = scenarios[stageId];
          const pose = spawnPose(profile, stageId);
          const eyeLocal = profile.driverEyeLocalM;
          const f = profile.frontWeightFraction, L = profile.wheelbaseM;
          const rearLocalZ = f * L + profile.rearOverhangM;
          scenario.actors.forEach((entry: LessonActorEntry, index) => {
            const checkS = entry.delayS + 1;
            const world = simulate(lessonWorld(stageId), profile, stageId, checkS, () => {});
            const actorPose = actorPoses(world)[index];
            expect(actorPose.visible, `${entry.actor.id} visible`).toBe(true);
            // Learner frame: x right, z backward (vehicle forward is -z).
            const inverse = [0, -pose.rotation[1], 0, pose.rotation[3]] as const;
            const local = rotate(inverse, [
              actorPose.positionM[0] - pose.positionM[0], 0,
              actorPose.positionM[2] - pose.positionM[2],
            ]);
            const label = `stage ${stageId} ${entry.actor.id} local ${local[0].toFixed(2)},${local[2].toFixed(2)}`;
            if (entry.side === 'left') {
              expect(local[0], label).toBeLessThan(-1.0);
              expect(local[2], label).toBeGreaterThan(eyeLocal[2]);
            } else if (entry.side === 'right') {
              expect(local[0], label).toBeGreaterThan(1.0);
              expect(local[2], label).toBeGreaterThan(eyeLocal[2]);
            } else {
              expect(local[2], label).toBeGreaterThan(rearLocalZ);
              expect(local[2] - rearLocalZ, label).toBeLessThanOrEqual(15);
            }
          });
        }
      });
    });
  }

  it('paths start and end outside the driving bounds or behind static colliders', () => {
    for (const stageId of stages) {
      const scenario = scenarios[stageId];
      const bounds = orientedRectangle(scenario.drivingBounds.centerM,
        scenario.drivingBounds.halfWidthM, scenario.drivingBounds.halfLengthM,
        scenario.drivingBounds.headingRad);
      const statics = collidersForEnvironment(scenario.environmentId)
        .filter(({ kind }) => kind === 'obstacle');
      for (const { actor } of scenario.actors) {
        const [sx0, sz0] = actor.path[0];
        const [sx1, sz1] = actor.path[1];
        const start = orientedRectangle([sx0, 0, sz0], actor.halfExtentsM[0],
          actor.halfExtentsM[2], Math.atan2(0 - (sx1 - sx0), 0 - (sz1 - sz0)));
        // End box: place along the final segment.
        const [x0, z0] = actor.path[actor.path.length - 2];
        const [x1, z1] = actor.path[actor.path.length - 1];
        const yawRad = Math.atan2(0 - (x1 - x0), 0 - (z1 - z0));
        const end = orientedRectangle([x1, 0, z1], actor.halfExtentsM[0],
          actor.halfExtentsM[2], yawRad);
        for (const [label, polygon] of [['start', start], ['end', end]] as const) {
          const hidden = !polygonsOverlap(polygon, bounds)
            || statics.some((box) => polygonsOverlap(polygon,
              orientedRectangle(box.centerM, box.halfExtentsM[0], box.halfExtentsM[2], box.yawRad)));
          expect(hidden, `${actor.id} ${label}`).toBe(true);
        }
      }
    }
  });

  type Collider = ReturnType<typeof collidersForEnvironment>[number];
  const colliderPolygon = (collider: Collider) =>
    orientedRectangle(collider.centerM, collider.halfExtentsM[0], collider.halfExtentsM[2],
      collider.yawRad);
  /** True when the actor's body hits an obstacle or (cars: wheels only) a kerb. */
  const hitsStatic = (
    colliders: readonly Collider[],
    kind: 'pedestrian' | 'car',
    centerM: readonly [number, number, number],
    halfExtentsM: readonly [number, number, number],
    yawRad: number,
  ): string | null => {
    const body = orientedRectangle(centerM, halfExtentsM[0], halfExtentsM[2], yawRad);
    const wheels = orientedRectangle(centerM, CAR_WHEEL_HALF_WIDTH_M, CAR_WHEEL_HALF_LENGTH_M,
      yawRad);
    for (const collider of colliders) {
      if (collider.kind === 'obstacle' && polygonsOverlap(body, colliderPolygon(collider))) {
        return collider.id;
      }
      if (kind === 'car' && collider.kind === 'curb'
        && polygonsOverlap(wheels, colliderPolygon(collider))) return collider.id;
    }
    return null;
  };

  it('actors never overlap static colliders or parked lesson cars (cars also avoid kerbs)', () => {
    for (const stageId of stages) {
      const colliders = collidersForScenario(scenarios[stageId]);
      for (const profile of casesNow(vehicles, ({ id }) => id === 'sedan')) {
        simulate(lessonWorld(stageId), profile, stageId, 20, (state) => {
          const kinds = new Map(scenarios[stageId].actors.map(({ actor }) => [actor.id, actor.kind]));
          for (const box of actorBoxes(state)) {
            expect(hitsStatic(colliders, kinds.get(box.id)!, box.centerM, box.halfExtentsM,
              box.yawRad), `stage ${stageId}/${profile.id} ${box.id}`).toBeNull();
          }
        });
      }
    }
  });

  it('detour paths never overlap static colliders (cars also avoid kerbs)', () => {
    const yawOf = (from: readonly [number, number], to: readonly [number, number]) =>
      Math.atan2(0 - (to[0] - from[0]), 0 - (to[1] - from[1]));
    const entries = [
      ...stages.flatMap((stageId) => scenarios[stageId].actors.map((entry) => ({
        actor: entry.actor, environmentId: scenarios[stageId].environmentId,
        colliders: collidersForScenario(scenarios[stageId]),
        bounds: scenarios[stageId].drivingBounds as OrientedRegion | null,
      }))),
      ...(['garage', 'roadside'] as const).flatMap((environmentId) =>
        ambientSchedules[environmentId].map(({ actor }) => ({
          actor, environmentId, colliders: collidersForEnvironment(environmentId), bounds: null,
        }))),
    ];
    for (const { actor, colliders, bounds } of entries) {
      const check = (centre: readonly [number, number], yawRad: number, label: string) => {
        expect(hitsStatic(colliders, actor.kind, [centre[0], 0, centre[1]], actor.halfExtentsM,
          yawRad), `${actor.id} ${label}`).toBeNull();
      };
      if (actor.detour.kind === 'turn-back') {
        // The reversed path covers the same ground as the scheduled path (the actor's box is symmetric).
        for (let i = 1; i < actor.path.length; i += 1) {
          const yaw = yawOf(actor.path[i - 1], actor.path[i]);
          for (let t = 0; t <= 1; t += 0.05) {
            check([actor.path[i - 1][0] + (actor.path[i][0] - actor.path[i - 1][0]) * t,
              actor.path[i - 1][1] + (actor.path[i][1] - actor.path[i - 1][1]) * t], yaw, 'turn-back');
          }
        }
        continue;
      }
      if (actor.detour.kind !== 'offset') continue; // 'wait' and 'pass' cars stay on the route here
      // Offset detour: blocked at any distance d, it moves to the left of travel (lateralM),
      // joining the shifted path after a max(2, |lateral| / tan 20 deg) transition (as in actors.ts).
      const [[x0, z0], [x1, z1]] = [actor.path[0], actor.path[actor.path.length - 1]];
      const length = Math.hypot(x1 - x0, z1 - z0);
      const yaw = yawOf([x0, z0], [x1, z1]);
      const dir = [(x1 - x0) / length, (z1 - z0) / length] as const;
      const left = [dir[1], -dir[0]] as const;
      const lateral = actor.detour.lateralM;
      const at = (d: number, side: number): [number, number] =>
        [x0 + dir[0] * d + left[0] * side, z0 + dir[1] * d + left[1] * side];
      // Only a learner blocks a lesson car, and leaving the driving bounds ends the attempt, so no
      // detour starts once the car's centre is past them.
      const lastBlockM = bounds === null ? length : Math.max(...orientedRectangle(
        bounds.centerM, bounds.halfWidthM, bounds.halfLengthM, bounds.headingRad,
      ).map(([x, , z]) => (x - x0) * dir[0] + (z - z0) * dir[1]));
      for (let d = 0; d <= Math.min(length, lastBlockM); d += 0.5) {
        const transitionM = Math.max(DETOUR_MIN_TRANSITION_M,
          Math.abs(lateral) / Math.tan(DETOUR_MAX_YAW_RAD));
        const join = Math.min(d + transitionM, length);
        const from = at(d, 0);
        const to = at(join, lateral);
        const transitionYaw = yawOf(from, to);
        for (let t = 0; t <= 1; t += 0.05) {
          check([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t],
            transitionYaw, `offset transition from d=${d}`);
        }
        for (let e = join; e <= length; e += 0.5) check(at(e, lateral), yaw, `offset d=${e}`);
      }
    }
  });

  /** The stage 9 car against a learner stopped at `x`: how long it is held, when it is gone. */
  function stage9Car(profile: VehicleProfile, x: number) {
    let state = lessonWorld(9);
    let blockedS = 0, lastActiveS = 0, lastZ = Infinity;
    const learnerZ = scenarios[9].spawnByVehicle[profile.id].positionM[2];
    for (let step = 1; step <= 20 / DT; step += 1) {
      const result = stepActors(state, poseLearner(profile, x, learnerZ), DT);
      state = result.state;
      expect(result.contactId).toBeNull();
      const box = actorBoxes(state).find(({ id }) => id === 'car-stage5-behind');
      if (!box) continue;
      lastActiveS = step * DT;
      lastZ = box.centerM[2];
      if (state.cursors[0].speedMps === 0 && state.cursors[0].detour === null) blockedS += DT;
    }
    return { blockedS, lastActiveS, lastZ };
  }

  it('the stage 9 car passes the learner at its spawn without stopping', () => {
    for (const profile of vehicles) {
      const car = stage9Car(profile, scenarios[9].spawnByVehicle[profile.id].positionM[0]);
      expect(car.blockedS, `${profile.id} held`).toBe(0);
      expect(car.lastZ, `${profile.id} drives out ahead`).toBeLessThan(-18);
      expect(car.lastActiveS, `${profile.id} gone in time`).toBeLessThanOrEqual(15);
    }
  });

  it('the stage 9 car waits behind a learner across the lane line and never turns back', () => {
    for (const profile of vehicles) {
      const car = stage9Car(profile, -1.5);
      expect(car.blockedS, `${profile.id} yields`).toBeGreaterThan(2 * BLOCKED_WAIT_S);
      expect(car.lastZ, `${profile.id} still behind the learner`)
        .toBeGreaterThan(scenarios[9].spawnByVehicle[profile.id].positionM[2]);
      expect(car.lastActiveS, `${profile.id} gone in time`).toBeLessThanOrEqual(15);
    }
  });

});

describe('ambient walker routes', () => {
  const environmentIds = Object.keys(ambientSchedules) as EnvironmentId[];
  const walkersOf = (environmentId: EnvironmentId) => ambientSchedules[environmentId]
    .filter(({ actor }) => actor.kind === 'pedestrian').map(({ actor }) => actor);
  const carHalf = Math.max(...Object.values(NPC_CAR_HALF_EXTENTS_M).map(([x]) => x));
  const carHalfLength = Math.max(...Object.values(NPC_CAR_HALF_EXTENTS_M).map(([, , z]) => z));
  type Line = readonly (readonly [number, number])[];
  /**
   * Drivable lane centre lines beside the walkers (besides every ambient car path): a full-width
   * car centred on one of them must not touch a stepped-aside walker. Carpark aisles are on every
   * deck. Alley lanes (3.2 m) are too narrow for that and a walker's turning box: there walkers
   * step towards the wall, 0.11 m short of it (checked against the ambient car's path only).
   */
  const LANES: Readonly<Partial<Record<EnvironmentId, readonly Line[]>>> = {
    'two-way': [[[-29.5, 1.5], [29.5, 1.5]], [[-29.5, -1.5], [29.5, -1.5]]],
    park: [[[-29.5, 1.25], [29.5, 1.25]], [[-29.5, -1.25], [29.5, -1.25]]],
    carpark: [[[-5.9, -19.5], [-5.9, 19.5]], [[9.7, -19.5], [9.7, 19.5]],
      [[-15.45, -19.5], [9.7, -19.5]], [[-15.45, 19.5], [9.7, 19.5]]],
  };
  /** Every straight stretch of every lane as the rectangle a full-width car sweeps along it. */
  const laneSweeps = (environmentId: EnvironmentId) => [
    ...(LANES[environmentId] ?? []),
    ...ambientSchedules[environmentId].filter(({ actor }) => actor.kind === 'car')
      .map(({ actor }) => actor.path),
  ].flatMap((line) => line.slice(1).map((to, i) => {
    const from = line[i]!;
    const lengthM = Math.hypot(to[0] - from[0], to[1] - from[1]);
    return orientedRectangle([(from[0] + to[0]) / 2, 0, (from[1] + to[1]) / 2], carHalf,
      lengthM / 2 + carHalfLength, Math.atan2(-(to[0] - from[0]), -(to[1] - from[1])));
  }));
  /** Colliders a walker standing on `floorY` can hit (vertical filter, as on the carpark). */
  const walkerBlockers = (environmentId: EnvironmentId, floorY: number, heightM: number) =>
    collidersForEnvironment(environmentId).filter((box) => {
      if (box.kind === 'ground' || box.kind === 'curb') return false;
      const [low, high] = verticalExtent(box);
      return high > floorY + 0.05 && low < floorY + heightM;
    });

  it('every ambient walker has yields and 3-5 walkers per map', () => {
    for (const environmentId of environmentIds) {
      const walkers = walkersOf(environmentId);
      expect(walkers.length, environmentId).toBeGreaterThanOrEqual(3);
      expect(walkers.length, environmentId).toBeLessThanOrEqual(5);
      for (const walker of walkers) {
        expect(walker.yields, walker.id).toBeDefined();
        expect(walker.yields, walker.id).toHaveLength(walker.path.length - 1);
      }
      const entries = ambientSchedules[environmentId].filter(({ actor }) => actor.kind === 'pedestrian');
      expect(new Set(entries.map(({ startS }) => startS)).size, environmentId).toBe(entries.length);
      expect(new Set(entries.map(({ periodS }) => periodS)).size, environmentId).toBeGreaterThan(1);
    }
  });

  it('step-aside spots and edge lines are clear', () => {
    for (const environmentId of environmentIds) {
      const lanes = laneSweeps(environmentId);
      for (const walker of walkersOf(environmentId)) {
        const floorY = walker.floorY ?? 0;
        const blockers = walkerBlockers(environmentId, floorY, walker.halfExtentsM[1] * 2)
          .map((box) => [box.id, colliderPolygon(box)] as const);
        walker.yields!.forEach((rule, segment) => {
          if (rule.kind !== 'along') return;
          const [from, to] = [walker.path[segment]!, walker.path[segment + 1]!];
          const lengthM = Math.hypot(to[0] - from[0], to[1] - from[1]);
          const [dx, dz] = [(to[0] - from[0]) / lengthM, (to[1] - from[1]) / lengthM];
          // Left of travel is (dz, -dx).
          const sign = rule.side === 'left' ? 1 : -1;
          const yawRad = Math.atan2(-dx, -dz);
          for (let d = 0; d <= lengthM + 1e-9; d += 0.25) {
            const x: number = from[0] + dx * d + dz * sign * rule.lateralM;
            const z: number = from[1] + dz * d - dx * sign * rule.lateralM;
            const shifted = orientedRectangle([x, 0, z], walker.halfExtentsM[0],
              walker.halfExtentsM[2], yawRad);
            const label: string = `${environmentId} ${walker.id} segment ${segment}`
              + ` at (${x.toFixed(2)}, ${z.toFixed(2)})`;
            for (const [id, polygon] of blockers) {
              if (polygonsOverlap(shifted, polygon)) expect.fail(`${label} hits ${id}`);
            }
            lanes.forEach((lane, k) => {
              if (polygonsOverlap(shifted, lane)) expect.fail(`${label} is in lane ${k}`);
            });
          }
        });
      }
    }
  });

  /** Point and travel yaw at distance m along a polyline (at a vertex: the segment ending there). */
  const pointOn = (path: Line, cumulative: readonly number[], m: number) => {
    let i = 1;
    while (i < path.length - 1 && m > cumulative[i]!) i += 1;
    const [[x0, z0], [x1, z1]] = [path[i - 1]!, path[i]!];
    const spanM = cumulative[i]! - cumulative[i - 1]!;
    const t = Math.min(1, Math.max(0, (m - cumulative[i - 1]!) / spanM));
    return {
      x: x0 + (x1 - x0) * t, z: z0 + (z1 - z0) * t, yawRad: Math.atan2(-(x1 - x0), -(z1 - z0)),
    };
  };
  /**
   * The step-aside path actors.ts builds when a walker yields at distance d: out over
   * max(2, |lateral| / tan 20 deg), STEP_ASIDE_HOLD_M offset, back over the same, then the route.
   * Returns the polyline from the walker to the point it is back on the route.
   */
  const stepAsideLine = (path: Line, d: number, lateralM: number): Line => {
    const cumulative = [0];
    for (let i = 1; i < path.length; i += 1) {
      cumulative.push(cumulative[i - 1]! + Math.hypot(path[i]![0] - path[i - 1]![0],
        path[i]![1] - path[i - 1]![1]));
    }
    const lengthM = cumulative.at(-1)!;
    const shifted = (m: number): readonly [number, number] => {
      const p = pointOn(path, cumulative, m);
      return [p.x - Math.cos(p.yawRad) * lateralM, p.z + Math.sin(p.yawRad) * lateralM];
    };
    const transitionM = Math.max(2, Math.abs(lateralM) / Math.tan(Math.PI / 9));
    const outM = Math.min(d + transitionM, lengthM);
    const holdEndM = Math.min(outM + 4, lengthM);
    const backM = Math.min(holdEndM + transitionM, lengthM);
    const here = pointOn(path, cumulative, d);
    const back = pointOn(path, cumulative, backM);
    return [[here.x, here.z], shifted(outM),
      ...cumulative.slice(1, -1)
        .flatMap((m) => (m > outM && m < holdEndM ? [shifted(m)] : [])),
      shifted(holdEndM), [back.x, back.z]];
  };

  it('a walker stepping aside, turned along its real step-aside path, touches no solid', () => {
    for (const environmentId of environmentIds) {
      for (const walker of walkersOf(environmentId)) {
        const floorY = walker.floorY ?? 0;
        const blockers = walkerBlockers(environmentId, floorY, walker.halfExtentsM[1] * 2)
          .map((box) => [box.id, colliderPolygon(box)] as const);
        let startM = 0;
        walker.yields!.forEach((rule, segment) => {
          const [from, to] = [walker.path[segment]!, walker.path[segment + 1]!];
          const segmentM = Math.hypot(to[0] - from[0], to[1] - from[1]);
          if (rule.kind === 'along') {
            const lateralM = rule.side === 'left' ? rule.lateralM : -rule.lateralM;
            for (let d = startM; d <= startM + segmentM + 1e-9; d += everyCase ? 0.5 : 2) {
              const line = stepAsideLine(walker.path, d, lateralM);
              for (let k = 1; k < line.length; k += 1) {
                const [[x0, z0], [x1, z1]] = [line[k - 1]!, line[k]!];
                const pieceM = Math.hypot(x1 - x0, z1 - z0);
                if (pieceM < 1e-6) continue;
                const yawRad = Math.atan2(-(x1 - x0), -(z1 - z0));
                for (let t = 0; t <= pieceM + 1e-9; t += 0.1) {
                  const [x, z] = [x0 + (x1 - x0) * t / pieceM, z0 + (z1 - z0) * t / pieceM];
                  const box = orientedRectangle([x, 0, z], walker.halfExtentsM[0],
                    walker.halfExtentsM[2], yawRad);
                  for (const [id, polygon] of blockers) {
                    const [px, , pz] = polygon[0]!;
                    if (Math.abs(px - x) > 30 || Math.abs(pz - z) > 30) continue;
                    if (polygonsOverlap(box, polygon)) {
                      expect.fail(`${environmentId} ${walker.id} stepping aside at ${d.toFixed(1)} m`
                        + ` hits ${id} at (${x.toFixed(2)}, ${z.toFixed(2)})`);
                    }
                  }
                }
              }
            }
          }
          startM += segmentM;
        });
      }
    }
  }, 60_000);

  const learnerAt = (x: number, y: number, z: number, yawRad: number,
    speedMps = 0): LearnerState => ({
    footprint: vehicleFootprint({ positionM: [x, y, z],
      rotation: [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)] }, profiles.sedan),
    headingRad: yawRad, signedSpeedMps: speedMps, gear: speedMps === 0 ? 'P' : 'D',
    parkingBrake: speedMps === 0, indicator: 'off',
  });
  /** A learner driving past before it stops: its state until untilS. */
  interface PassBy { readonly untilS: number; readonly at: (atS: number) => LearnerState }

  // One walker alone for 150 s with a learner stopped at (x, z) (after an optional pass-by): every
  // solid and the learner checked each step. Reports whether it walked round, stepped aside and
  // got back on its line, or turned back (and when), where it was last, and when it was first
  // held up by the stopped learner.
  const holdWalker = (environmentId: EnvironmentId, walkerId: string, x: number, z: number,
    yawRad: number, y = 0, passBy?: PassBy) => {
    const walker = walkersOf(environmentId).find(({ id }) => id === walkerId)!;
    const label = `${environmentId} ${walkerId} learner at (${x}, ${z})`;
    const learner = learnerAt(x, y, z, yawRad);
    const floorY = walker.floorY ?? 0;
    const blockers = walkerBlockers(environmentId, floorY, walker.halfExtentsM[1] * 2);
    // The learner itself stands clear of every solid.
    for (const box of blockers) {
      expect(polygonsOverlap(learner.footprint, colliderPolygon(box)), `${label} ${box.id}`)
        .toBe(false);
    }
    let state = createActorWorld(
      { kind: 'ambient', entries: [{ actor: walker, startS: 0, periodS: 1000 }] }, 'realistic');
    let walkedRound = false;
    let backFromStepAside = false;
    let heldAtS: number | null = null;
    let turnedBackAtS: number | null = null;
    let last: readonly number[] | null = null;
    for (let i = 0; i < 150 / DT; i += 1) {
      const passing = passBy !== undefined && i * DT < passBy.untilS;
      const result = stepActors(state, passing ? passBy.at(i * DT) : learner, DT);
      state = result.state;
      const atS = (i + 1) * DT;
      if (result.contactId !== null) expect.fail(`${label}: contact at ${atS.toFixed(2)} s`);
      const cursor = state.cursors[0];
      const aside = cursor.detour?.aside;
      if (aside?.kind === 'round') walkedRound = true;
      if (aside?.kind === 'yield' && cursor.stepAside && cursor.distanceM > aside.backM) {
        backFromStepAside = true;
      }
      if (heldAtS === null && !passing && cursor.blockedS > 0) heldAtS = atS;
      if (turnedBackAtS === null && cursor.detour !== null && cursor.detour.aside === undefined) {
        turnedBackAtS = atS;
      }
      const box = actorBoxes(state)[0];
      if (!box) continue;
      last = box.centerM;
      const polygon = boxPolygon(box);
      for (const solid of blockers) {
        if (polygonsOverlap(polygon, colliderPolygon(solid))) {
          expect.fail(`${label}: walker hits ${solid.id} at (${box.centerM[0].toFixed(2)},`
            + ` ${box.centerM[2].toFixed(2)}), ${atS.toFixed(2)} s`);
        }
      }
    }
    return {
      walker, label, state, walkedRound, backFromStepAside, heldAtS, turnedBackAtS, last: last!,
    };
  };

  it('a stopped learner on a wall-side walker\'s line is walked round on the lane side', () => {
    const cases = [
      { environmentId: 'roadside', walkerId: 'ped-roadside-block', x: 23.5, z: 20, yawRad: 0 },
      { environmentId: 'two-way', walkerId: 'ped-two-way-walk-north', x: 10, z: 5.4,
        yawRad: Math.PI / 2 },
    ] as const;
    for (const { environmentId, walkerId, x, z, yawRad } of cases) {
      const { walker, label, state, walkedRound, last } =
        holdWalker(environmentId, walkerId, x, z, yawRad);
      expect(walkedRound, label).toBe(true);
      expect(state.cursors[0].finished, label).toBe(true);
      const end = walker.path.at(-1)!;
      expect(Math.hypot(last[0] - end[0], last[2] - end[1]), `${label} reached its end`)
        .toBeLessThan(0.1);
    }
  }, 60_000);

  it('a learner stopped in an alley lane, beside the bike rows or not, is turned back from', () => {
    // A car in the lane leaves no room between the house wall and the parked bikes or houses: the
    // walker waits HELD_BY_LEARNER_MAX_S, then turns back the way it came (no walk-round into the
    // bikes or the wall) and goes in at the door it came out of.
    const cases = [
      { walkerId: 'ped-alley-yard', x: -12.3, z: 9, yawRad: 0 },
      { walkerId: 'ped-alley-yard', x: -12.3, z: 9, yawRad: Math.PI },
      { walkerId: 'ped-alley-ambient', x: -12.3, z: 3, yawRad: 0 },
      { walkerId: 'ped-alley-ambient', x: -7, z: -1.45, yawRad: Math.PI / 2 },
    ] as const;
    for (const { walkerId, x, z, yawRad } of cases) {
      const { walker, label, state, walkedRound, heldAtS, turnedBackAtS, last } =
        holdWalker('alley', walkerId, x, z, yawRad);
      expect(walkedRound, label).toBe(false);
      expect(heldAtS, label).not.toBeNull();
      expect(turnedBackAtS, label).not.toBeNull();
      expect(turnedBackAtS! - heldAtS!, label).toBeGreaterThanOrEqual(HELD_BY_LEARNER_MAX_S - 0.02);
      expect(turnedBackAtS! - heldAtS!, label).toBeLessThan(HELD_BY_LEARNER_MAX_S + 1);
      expect(state.cursors[0].finished, label).toBe(true);
      const start = walker.path[0];
      expect(Math.hypot(last[0] - start[0], last[2] - start[1]), `${label} back at its start`)
        .toBeLessThan(0.1);
    }
  }, 60_000);

  it('a learner stopped in a basement walker\'s way is turned back from, not walked round into the cars', () => {
    const cases = [
      { walkerId: 'ped-garage-north', x: 9.8, z: 17.2, yawRad: Math.PI / 2 },
      { walkerId: 'ped-garage-north', x: 8.5, z: -1, yawRad: Math.PI / 2 },
      { walkerId: 'ped-garage-north', x: 8.5, z: -17.6, yawRad: Math.PI / 2 },
      { walkerId: 'ped-garage-bikes', x: 0, z: 19.2, yawRad: Math.PI / 2 },
      { walkerId: 'ped-garage-stairs', x: 12, z: 19.2, yawRad: Math.PI / 2 },
    ] as const;
    for (const { walkerId, x, z, yawRad } of cases) {
      const { walker, label, state, walkedRound, heldAtS, turnedBackAtS, last } =
        holdWalker('garage', walkerId, x, z, yawRad);
      expect(walkedRound, label).toBe(false);
      expect(turnedBackAtS! - heldAtS!, label).toBeGreaterThanOrEqual(HELD_BY_LEARNER_MAX_S - 0.02);
      expect(state.cursors[0].finished, label).toBe(true);
      const start = walker.path[0];
      expect(Math.hypot(last[0] - start[0], last[2] - start[1]), `${label} back at its door`)
        .toBeLessThan(0.1);
    }
  }, 60_000);

  it('a learner stopped in a car park walker\'s way is turned back from, on the crossing and beside the cars', () => {
    const cases = [
      { walkerId: 'ped-carpark-l0', x: -5.9, y: 0, z: -8.7, yawRad: Math.PI },
      { walkerId: 'ped-carpark-l1', x: -4.6, y: 2.8, z: 0, yawRad: Math.PI },
      { walkerId: 'ped-carpark-roof', x: -5.9, y: 5.6, z: 2.9, yawRad: Math.PI },
    ] as const;
    for (const { walkerId, x, y, z, yawRad } of cases) {
      const { walker, label, state, walkedRound, heldAtS, turnedBackAtS, last } =
        holdWalker('carpark', walkerId, x, z, yawRad, y);
      expect(walkedRound, label).toBe(false);
      expect(turnedBackAtS! - heldAtS!, label).toBeGreaterThanOrEqual(HELD_BY_LEARNER_MAX_S - 0.02);
      expect(state.cursors[0].finished, label).toBe(true);
      const start = walker.path[0];
      expect(Math.hypot(last[0] - start[0], last[2] - start[1]), `${label} back at its door`)
        .toBeLessThan(0.1);
    }
  }, 60_000);

  it('a walker back from a step-aside turns back all the way to its route start', () => {
    // The learner first drives down lane A past the walker coming the other way (which steps
    // to the wall and back onto its line, keeping the step-aside as its path), then stands in
    // the lane by the gate. The walker's turn-back follows its route, not just the step-aside: it
    // goes in at the door it came out of, not mid-map.
    // 3 m/s south along lane A's east half from z = 30 to z = -14 (meeting the walker at
    // z = 7), then the learner stands at z = 15.3.
    const passBy: PassBy = {
      untilS: (30 + 14) / 3,
      at: (atS) => learnerAt(-11.7, 0, 30 - 3 * atS, 0, 3),
    };
    const { walker, label, state, walkedRound, backFromStepAside, heldAtS, turnedBackAtS, last } =
      holdWalker('alley', 'ped-alley-yard', -12.3, 15.3, 0, 0, passBy);
    expect(backFromStepAside, `${label} stepped aside and got back on its line`).toBe(true);
    expect(walkedRound, label).toBe(false);
    expect(turnedBackAtS! - heldAtS!, label).toBeGreaterThanOrEqual(HELD_BY_LEARNER_MAX_S - 0.02);
    expect(state.cursors[0].finished, label).toBe(true);
    const start = walker.path[0];
    expect(Math.hypot(last[0] - start[0], last[2] - start[1]), `${label} back at its start`)
      .toBeLessThan(0.1);
  }, 60_000);

  it('every walker segment authors its room, clear of every solid either side', () => {
    // The walker's box turned to the walk-round's 75 degrees spans 0.31 m across its line; at the
    // authored room either side, swept along the whole segment, it touches nothing.
    const halfAcrossM = 0.25 * (Math.cos(75 * Math.PI / 180) + Math.sin(75 * Math.PI / 180));
    for (const environmentId of environmentIds) {
      for (const walker of walkersOf(environmentId)) {
        const blockers = walkerBlockers(environmentId, walker.floorY ?? 0,
          walker.halfExtentsM[1] * 2).map((box) => [box.id, colliderPolygon(box)] as const);
        walker.yields!.forEach((rule, segment) => {
          const label = `${environmentId} ${walker.id} segment ${segment}`;
          expect(rule.roomM, label).toBeDefined();
          const [leftM, rightM] = rule.roomM!;
          if (rule.kind === 'along') {
            expect(rule.lateralM, label).toBeLessThanOrEqual(rule.side === 'left' ? leftM : rightM);
          }
          const [x0, z0] = walker.path[segment]!, [x1, z1] = walker.path[segment + 1]!;
          const lengthM = Math.hypot(x1 - x0, z1 - z0);
          const dx = (x1 - x0) / lengthM, dz = (z1 - z0) / lengthM;
          const yawRad = Math.atan2(-dx, -dz);
          for (const [sign, roomM] of [[1, leftM], [-1, rightM]] as const) {
            for (let t = 0; t <= lengthM + 1e-9; t += 0.1) {
              const x = x0 + dx * t + sign * dz * roomM, z = z0 + dz * t - sign * dx * roomM;
              const box = orientedRectangle([x, 0, z], halfAcrossM, halfAcrossM, yawRad);
              const hit = blockers.find(([, polygon]) => polygonsOverlap(box, polygon));
              if (hit) {
                expect.fail(`${label}: room ${sign > 0 ? 'left' : 'right'} ${roomM} m hits`
                  + ` ${hit[0]} at (${x.toFixed(2)}, ${z.toFixed(2)})`);
              }
            }
          }
        });
      }
    }
  }, 60_000);

  it('walkers on two-way are on the road only at the zebra and mid-block (park: the hedge gap)', () => {
    const allowed: Readonly<Partial<Record<EnvironmentId, readonly number[]>>> = {
      'two-way': [20, -14], park: [6],
    };
    for (const environmentId of ['two-way', 'park'] as const) {
      for (const walker of walkersOf(environmentId)) {
        walker.yields!.forEach((rule, segment) => {
          const ends = [walker.path[segment]!, walker.path[segment + 1]!] as const;
          // The steps between a door and its sidewalk do not count.
          if (Math.min(...ends.map(([, z]) => z)) >= 2.8 || Math.max(...ends.map(([, z]) => z)) <= -2.8) return;
          expect(rule.kind, `${walker.id} segment ${segment}`).toBe('crossing');
          for (const [x] of ends) {
            expect(allowed[environmentId]!.some((at) => Math.abs(x - at) <= 1),
              `${walker.id} segment ${segment} at x = ${x}`).toBe(true);
          }
        });
      }
    }
  });

  it('two-way NPC cars meeting at the pinch never overlap and both finish', () => {
    const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
    const entries = ambientSchedules['two-way'];
    const lcm = entries.map(({ periodS }) => periodS).reduce((a, b) => (a * b) / gcd(a, b));
    const carIndices = entries.flatMap(({ actor }, i) => (actor.kind === 'car' ? [i] : []));
    expect(carIndices).toHaveLength(2);
    const far: LearnerState = {
      footprint: vehicleFootprint({ positionM: [0, 0, 100], rotation: [0, 0, 0, 1] }, profiles.sedan),
      headingRad: 0, signedSpeedMps: 0, gear: 'P', parkingBrake: true, indicator: 'off',
    };
    let state = createActorWorld(scheduleForMode({ kind: 'sandbox', environmentId: 'two-way' }).schedule,
      'realistic');
    const reachedEnd = new Set<number>();
    for (let i = 0; i < lcm / DT; i += 1) {
      const before = state;
      state = stepActors(state, far, DT).state;
      for (const index of carIndices) {
        const cursor = state.cursors[index];
        if (cursor.finished && !before.cursors[index].finished && cursor.detour === null
          && cursor.distanceM >= state.paths[index].lengthM - 1e-6) reachedEnd.add(index);
      }
      const boxes = actorBoxes(state).filter(({ id }) => id.startsWith('car-'));
      if (boxes.length === 2 && polygonsOverlap(boxPolygon(boxes[0]), boxPolygon(boxes[1]))) {
        expect.fail(`cars overlap at ${((i + 1) * DT).toFixed(2)} s`);
      }
    }
    expect([...reachedEnd].sort()).toEqual(carIndices);
  }, 60_000);
});

describe('two-way pinch give-way stretch', () => {
  const cars = ambientSchedules['two-way'].filter(({ actor }) => actor.kind === 'car')
    .map(({ actor }) => actor);
  const east = cars.find(({ id }) => id === 'car-two-way-east')!;
  const west = cars.find(({ id }) => id === 'car-two-way-west')!;

  it('a learner holding the +X car mid-stretch never brings the cars together', () => {
    // Once the +X car is past its line the learner comes out into its lane at x = -8, just clear of
    // the -X car's lane (its box bottom at z = -0.67), holds the +X car inside its stretch, then
    // drives away just as the -X car arrives (before the fix these offsets ran the two cars into
    // each other head-on). From one that never leaves, nose to nose, the +X car backs out the way it
    // came, and both cars still clear the map.
    const held: LearnerState = {
      footprint: vehicleFootprint({ positionM: [-8, 0, 0.35],
        rotation: [0, Math.sin(Math.PI / 4), 0, Math.cos(Math.PI / 4)] }, profiles.sedan),
      headingRad: Math.PI / 2, signedSpeedMps: 0, gear: 'P', parkingBrake: true, indicator: 'off',
    };
    const far: LearnerState = { ...held,
      footprint: vehicleFootprint({ positionM: [0, 0, 100], rotation: [0, 0, 0, 1] },
        profiles.sedan) };
    for (let westStartS = 8; westStartS <= 12; westStartS += everyCase ? 0.5 : 2) {
      for (const leaveS of casesNow([13, 14, 15, 15.5, 16, 16.5, 17, 18, 19, Infinity], (atS) => [15, 16.5, Infinity].includes(atS))) {
        const label = `west at ${westStartS} s, learner leaves at ${leaveS} s`;
        let state = createActorWorld({ kind: 'ambient', entries: [
          { actor: east, startS: 0, periodS: 1000 },
          { actor: west, startS: westStartS, periodS: 1000 },
        ] }, 'realistic');
        const stoppedS = [0, 0];
        let eastTurnedBack = false;
        let comeOut = false;
        for (let i = 0; i < 70 / DT; i += 1) {
          const timeS = (i + 1) * DT;
          comeOut ||= actorBoxes(state).some(({ id, centerM }) => id === east.id && centerM[0] > -19.5 && centerM[2] < 2);
          const result = stepActors(state, comeOut && timeS < leaveS ? held : far, DT);
          state = result.state;
          if (result.contactId !== null) expect.fail(`${label}: contact at ${timeS.toFixed(2)} s`);
          if (state.cursors[0].detour !== null) eastTurnedBack = true;
          state.cursors.forEach((cursor, k) => {
            stoppedS[k] = cursor.activeSinceS !== null && !cursor.finished && cursor.speedMps < 0.05
              ? stoppedS[k]! + DT : 0;
            if (stoppedS[k]! > GIVE_WAY_MAX_S + HELD_BY_LEARNER_MAX_S) {
              expect.fail(`${label}: car ${k} stopped over ${stoppedS[k]!.toFixed(1)} s`);
            }
          });
          const boxes = actorBoxes(state);
          if (boxes.length === 2 && polygonsOverlap(boxPolygon(boxes[0]), boxPolygon(boxes[1]))) {
            expect.fail(`${label}: cars overlap at ${timeS.toFixed(2)} s`);
          }
        }
        expect(actorBoxes(state), `${label}: both gone`).toHaveLength(0);
        if (leaveS === Infinity) expect(eastTurnedBack, `${label}: +X car backed out`).toBe(true);
      }
    }
  }, 120_000);

  it('the -X car waits outside its stretch only while the +X car is inside the pinch', () => {
    expect(west.giveWayM).toBeDefined();
    const [fromM, toM] = west.giveWayM!;
    // Every -X position whose box meets a +X box anywhere on the +X path lies in its stretch,
    // so a -X car waiting short of it never stands in the +X car's way.
    const eastBoxes: ReturnType<typeof orientedRectangle>[] = [];
    for (let i = 1; i < east.path.length; i += 1) {
      const [[x0, z0], [x1, z1]] = [east.path[i - 1], east.path[i]];
      const lengthM = Math.hypot(x1 - x0, z1 - z0);
      for (let d = 0; d <= lengthM; d += 0.1) {
        const t = d / lengthM;
        eastBoxes.push(orientedRectangle([x0 + (x1 - x0) * t, 0, z0 + (z1 - z0) * t],
          east.halfExtentsM[0], east.halfExtentsM[2], Math.atan2(-(x1 - x0), -(z1 - z0))));
      }
    }
    let travelled = 0;
    west.path.slice(1).forEach(([x1, z1], i) => {
      const [x0, z0] = west.path[i]!;
      const lengthM = Math.hypot(x1 - x0, z1 - z0);
      for (let d = 0; d <= lengthM; d += 0.1) {
        const t = d / lengthM, x = x0 + (x1 - x0) * t;
        const box = orientedRectangle([x, 0, z0 + (z1 - z0) * t], west.halfExtentsM[0], west.halfExtentsM[2],
          Math.atan2(-(x1 - x0), -(z1 - z0)));
        if (eastBoxes.some((other) => polygonsOverlap(box, other))) {
          expect(travelled + d, `at x = ${x.toFixed(2)}`).toBeGreaterThanOrEqual(fromM);
          expect(travelled + d, `at x = ${x.toFixed(2)}`).toBeLessThanOrEqual(toM);
        }
      }
      travelled += lengthM;
    });
    expect(west.giveWayCurrentOnly).toBe(true);
    expect(east.giveWayCurrentOnly).toBeUndefined();
  });

  it('pathDistanceBetweenX throws for an x the path never reaches', () => {
    const path = [[0, 0], [10, 0], [20, 1]] as const;
    expect(pathDistanceBetweenX(path, 5, 15)[0]).toBeCloseTo(5, 9);
    expect(() => pathDistanceBetweenX(path, 5, 25)).toThrow();
    expect(() => pathDistanceBetweenX(path, -1, 15)).toThrow();
    expect(() => pathDistanceBetweenX(path, 15, 5)).toThrow();
  });

  it("covers every point where the +X car's yawed box meets the -X car's lane", () => {
    const [fromM, toM] = east.giveWayM!;
    const westLaneZ = west.path.find(([x]) => Math.abs(x) < 30.1)![1];
    const westLane = orientedRectangle([0, 0, westLaneZ], west.halfExtentsM[0], 40, -Math.PI / 2);
    let travelled = 0;
    for (let i = 1; i < east.path.length; i += 1) {
      const [[x0, z0], [x1, z1]] = [east.path[i - 1], east.path[i]];
      const lengthM = Math.hypot(x1 - x0, z1 - z0);
      const yawRad = Math.atan2(-(x1 - x0), -(z1 - z0));
      for (let d = 0; d <= lengthM; d += 0.05) {
        const t = d / lengthM;
        const box = orientedRectangle([x0 + (x1 - x0) * t, 0, z0 + (z1 - z0) * t],
          east.halfExtentsM[0], east.halfExtentsM[2], yawRad);
        if (polygonsOverlap(box, westLane)) {
          expect(travelled + d, `at x = ${(x0 + (x1 - x0) * t).toFixed(2)}`).toBeGreaterThanOrEqual(fromM);
          expect(travelled + d, `at x = ${(x0 + (x1 - x0) * t).toFixed(2)}`).toBeLessThanOrEqual(toM);
        }
      }
      travelled += lengthM;
    }
  });
});

describe('npc car models and pedestrian yield data', () => {
  const path = [[0, 0], [0, 10]] as const;
  const alternating = (n: number) => Array.from({ length: n }, (_, i) => (i % 2 === 0 ? 'sedan' : 'cuv'));

  it("npc car boxes are the model's true size with mirrors", () => {
    // Half width: half the mirror span plus the housings standing out beyond it.
    expect(NPC_MIRROR_HOUSING_PAD_M).toBe(0.04);
    expect(NPC_CAR_HALF_EXTENTS_M.sedan).toEqual([expect.closeTo(1.06, 12), 0.725, 2.3]);
    expect(NPC_CAR_HALF_EXTENTS_M.cuv).toEqual([expect.closeTo(1.07, 12), 0.81, 2.175]);
    expect(car('car-x', path, 5, turnBackDetour, { model: 'cuv' }).halfExtentsM)
      .toEqual(NPC_CAR_HALF_EXTENTS_M.cuv);
  });

  it('car models alternate sedan, cuv in entry order within every schedule', () => {
    const lists = [
      ...Object.values(ambientSchedules).map((entries) => entries.map((e) => e.actor)),
      ...Object.values(scenarios).map((scenario) => scenario.actors.map((e) => e.actor)),
    ];
    for (const actors of lists) {
      const cars = actors.filter((actor) => actor.kind === 'car');
      expect(cars.map((actor) => actor.model)).toEqual(alternating(cars.length));
    }
  });

  it('pedestrian yields have one entry per path segment', () => {
    const actors = Object.values(ambientSchedules).flatMap((entries) => entries.map((e) => e.actor));
    const withYields = actors.filter((actor) => actor.yields !== undefined);
    expect(withYields.length).toBeGreaterThan(0);
    for (const actor of withYields) {
      expect(actor.yields).toHaveLength(actor.path.length - 1);
      for (const y of actor.yields ?? []) {
        if (y.kind === 'along') {
          expect(y.lateralM).toBeGreaterThanOrEqual(0.4);
          expect(y.lateralM).toBeLessThanOrEqual(1.5);
        }
      }
    }
  });
});

describe('npcCarModels', () => {
  const sandbox = (environmentId: EnvironmentId, cars = true) => npcCarModels(scheduleForMode({
    kind: 'sandbox', environmentId,
    worldElements: { pedestrians: true, cars, obstacles: true },
  }).schedule);

  it('lists each car model a free-drive map uses, once, in schedule order', () => {
    expect(sandbox('two-way')).toEqual(['sedan', 'cuv']);
    expect(sandbox('roadside')).toEqual(['sedan', 'cuv']);
    expect(sandbox('garage')).toEqual(['sedan', 'cuv']);
    expect(sandbox('carpark')).toEqual(['sedan', 'cuv']);
  });

  it('is empty with cars switched off', () => {
    expect(sandbox('two-way', false)).toEqual([]);
  });

  it('lists the models of a lesson\'s car actors, and none for walkers only', () => {
    for (const scenario of Object.values(scenarios)) {
      const expected = [...new Set(scenario.actors
        .filter(({ actor }) => actor.kind === 'car').map(({ actor }) => actor.model ?? 'sedan'))];
      expect(npcCarModels(scheduleForMode({ kind: 'lesson', scenario }).schedule)).toEqual(expected);
    }
    expect(npcCarModels(scheduleForMode({ kind: 'lesson', scenario: scenarios[4] }).schedule))
      .toEqual(['sedan']);
  });
});
