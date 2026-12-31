/*
 * What a change to a source file comes down to, where the file's name alone says too much (#225): nothing at all when
 * only its types or comments changed, and single texts in src/messages.ts.
 */
import { minifySync, parseSync, transformWithOxc } from 'vite';

/** The program that a TypeScript file becomes, without types, comments and layout. */
async function program(path, source) {
  const { code } = await transformWithOxc(source, path, { sourcemap: false });
  return minifySync('module.js', code, { compress: false, mangle: false, sourcemap: false }).code;
}

/** Whether both versions of a TypeScript file run the same. */
export const sameProgram = async (path, before, after) => await program(path, before) === await program(path, after);

/** The texts of messages.ts: each key with the source of its value, and the file without them. */
function readTexts(path, source) {
  const list = parseSync(path, source).program.body
    .flatMap((node) => node.declaration?.declarations ?? []).find((node) => node.id.name === 'vi')?.init;
  const object = list?.type === 'TSAsExpression' ? list.expression : list;
  if (object?.type !== 'ObjectExpression'
    || object.properties.some((node) => node.type !== 'Property' || node.computed)) return null;
  return {
    texts: new Map(object.properties.map(({ key, value }) => [key.name ?? key.value, source.slice(value.start, value.end)])),
    rest: source.slice(0, object.start) + source.slice(object.end),
  };
}

/**
 * The texts that a new version of messages.ts adds or changes, with their old and new wording. Removed ones are left
 * out: the type check finds whoever still uses one. Null when anything else in the file changed.
 * @returns {Promise<{ key: string, wordings: string[] }[] | null>}
 */
export async function changedTexts(path, before, after) {
  const [old, now] = [readTexts(path, before), readTexts(path, after)];
  if (!old || !now || !await sameProgram(path, old.rest.replace('export const vi =', 'export const vi = {}'),
    now.rest.replace('export const vi =', 'export const vi = {}'))) return null;
  return [...now.texts].filter(([key, value]) => old.texts.get(key) !== value)
    .map(([key, value]) => ({ key, wordings: [old.texts.get(key), value].filter((wording) => wording !== undefined) }));
}
