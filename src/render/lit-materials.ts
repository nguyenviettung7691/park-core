import { Mesh, MeshBasicMaterial, MeshLambertMaterial, type Material, type Object3D } from 'three';

export interface LitMaterials {
  /** Sets `emissive = color x fraction` on the `Dashboard` materials (0 = none). */
  setEmissiveFloor(fraction: number): void;
}

/** Nodes that stay unlit: mirror glass, emissive lamps and the needle. */
export function KEEP_UNLIT(name: string): boolean {
  return name.startsWith('MirrorSurface') || name.startsWith('mirror-surface-') || name.endsWith('Lit') || name.startsWith('GearLamp') ||
    name === 'IndicatorLeftLamp' || name === 'IndicatorRightLamp' ||
    name === 'ParkingBrakeLamp' || name === 'HeadlightLamp' || name === 'WiperLamp' ||
    name === 'SeatbeltLamp' || name === 'HazardLamp' ||
    name === 'SpeedometerNeedle';
}

function keptUnlit(node: Object3D): boolean {
  for (let n: Object3D | null = node; n; n = n.parent) if (KEEP_UNLIT(n.name)) return true;
  return false;
}

export function toLambert(old: MeshBasicMaterial): MeshLambertMaterial {
  const lit = new MeshLambertMaterial({
    color: old.color, map: old.map, vertexColors: old.vertexColors, transparent: old.transparent,
    opacity: old.opacity, side: old.side, alphaTest: old.alphaTest, depthWrite: old.depthWrite,
  });
  lit.name = old.name;
  return lit;
}

/**
 * Lambert adds `emissive` flat, ignoring vertex colours, so a merged mesh like the dashboard
 * would glow as one grey slab. Multiply it by the vertex colour so dials and lamps keep contrast.
 */
function tintEmissiveByVertexColor(material: MeshLambertMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n  totalEmissiveRadiance *= vColor.rgb;\n#endif');
  };
  material.customProgramCacheKey = () => 'lit-dashboard-emissive-vcolor';
}

/** Swaps every `MeshBasicMaterial` under `root` for a lit `MeshLambertMaterial`, sharing as before. */
export function makeLit(root: Object3D): LitMaterials {
  const swapped = new Map<Material, MeshLambertMaterial>();
  const dashboard = new Set<MeshLambertMaterial>();
  const swap = (old: Material): Material => {
    if (!(old instanceof MeshBasicMaterial)) return old;
    let lit = swapped.get(old);
    if (!lit) {
      lit = toLambert(old);
      swapped.set(old, lit);
    }
    return lit;
  };
  root.traverse((node) => {
    if (!(node instanceof Mesh) || keptUnlit(node)) return;
    const before = node.material as Material | Material[];
    node.material = Array.isArray(before) ? before.map(swap) : swap(before);
    if (node.name === 'Dashboard') {
      for (const m of Array.isArray(node.material) ? node.material : [node.material]) {
        if (m instanceof MeshLambertMaterial && !dashboard.has(m)) {
          dashboard.add(m);
          tintEmissiveByVertexColor(m);
        }
      }
    }
  });
  // A material shared with a kept-unlit mesh must survive; dispose only fully replaced ones.
  const stillUsed = new Set<Material>();
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    for (const m of Array.isArray(node.material) ? node.material : [node.material]) stillUsed.add(m);
  });
  for (const old of swapped.keys()) if (!stillUsed.has(old)) old.dispose();
  return {
    setEmissiveFloor(fraction) {
      for (const m of dashboard) m.emissive.copy(m.color).multiplyScalar(fraction);
    },
  };
}
