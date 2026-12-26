import { describe, expect, it } from 'vitest';
import { profiles } from '../../vehicle/profiles';
import { parkLayout } from './park';
import { runStand, type Stand } from './traffic-test-utils';
import { casesNow } from '../sweep-test-utils';

const WEST_ID = 'car-park-ambient', EAST_ID = 'car-park-east';
/** Yaw of a car heading +X, and -X. */
const EAST = -Math.PI / 2, WEST = Math.PI / 2;
const { spawn } = parkLayout;
// Standing there for five minutes, then gone for five: nothing overlaps or touches the learner (see
// `runTraffic`), and what waited for it gets going. In a file apart, as are the footpath and the grass
// (`park-traffic-footpath`, `park-traffic-grass`), so that these long runs go side by side.
const stands: readonly Stand[] = [
  ['away', 0, 300, 0], ['at the start', spawn.x, spawn.z, spawn.yawRad],
  ['in the +X lane, facing west', -5, 1.25, WEST], ['in the -X lane, facing east', -5, -1.25, EAST],
  ['at the west end, facing in', -26.5, -1.25, EAST], ['at the east end', 26.5, 1.25, EAST],
];

describe('park traffic round a learner on the road', () => {
  it.each(casesNow(Object.values(profiles), ({ id }) => id === 'cuv'))('never overlaps two actors, nor jams, over 600 s, wherever a $id stands', (profile) => {
    for (const stand of casesNow(stands, ([label]) => label === 'in the +X lane, facing west')) {
      const [label] = stand;
      const name = `${profile.id} ${label}`;
      const run = runStand('park', profile, stand);
      const finishes = (id: string) => run.finishedAtS.get(id)!.length;
      if (label === 'away') for (const id of [WEST_ID, EAST_ID]) expect(finishes(id), `${name}: ${id}`).toBeGreaterThanOrEqual(11);
      if (label === 'at the start') {
        expect(finishes(WEST_ID), name).toBeGreaterThanOrEqual(11);
        expect(run.startedAtS.get(EAST_ID)!.filter((atS) => atS < 299), name).toEqual([]);
      }
      // Nose to nose the car backs out to its hidden start (`runTraffic` fails if it vanishes elsewhere).
      if (label === 'in the +X lane, facing west') expect(run.wentBackAtS.get(EAST_ID)!.length, name).toBeGreaterThan(1);
      if (label === 'in the -X lane, facing east') expect(run.wentBackAtS.get(WEST_ID)!.length, name).toBeGreaterThan(1);
    }
  }, 60_000);
});
