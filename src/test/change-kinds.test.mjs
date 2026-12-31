import { describe, expect, it } from 'vitest';
import { changedTexts, sameProgram } from '../../tools/change-kinds.mjs';

describe('a change to a source file (#225)', () => {
  const same = (before, after) => sameProgram('src/x.ts', before, after);

  it('leaves the program alone when only types, comments or layout changed', async () => {
    const before = "import type { A } from './a';\nexport const f = (a: A) => a.b;\n";
    expect(await same(before, "import type { A, B } from './a';\n/** Says b. */\nexport const f = (a: A & B) =>\n  a.b;\n")).toBe(true);
    expect(await same(before, before.replace('a.b', 'a.c'))).toBe(false);
  });

  it('is seen in a value, a name and an import', async () => {
    expect(await same('export const a = 1;', 'export const a = 2;')).toBe(false);
    expect(await same('export const a = 1;', 'export const b = 1;')).toBe(false);
    expect(await same("import { a } from './a';\na();", "import { a } from './b';\na();")).toBe(false);
    expect(await same('a();', "import './styles.css';\na();")).toBe(false);
  });
});

describe('a change to the texts (#225)', () => {
  const file = (texts, rest = '') => `export const vi = {\n${texts}\n} as const;\nexport const count = (n: number) => \`\${n} xe\`;\n${rest}`;
  const texts = (before, after) => changedTexts('src/messages.ts', before, after);

  it('says which texts are new or have new words', async () => {
    expect(await texts(file("  a: 'Một',\n  b: 'Hai',\n  c: 'Ba',"), file("  // A note.\n  a: 'Một',\n  b: 'Hai xe',\n  d: 'Bốn',"))).toEqual([
      { key: 'b', wordings: ["'Hai'", "'Hai xe'"] }, { key: 'd', wordings: ["'Bốn'"] }]);
  });

  it('knows nothing when something else in the file changed', async () => {
    const before = file("  a: 'Một',");
    expect(await texts(before, file("  a: 'Hai',", 'export const more = 1;\n'))).toBeNull();
    expect(await texts(before, before.replace('} xe', '} ô tô'))).toBeNull();
    expect(await texts(before, file("  a: 'Hai',\n  ...other,"))).toBeNull();
  });
});
