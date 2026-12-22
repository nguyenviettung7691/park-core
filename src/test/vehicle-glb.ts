import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Group } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { VehicleId } from '../contracts';

/** The shipped vehicle model, parsed from disk. */
export async function loadVehicleGlb(id: VehicleId): Promise<Group> {
  const file = readFileSync(resolve(`public/assets/vehicles/${id}.glb`));
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  return (await new GLTFLoader().parseAsync(bytes, '')).scene;
}
