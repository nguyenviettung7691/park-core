import {
  AdditiveBlending, Box3, BufferGeometry, DataTexture, Group, LinearFilter, Material, Matrix4, Mesh,
  MeshBasicMaterial, Object3D, PlaneGeometry, RGBAFormat, Sprite, SpriteMaterial, SpotLight,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Indicator, VehicleId } from '../contracts';
import { profiles } from '../vehicle/profiles';
import { makeLit } from './lit-materials';
import { mergeShell } from './merge-shell';
import { instanceParts } from './part-instances';

/** Turn-lamp flash rate: on for half of each 1 / BLINK_HZ period. */
export const BLINK_HZ = 1.5;

const HEADLAMP_COLOR = '#fff4d6';
const HEADLAMP_SIZE_M: readonly [number, number] = [0.3, 0.12];
const HEADLAMP_INSET_M = 0.3;
const HEADLAMP_HEIGHT_M = 0.65;
const HEADLAMP_PROUD_M = 0.01;

// One combined beam standing in for the learner's two lamps (weather-scene.ts: 2 x 400, 0.45 rad,
// penumbra 0.4, 1.4 m apart). Angle 0.5 gives the same ~11 m wide pool at 10 m as their union;
// the wider penumbra stands in for its soft overlapping edge. Intensity sits below 2 x 400 because
// an oncoming pool is seen whole (the learner's car hides part of its own) and 800 saturated it.
const BEAM_COLOR = 0xfff2dc;
const BEAM_INTENSITY = 650;
const BEAM_DISTANCE_M = 40;
const BEAM_ANGLE_RAD = 0.5;
const BEAM_PENUMBRA = 0.55;
const BEAM_AIM_DOWN_RAD = (3 * Math.PI) / 180;
const BEAM_AIM_M = 10;
// The beam casts no shadow, so one close behind the learner shines through the body and turns the
// cabin white. From this gap (car centres about 12 m apart) it weakens with the square of the gap,
// which keeps the light on the learner's tail as it is there: about 20 at queueing distance.
const FADE_GAP_M = 7.4;
// Whose beam that is: a car in the learner's lane, facing its tail. Each pair is where that stops and
// starts to hold, wide enough that nothing jumps as a car passes or turns.
const FADE_SIDE_M: readonly [number, number] = [2.6, 1.6];
const FADE_FACING_COS: readonly [number, number] = [0.3, 0.7];
// A car turning towards the learner's side shines through it too. Its beam weakens alike while it points
// across the learner's car (sideways part of its heading) and at it (cosine of the angle to its middle),
// so an oncoming car and one going by ahead keep theirs.
const FADE_ACROSS: readonly [number, number] = [0.3, 0.6];
const FADE_AIM_COS: readonly [number, number] = [0.7, 0.88];
// For the same reason a beam on another storey shines through the floor. By this height between the
// lamps and the learner it is out; a car on the learner's own ramp is nearer than that.
const STOREY_APART_M: readonly [number, number] = [2.6, 2];
const GLARE_SIZE_M = 0.9;
const GLARE_PROUD_M = 0.05;
const GLARE_POWER = 2;
const GLARE_TEXTURE_PX = 64;

let glareTexture: DataTexture | undefined;
/** Soft radial falloff, generated once and shared by every glare sprite. */
function sharedGlareTexture(): DataTexture {
  if (glareTexture) return glareTexture;
  const data = new Uint8Array(GLARE_TEXTURE_PX * GLARE_TEXTURE_PX * 4);
  for (let y = 0; y < GLARE_TEXTURE_PX; y++) {
    for (let x = 0; x < GLARE_TEXTURE_PX; x++) {
      const r = Math.hypot((x + 0.5) / GLARE_TEXTURE_PX * 2 - 1, (y + 0.5) / GLARE_TEXTURE_PX * 2 - 1);
      const falloff = Math.max(0, 1 - r);
      const value = Math.round(255 * falloff * falloff);
      const at = (y * GLARE_TEXTURE_PX + x) * 4;
      data[at] = 255; data[at + 1] = 244; data[at + 2] = 214; data[at + 3] = value;
    }
  }
  glareTexture = new DataTexture(data, GLARE_TEXTURE_PX, GLARE_TEXTURE_PX, RGBAFormat);
  glareTexture.magFilter = LinearFilter;
  glareTexture.minFilter = LinearFilter;
  glareTexture.needsUpdate = true;
  return glareTexture;
}

/** 1 when the camera looks straight into the lamp, fading fast side-on, 0 from behind. */
export function glareFacing(lampForward: Vector3, toCamera: Vector3): number {
  const dot = lampForward.clone().normalize().dot(toCamera.clone().normalize());
  return Math.max(0, dot) ** GLARE_POWER;
}

/** 0 at `from`, 1 at `to` (which may be the lower), and smooth between. */
function ease(value: number, [from, to]: readonly [number, number]): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/**
 * Beam strength for a lamp at `lamp` facing `forward`, both in the learner's frame (nose to −z).
 * `aboveM` is its true height over the learner, whose frame tilts on a ramp.
 */
function beamIntensity(lamp: Vector3, forward: Vector3, aboveM: number, learnerLengthM: number): number {
  const near = (gapM: number) => Math.min(1, Math.max(0, gapM) / FADE_GAP_M) ** 2;
  const behind = ease(lamp.z, [0, learnerLengthM / 2]) * ease(Math.abs(lamp.x), FADE_SIDE_M)
    * ease(-forward.z, FADE_FACING_COS);
  const awayM = Math.hypot(lamp.x, lamp.z);
  const aimCos = awayM === 0 ? 1 : -(lamp.x * forward.x + lamp.z * forward.z) / awayM;
  const across = ease(Math.abs(forward.x), FADE_ACROSS) * ease(aimCos, FADE_AIM_COS);
  return BEAM_INTENSITY * ease(Math.abs(aboveM), STOREY_APART_M)
    * (1 - behind * (1 - near(lamp.z - learnerLengthM / 2)))
    * (1 - across * (1 - near(awayM - learnerLengthM / 2)));
}

const WHEELS = ['WheelFL', 'WheelFR', 'WheelRL', 'WheelRR'] as const;
const WIPER_ARMS = ['WiperArmLeft', 'WiperArmRight'];
const LIT_LAMPS = ['BrakeLampsLit', 'ReverseLampsLit', 'TurnSignalLeftLit', 'TurnSignalRightLit'];

export interface NpcCarPose {
  readonly strideM: number;
  readonly steerRad: number;
  readonly braking: boolean;
  /** Backing out tail first. */
  readonly reversing: boolean;
  readonly indicator: Indicator;
}

/** The learner's car as it is drawn: its root (centred on the body, nose towards −z) and length. */
export interface LearnerBody {
  readonly root: Object3D;
  readonly lengthM: number;
}

export interface NpcCar {
  /** Base at y = 0, centred on the actor box, nose towards −z. */
  readonly root: Group;
  /** One combined headlight beam (hidden until the headlights are on). */
  readonly beam: SpotLight;
  /** Place the car first: with a `learner`, the beam weakens close behind it and is out on another storey. */
  update(pose: NpcCarPose, headlights: boolean, timeS: number, learner?: LearnerBody): void;
}

/**
 * A true-proportion NPC car: the template's exterior and wheels, scaled uniformly to the
 * model's body length. Wheels spin about their axle inside a steer pivot, so roll and steer
 * compose. To cost few draw calls the fixed shell is one mesh, and the wheels and the wiper arms
 * are one instanced mesh each, whose copies follow the named nodes. Lamps are meshes; the
 * headlights add one combined `SpotLight` beam (mirroring the learner's lamps) and two additive
 * glare sprites that fade with the viewing angle. All materials are made light-receiving so
 * either model's body picks up other cars' beams.
 */
export function createNpcCar(template: Object3D, model: VehicleId): NpcCar {
  const profile = profiles[model];
  const [bodyWidthM, , bodyLengthM] = profile.bodySizeM;
  const root = new Group();
  root.name = `npc-${model}`;
  const shape = new Group();
  const geometries = new Map<BufferGeometry, BufferGeometry>();
  const materials = new Map<Material, Material>();
  function ownMaterial(material: Material): Material {
    let copy = materials.get(material);
    if (!copy) {
      copy = material.clone();
      materials.set(material, copy);
    }
    return copy;
  }
  function cloneOwned(name: string): Object3D {
    const source = template.getObjectByName(name);
    if (!source) throw new Error(`Missing NPC car template node: ${name}`);
    const clone = source.clone(true);
    clone.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const sourceGeometry: BufferGeometry = node.geometry;
      const geometry = geometries.get(sourceGeometry) ?? sourceGeometry.clone();
      geometries.set(sourceGeometry, geometry);
      node.geometry = geometry;
      node.material = Array.isArray(node.material)
        ? node.material.map(ownMaterial) : ownMaterial(node.material);
    });
    return clone;
  }

  shape.add(cloneOwned('Exterior'));
  // Each wheel sits in a pivot at its hub: the pivot yaws (steer), the wheel spins about x.
  const steerPivots: Object3D[] = [];
  for (const name of WHEELS) {
    const wheel = cloneOwned(name);
    const pivot = new Group();
    pivot.name = `${name}Pivot`;
    pivot.position.copy(wheel.position);
    wheel.position.set(0, 0, 0);
    pivot.add(wheel);
    shape.add(pivot);
    if (name === 'WheelFL' || name === 'WheelFR') steerPivots.push(pivot);
  }

  const glazing = shape.getObjectByName('ParkedGlazing');
  if (glazing) glazing.visible = true;
  const exteriorGlazing = shape.getObjectByName('ExteriorGlazing');
  if (exteriorGlazing) exteriorGlazing.visible = false;
  // Lit lamp panels start hidden and stay out of the bounds fit (Box3.setFromObject counts
  // hidden children; outboard panels would rescale the car).
  const lamps: { lamp: Object3D; parent: Object3D }[] = [];
  for (const name of LIT_LAMPS) {
    const lamp = shape.getObjectByName(name);
    if (!lamp?.parent) continue;
    lamp.visible = false;
    lamps.push({ lamp, parent: lamp.parent });
    lamp.removeFromParent();
  }
  const bounds = new Box3().setFromObject(shape);
  for (const { lamp, parent } of lamps) parent.add(lamp);
  mergeShell(shape, [...WHEELS, ...WIPER_ARMS]);
  const meshes = (names: readonly string[]) => names.map((name) => shape.getObjectByName(name))
    .filter((node): node is Mesh<BufferGeometry, Material> => node instanceof Mesh);
  instanceParts(shape, meshes(WHEELS), 'Wheels');
  instanceParts(shape, meshes(WIPER_ARMS), 'WiperArms');
  const wheels = WHEELS.map((name) => shape.getObjectByName(name)!);
  const size = bounds.getSize(new Vector3());
  if ([size.x, size.y, size.z].some((value) => !Number.isFinite(value) || value <= 0)) {
    throw new Error('Invalid NPC car template bounds');
  }
  const scale = bodyLengthM / size.z;
  shape.scale.setScalar(scale);
  shape.position.set(-(bounds.min.x + bounds.max.x) / 2 * scale, -bounds.min.y * scale,
    -(bounds.min.z + bounds.max.z) / 2 * scale);
  root.add(shape);

  // Both panels are one mesh: they switch together, so they cost one draw call.
  const headlamps = new Mesh(mergeGeometries([-1, 1].map((side) =>
    new PlaneGeometry(...HEADLAMP_SIZE_M).rotateY(Math.PI) // faces −z
      .translate(side * (bodyWidthM / 2 - HEADLAMP_INSET_M), HEADLAMP_HEIGHT_M, -bodyLengthM / 2 - HEADLAMP_PROUD_M))),
  new MeshBasicMaterial({ color: HEADLAMP_COLOR }));
  headlamps.name = 'HeadlampsLit';
  headlamps.visible = false;
  root.add(headlamps);

  const forward = new Vector3();
  const lampAt = new Vector3();
  const toCamera = new Vector3();
  const glares: Sprite[] = [];
  for (const side of [-1, 1]) {
    const material = new SpriteMaterial({
      map: sharedGlareTexture(), blending: AdditiveBlending, depthWrite: false, depthTest: true,
      fog: true, transparent: true, opacity: 0,
    });
    const sprite = new Sprite(material);
    sprite.name = side < 0 ? 'NpcGlareLeft' : 'NpcGlareRight';
    sprite.scale.setScalar(GLARE_SIZE_M);
    // Proud of the depth-writing lamp panels so the halo's bright centre never z-fights them.
    sprite.position.set(side * (bodyWidthM / 2 - HEADLAMP_INSET_M), HEADLAMP_HEIGHT_M,
      -bodyLengthM / 2 - GLARE_PROUD_M);
    sprite.visible = false;
    // Per rendering camera (mirror and overhead passes share this scene).
    sprite.onBeforeRender = (_renderer, _scene, camera) => {
      forward.set(0, 0, -1).transformDirection(root.matrixWorld);
      sprite.getWorldPosition(lampAt);
      toCamera.copy(camera.position).sub(lampAt);
      material.opacity = toCamera.lengthSq() === 0 ? 0 : glareFacing(forward, toCamera);
    };
    glares.push(sprite);
    root.add(sprite);
  }

  const beam = new SpotLight(BEAM_COLOR, BEAM_INTENSITY, BEAM_DISTANCE_M, BEAM_ANGLE_RAD,
    BEAM_PENUMBRA);
  beam.name = 'NpcHeadlightBeam';
  beam.visible = false;
  beam.position.set(0, HEADLAMP_HEIGHT_M, -bodyLengthM / 2);
  const beamTarget = new Object3D();
  beamTarget.name = 'NpcHeadlightBeamTarget';
  beamTarget.position.set(0, HEADLAMP_HEIGHT_M - BEAM_AIM_M * Math.tan(BEAM_AIM_DOWN_RAD),
    -bodyLengthM / 2 - BEAM_AIM_M);
  beam.target = beamTarget;
  root.add(beam, beamTarget);
  makeLit(root);

  const beamFrom = new Vector3();
  const beamForward = new Vector3();
  const toLearner = new Matrix4();
  function intensityNear({ root: learnerRoot, lengthM }: LearnerBody): number {
    learnerRoot.updateWorldMatrix(true, false);
    toLearner.copy(learnerRoot.matrixWorld).invert();
    const aboveM = beam.getWorldPosition(beamFrom).y - learnerRoot.matrixWorld.elements[13]!;
    beamFrom.applyMatrix4(toLearner);
    beamForward.set(0, 0, -1).transformDirection(root.matrixWorld).transformDirection(toLearner);
    return beamIntensity(beamFrom, beamForward, aboveM, lengthM);
  }

  const brake = shape.getObjectByName('BrakeLampsLit');
  const reverse = shape.getObjectByName('ReverseLampsLit');
  const turnLeft = shape.getObjectByName('TurnSignalLeftLit');
  const turnRight = shape.getObjectByName('TurnSignalRightLit');
  return {
    root,
    beam,
    update(pose, headlights, timeS, learner) {
      const spin = -pose.strideM / profile.tireRadiusM;
      for (const wheel of wheels) wheel.rotation.x = spin;
      for (const pivot of steerPivots) pivot.rotation.y = pose.steerRad;
      if (brake) brake.visible = pose.braking;
      if (reverse) reverse.visible = pose.reversing;
      const flashOn = Math.floor(timeS * BLINK_HZ * 2) % 2 === 0;
      if (turnLeft) turnLeft.visible = pose.indicator === 'left' && flashOn;
      if (turnRight) turnRight.visible = pose.indicator === 'right' && flashOn;
      headlamps.visible = headlights;
      beam.visible = headlights;
      if (headlights) beam.intensity = learner ? intensityNear(learner) : BEAM_INTENSITY;
      for (const glare of glares) glare.visible = headlights;
    },
  };
}
