import { Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { prewarmLightVariants } from './light-variants';

function effective(object: Object3D): boolean {
  for (let node: Object3D | null = object; node; node = node.parent) {
    if (!node.visible) return false;
  }
  return true;
}

function npcBeam(): Object3D {
  const wrapper = new Object3D();
  wrapper.visible = false;
  const beam = new Object3D();
  beam.visible = false;
  wrapper.add(beam);
  return beam;
}

describe('prewarmLightVariants', () => {
  it('prepares every number of lights the drive can have once', () => {
    const learner = [new Object3D(), new Object3D()];
    const beams = [npcBeam(), npcBeam()];
    const seen: string[] = [];
    prewarmLightVariants(() => {
      seen.push(`${learner.filter(effective).length},${beams.filter(effective).length}`);
    }, learner, beams);
    // The learner's two alone are as many as two beams.
    expect(seen).toEqual(['0,0', '0,1', '0,2', '2,1', '2,2']);
  });

  it('restores every visibility it touched', () => {
    const learner = [new Object3D(), new Object3D()];
    learner[0].visible = true;
    learner[1].visible = false;
    const beams = [npcBeam(), npcBeam()];
    beams[1].visible = true;
    beams[1].parent!.visible = true;
    const all = [...learner, ...beams, ...beams.map((b) => b.parent!)];
    const before = all.map((o) => o.visible);
    prewarmLightVariants(() => {}, learner, beams);
    expect(all.map((o) => o.visible)).toEqual(before);
  });

  it('no NPC beams and no learner lights compiles once', () => {
    const compile = vi.fn();
    prewarmLightVariants(compile, [], []);
    expect(compile).toHaveBeenCalledOnce();
  });

  it('restores visibility when compile throws', () => {
    const learner = [new Object3D()];
    const beams = [npcBeam()];
    expect(() => prewarmLightVariants(() => { throw new Error('boom'); }, learner, beams))
      .toThrow('boom');
    expect(learner[0].visible).toBe(true);
    expect(beams[0].visible).toBe(false);
    expect(beams[0].parent!.visible).toBe(false);
  });
});
