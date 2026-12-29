import { BufferAttribute, Mesh, MeshBasicMaterial, type BufferGeometry, type Object3D } from 'three';
import { SWITCHES, type LampList } from '../world/lamps';
import { outdoorLampsOn, type Conditions } from '../world/weather/conditions';
import { toLambert } from './lit-materials';

/** Window glass with no lamp behind it, as `palette.glass` of the map models. */
const DARK_GLASS = [0.24, 0.23, 0.28] as const;

/**
 * Switches off what does not shine at this time and in this weather (#200): it then takes the light of the day as
 * the walls round it do. Call once, before the map is first drawn: the conditions stay for a whole drive.
 */
export function switchLamps(environment: Object3D, conditions: Conditions, signsToo = true): void {
  const { shining, shines } = (environment.getObjectByName('Lamps')?.userData ?? {}) as Partial<LampList>;
  if (shining === undefined || shines === undefined || outdoorLampsOn(conditions)) return;
  const mesh = environment.getObjectByName(shining);
  if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshBasicMaterial)) return;
  const { attributes: { color } } = mesh.geometry as BufferGeometry;
  const shine = new Uint8Array(color!.count);
  let first = 0;
  SWITCHES.forEach((id, i) => {
    const end = first + shines[i]!;
    if (id === 'always' || (!signsToo && id !== 'lamps')) shine.fill(255, first, end);
    else if (id === 'windows') for (let k = first; k < end; k++) color!.setXYZ(k, ...DARK_GLASS);
    first = end;
  });
  const old = mesh.material, material = toLambert(old);
  mesh.material = material;
  old.dispose();
  if (!shine.includes(255)) return;
  // Some of it shines on: that keeps its own colour, whatever the light.
  mesh.geometry.setAttribute('aShine', new BufferAttribute(shine, 1, true));
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aShine;\nvarying float vShine;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vShine = aShine;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vShine;')
      .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, diffuseColor.rgb, vShine);\n#include <opaque_fragment>');
  };
  material.customProgramCacheKey = () => 'part-shining';
}
