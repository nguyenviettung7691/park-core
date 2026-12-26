import { inject } from 'vitest';

declare module 'vitest' {
  export interface ProvidedContext {
    everyCase: boolean;
  }
}

/**
 * A sweep tries many places, times or offsets. Such a test is in a `*.sweep.test.ts` file, which runs twice
 * (`vite.config.ts`): with a few fixed cases in `npm test`, on every pull request, where this is false, and with
 * every case in `npm run test:nightly`, where it is true. A test that counts over its cases asks for less when they
 * are few.
 */
export const everyCase = inject('everyCase');

/** The cases of a sweep to run now: all, or on a pull request the ones `few` picks. */
export function casesNow<Case>(all: readonly Case[], few: (one: Case, index: number) => boolean): readonly Case[] {
  if (everyCase) return all;
  const picked = all.filter(few);
  if (picked.length === 0) throw new Error('No case of this sweep is left for pull requests');
  return picked;
}
