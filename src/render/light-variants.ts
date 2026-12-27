import type { Object3D } from 'three';

/**
 * Calls `prepare` once for every number of lights the drive can have, at load.
 *
 * three.js keys shader programs on the number of visible lights, so a light appearing or
 * disappearing mid-drive would otherwise need a new program and stutter. Preparing each count up
 * front (the learner's headlights off or on, with 0..N visible NPC beams) means NPC cars entering
 * and leaving, and the learner's headlight switch, only ever use programs that are ready. All of
 * these are spot lights, so two states with the same number of them share their programs.
 *
 * A beam counts only when it and all its ancestors are visible, so the beam's ancestors are shown
 * for the duration of each call. Every touched `visible` is restored afterwards.
 */
export function prewarmLightVariants(
  prepare: () => void,
  learnerLights: readonly Object3D[],
  npcBeams: readonly Object3D[],
): void {
  const remembered = new Map<Object3D, boolean>();
  const remember = (object: Object3D) => {
    if (!remembered.has(object)) remembered.set(object, object.visible);
  };
  for (const light of learnerLights) remember(light);
  for (const beam of npcBeams) {
    for (let node: Object3D | null = beam; node; node = node.parent) remember(node);
  }
  try {
    for (const beam of npcBeams) {
      for (let node: Object3D | null = beam.parent; node; node = node.parent) node.visible = true;
    }
    const prepared = new Set<number>();
    const learnerStates = learnerLights.length > 0 ? [false, true] : [false];
    for (const learnerOn of learnerStates) {
      for (const light of learnerLights) light.visible = learnerOn;
      for (let shown = 0; shown <= npcBeams.length; shown++) {
        const lights = (learnerOn ? learnerLights.length : 0) + shown;
        if (prepared.has(lights)) continue;
        prepared.add(lights);
        npcBeams.forEach((beam, index) => {
          const on = index < shown;
          beam.visible = on;
        });
        prepare();
      }
    }
  } finally {
    for (const [object, visible] of remembered) object.visible = visible;
  }
}
