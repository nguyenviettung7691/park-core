import { Group, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Vec3Data, VehicleTelemetry } from '../contracts';
import type { ColliderBox } from '../runtime-types';
import { profiles } from '../vehicle/profiles';
import { createVehicleRig } from '../vehicle/rig';
import { addColliderBoxes, createWorld, prototypeSpawn, prototypeYard } from '../world/colliders';
import { bentHalfSize } from './lens';
import { distanceGuides, pathGuides as guidesAlong, placeReversingCamera, rearEndM, REVERSING_LENS, reversingSpot, type Spot } from './reversing-camera';
import { sampleTrajectory } from './trajectory';

const cars = Object.values(profiles);

const pathGuides = (telemetry: VehicleTelemetry, car: typeof cars[number], boxes: readonly ColliderBox[]) =>
  guidesAlong(telemetry, car, sampleTrajectory(telemetry, car, boxes));

function reversing(car: typeof cars[number], steeringWheelRad: number, headingRad = 0.7): VehicleTelemetry {
  return {
    simulationTimeS: 0, vehicleId: car.id, headingRad, signedSpeedMps: 0, totalSpeedMps: 0, angularSpeedRadps: 0,
    pose: {
      positionM: [3, car.centerOfMassHeightM, -8],
      rotation: [0, Math.sin(headingRad / 2), 0, Math.cos(headingRad / 2)],
    },
    steeringWheelRad, frontWheelAnglesRad: [0, 0], gear: 'R', parkingBrake: false, headlights: false, wipers: false,
    ignition: true, seatbelt: false, hazard: false, indicator: 'off', brake: 0,
  };
}

/** The same place worked out from the camera as it is put on a car that stands somewhere, turned. */
function throughCamera(car: typeof cars[number], [right, up, behind]: Vec3Data): [number, number] {
  const vehicle = new Group();
  vehicle.position.set(3, car.centerOfMassHeightM, -8);
  vehicle.rotation.y = 0.7;
  const camera = new PerspectiveCamera();
  placeReversingCamera(camera, vehicle, car);
  const point = new Vector3(right, up - car.centerOfMassHeightM, rearEndM(car) + behind)
    .applyQuaternion(vehicle.quaternion).add(vehicle.position).applyMatrix4(camera.matrixWorldInverse);
  const { straightness } = REVERSING_LENS;
  const [halfX, halfY] = bentHalfSize(REVERSING_LENS);
  const across = Math.hypot(point.x, point.y);
  const radius = Math.tan(straightness * Math.atan2(across, -point.z)) / straightness;
  return [0.5 - radius * point.x / across / halfX / 2, 0.5 - radius * point.y / across / halfY / 2];
}

describe.each(cars)('reversing camera of the $id', (car) => {
  it('shows the car\'s left on the left, and what is further away higher up', () => {
    expect(reversingSpot(car, -0.8, 1)![0]).toBeLessThan(0.5);
    expect(reversingSpot(car, 0.8, 1)![0]).toBeGreaterThan(0.5);
    const heights = [0, 0.5, 1.5, 3, 10].map((behind) => reversingSpot(car, 0, behind)![1]);
    expect(heights).toEqual([...heights].sort((a, b) => b - a));
  });

  it('puts a point where the camera on the car sees it', () => {
    for (const point of [[0.4, 0, 0.5], [-0.9, 1, 1.5], [1.2, 0.5, 3], [-2, 0.2, 6]] as const) {
      const [x, y] = throughCamera(car, point);
      const spot = reversingSpot(car, point[0], point[2], point[1])!;
      expect(spot[0]).toBeCloseTo(x, 9);
      expect(spot[1]).toBeCloseTo(y, 9);
    }
  });

  it('keeps every fixed line inside the picture, and the horizon too', () => {
    const guides = distanceGuides(car);
    expect(guides.map(({ zone, toM }) => [zone, toM])).toEqual([['red', 0.5], ['yellow', 1.5], ['green', 3]]);
    for (const { line, corner } of guides) {
      for (const [x, y] of [...line, corner]) {
        expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(1);
        expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(1);
      }
    }
    expect(reversingSpot(car, 0, 1000, 0.8)![1]).toBeGreaterThan(0);
  });

  it('bends its lines with the wheel, along the path estimate, and not at all with the wheel straight', () => {
    const straight = pathGuides(reversing(car, 0), car, []);
    const last = distanceGuides(car).at(-1)!;
    expect(straight.right).toHaveLength(31);
    expect(straight.right.at(-1)![0]).toBeCloseTo(last.corner[0], 6);
    expect(straight.right.at(-1)![1]).toBeCloseTo(last.corner[1], 6);
    // Positive steering is to the left: so is the way back.
    expect(pathGuides(reversing(car, 3), car, []).left.at(-1)![0]).toBeLessThan(straight.left.at(-1)![0] - 0.05);
    expect(pathGuides(reversing(car, -3), car, []).right.at(-1)![0]).toBeGreaterThan(straight.right.at(-1)![0] + 0.05);
  });

  it('ends its bending lines where the path estimate meets something', () => {
    const telemetry = reversing(car, 0, 0);
    const wall: ColliderBox = {
      id: 'wall', kind: 'obstacle', centerM: [3, 1, -8 + rearEndM(car) + 1.25 + 0.5], halfExtentsM: [3, 1, 0.5], yawRad: 0,
    };
    const guides = pathGuides(telemetry, car, [wall]);
    expect(guides.left).toHaveLength(sampleTrajectory(telemetry, car, [wall]).length);
    expect(guides.left).toHaveLength(13);
    expect(guides.left.at(-1)![1]).toBeCloseTo(reversingSpot(car, -car.mirrorWidthM / 2, 1.2)![1], 6);
  });

  it.each([-1, -0.5, 0, 0.5, 1])('bends its lines along the way the car then drives back, steering at %s', (steering) => {
    const STEP_S = 1 / 120;
    const world = createWorld();
    addColliderBoxes(world, prototypeYard);
    const rig = createVehicleRig(world, car);
    rig.settle(prototypeSpawn(car), 'R');
    const drive = (seconds: number, brake: number, each?: (telemetry: VehicleTelemetry) => boolean) => {
      for (let t = 0; t < seconds; t += STEP_S) {
        rig.applyInput({ source: 'gamepad', steering, throttle: 0, brake }, [], STEP_S);
        world.step(STEP_S);
        if (each?.(rig.snapshot(t).telemetry)) return;
      }
    };
    // The wheel is turned standing still; then the car creeps back with the wheel held.
    drive(3, 1);
    const start = rig.snapshot(0).telemetry;
    const guides = pathGuides(start, car, []);
    rig.applyInput({ source: 'gamepad', steering, throttle: 0, brake: 1 }, [{ type: 'toggle-parking-brake' }], STEP_S);

    const toLine = ([x, y]: Spot, line: readonly Spot[]) => Math.min(...line.slice(1).map((end, i) => {
      const [fromX, fromY] = line[i]!;
      const [dx, dy] = [end[0] - fromX, end[1] - fromY];
      const t = Math.min(1, Math.max(0, ((x - fromX) * dx + (y - fromY) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(x - fromX - t * dx, (y - fromY - t * dy) / REVERSING_LENS.aspect);
    }));
    let worst = 0, drivenM = 0;
    const [startX, , startZ] = start.pose.positionM;
    const cos = Math.cos(start.headingRad), sin = Math.sin(start.headingRad);
    drive(20, 0, ({ pose, headingRad }) => {
      const [x, , z] = pose.positionM;
      drivenM = Math.hypot(x - startX, z - startZ);
      for (const [side, line] of [[-1, guides.left], [1, guides.right]] as const) {
        const right = side * car.mirrorWidthM / 2, back = rearEndM(car);
        const cornerX = x + right * Math.cos(headingRad) + back * Math.sin(headingRad) - startX;
        const cornerZ = z - right * Math.sin(headingRad) + back * Math.cos(headingRad) - startZ;
        const spot = reversingSpot(car, cornerX * cos - cornerZ * sin, cornerX * sin + cornerZ * cos - back);
        if (spot) worst = Math.max(worst, toLine(spot, line));
      }
      return drivenM > 2.7;
    });
    expect(drivenM).toBeGreaterThan(2.7);
    // Of the picture's width: about 2 pixels.
    expect(worst).toBeLessThan(0.005);
  });
});
