import { WebGLRenderer } from 'three';
import { createCarStage } from '../../../src/render/car-stage';
import { loadVehicle } from '../../../src/world/assets';

/*
 * The menu's car as the turning preview first shows it, for `npm run menu:pictures` (#133):
 * `?vehicle=sedan|cuv`. `#state` reads "ready", or what went wrong.
 */

const state = document.querySelector('#state')!;

async function draw() {
  const vehicle = new URLSearchParams(location.search).get('vehicle');
  if (vehicle !== 'sedan' && vehicle !== 'cuv') throw new Error('Invalid vehicle');
  const canvas = document.querySelector<HTMLCanvasElement>('#car')!;
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(800, 450);
  const stage = createCarStage();
  stage.resize(800, 450);
  stage.setCar(await loadVehicle(vehicle, new AbortController().signal));
  renderer.render(stage.scene, stage.camera);
}

draw().then(() => { state.textContent = 'ready'; }, (error: unknown) => { state.textContent = String(error); });
