import type { EnvironmentId, Vec3Data, VehicleProfile, VehicleTelemetry } from '../contracts';
import { updateParking } from '../lessons/parking';
import { collidersForEnvironment } from './colliders';
import { orientedRectangle, polygonsOverlap } from './footprint';
import { mapLayouts } from './maps/index';
import {
  colliderPolygon, inBand, manoeuvre, routeSamples, turningRadius, verticalExtent, type AxlePose,
} from './maps/layout-test-utils';
import { bayTarget, type PracticeBay } from './practice-bays';

/** How far from the bay the search looks for the road. */
const REACH_M = 24;
const LEG_M = 0.3;
const CELL_M = 0.15;
const CELL_RAD = Math.PI / 60;
const ROAD_OFF_M = 0.35;
const ROAD_OFF_RAD = Math.PI / 15;
/** A learner does not steer to the stop all the time. */
const EASY_TURN = 1.1;
const MOST_PLACES = 60_000;

const yawOfPose = ({ heading: [x, z] }: AxlePose) => Math.atan2(-x, -z);
const wrapped = (angleRad: number) => Math.atan2(Math.sin(angleRad), Math.cos(angleRad));

/** The car standing with its rear axle at `pose` on the floor `floorY`, secured as the parking rule asks. */
function standing(profile: VehicleProfile, { rear, heading }: AxlePose, floorY: number): VehicleTelemetry {
  const ahead = profile.frontWeightFraction * profile.wheelbaseM;
  const yawRad = Math.atan2(-heading[0], -heading[1]);
  return {
    pose: {
      positionM: [rear[0] + heading[0] * ahead, floorY + profile.centerOfMassHeightM, rear[1] + heading[1] * ahead],
      rotation: [0, Math.sin(yawRad / 2), 0, Math.cos(yawRad / 2)],
    },
    headingRad: yawRad, totalSpeedMps: 0, angularSpeedRadps: 0, signedSpeedMps: 0,
    gear: 'P', parkingBrake: true, ignition: false,
  } as unknown as VehicleTelemetry;
}

/** The middle of the car's outline, ahead of its rear axle. */
const middleAhead = (profile: VehicleProfile) => profile.bodySizeM[2] / 2 - profile.rearOverhangM;

const outlineAt = (profile: VehicleProfile, pose: AxlePose, widthM: number): readonly Vec3Data[] => {
  const ahead = middleAhead(profile);
  return orientedRectangle([pose.rear[0] + pose.heading[0] * ahead, 0, pose.rear[1] + pose.heading[1] * ahead],
    widthM / 2, profile.bodySizeM[2] / 2, yawOfPose(pose));
};

/** Where the car can stand in the bay by the parking rule of the drive: across it, and forward and back. */
export function placesInBay(id: EnvironmentId, bay: PracticeBay, profile: VehicleProfile): readonly AxlePose[] {
  const { centerM: [x, floorY, z], headingRad } = bay.region;
  const boxes = collidersForEnvironment(id);
  const curb = boxes.find((box) => box.id === bay.curbId) ?? null;
  const ahead = middleAhead(profile);
  const playM = bay.region.halfLengthM - profile.bodySizeM[2] / 2;
  const found: AxlePose[] = [];
  for (const yawRad of bay.eitherWay ? [headingRad, headingRad + Math.PI] : [headingRad]) {
    const heading = [-Math.sin(yawRad), -Math.cos(yawRad)] as const;
    for (let across = -0.3; across <= 0.301; across += 0.05) {
      for (const along of [0, -0.4, 0.4, -0.8, 0.8].map((share) => share * playM)) {
        const pose: AxlePose = {
          rear: [x + heading[0] * (along - ahead) - heading[1] * across, z + heading[1] * (along - ahead) + heading[0] * across],
          heading,
        };
        const target = bayTarget(bay, yawRad);
        if (updateParking(standing(profile, pose, floorY), profile, target, curb, 2, 0.1).complete) found.push(pose);
      }
    }
  }
  return found;
}

/**
 * Looks for a way to drive between the bay and the road, the map's `route`, which both cars can drive end to
 * end: from every place where the car is parked by the rules, over the ways it can roll, until it stands on the
 * route facing along it, clear of the bay. What a car can drive one way it can drive the other. Walls, pillars,
 * parked cars and motorbikes stop the mirrors, a kerb the body. Null when there is none.
 */
export function waysIn(id: EnvironmentId, bay: PracticeBay, profile: VehicleProfile):
  { readonly lengthM: number; readonly turnsBack: number } | null {
  const [bayX, floorY, bayZ] = bay.region.centerM;
  const near = (x: number, z: number, spareM = 0) => Math.hypot(x - bayX, z - bayZ) <= REACH_M + spareM;
  const solids = collidersForEnvironment(id)
    .filter((box) => box.kind !== 'ground' && near(box.centerM[0], box.centerM[2],
      Math.hypot(box.halfExtentsM[0], box.halfExtentsM[2]) + 4)
      && (box.kind === 'curb' ? Math.abs(box.centerM[1] - floorY) < 0.5
        : inBand(verticalExtent(box), floorY, profile.bodySizeM[1])))
    .map((box) => {
      const outline = colliderPolygon(box);
      return { outline, kerb: box.kind === 'curb', x: box.centerM[0], z: box.centerM[2],
        radiusM: Math.hypot(box.halfExtentsM[0], box.halfExtentsM[2]) };
    });
  const carRadiusM = Math.hypot(profile.mirrorWidthM, profile.bodySizeM[2]) / 2;
  const clear = (pose: AxlePose) => {
    const ahead = middleAhead(profile);
    const [x, z] = [pose.rear[0] + pose.heading[0] * ahead, pose.rear[1] + pose.heading[1] * ahead];
    let mirrors: readonly Vec3Data[] | null = null, body: readonly Vec3Data[] | null = null;
    return solids.every((solid) => {
      if (Math.hypot(solid.x - x, solid.z - z) > solid.radiusM + carRadiusM) return true;
      const car = solid.kerb ? body ??= outlineAt(profile, pose, profile.bodySizeM[0])
        : mirrors ??= outlineAt(profile, pose, profile.mirrorWidthM);
      return !polygonsOverlap(car, solid.outline);
    });
  };
  const road = routeSamples(mapLayouts[id].route, 0.3)
    .filter(({ x, y, z }) => Math.abs(y - floorY) < 0.2 && near(x, z));
  const bayOutline = orientedRectangle(bay.region.centerM, bay.region.halfWidthM, bay.region.halfLengthM,
    bay.region.headingRad);
  const onRoad = (pose: AxlePose) => road.some(({ x, z, yawRad }) =>
    Math.hypot(x - pose.rear[0], z - pose.rear[1]) < ROAD_OFF_M
    && Math.abs(wrapped(yawRad - yawOfPose(pose))) < ROAD_OFF_RAD)
    && !polygonsOverlap(outlineAt(profile, pose, profile.mirrorWidthM), bayOutline);
  // Every metre will do to tell how far it still is.
  const marks = road.filter((_, index) => index % 4 === 0 || index === road.length - 1);
  const toRoadM = (pose: AxlePose) => {
    const poseYawRad = yawOfPose(pose);
    let least = Infinity;
    for (const { x, z, yawRad } of marks) {
      const offM = Math.hypot(x - pose.rear[0], z - pose.rear[1]);
      if (offM < least) least = Math.min(least, offM + 2 * Math.abs(wrapped(yawRad - poseYawRad)));
    }
    return least;
  };
  const keyOf = (pose: AxlePose) => `${Math.round(pose.rear[0] / CELL_M)},${Math.round(pose.rear[1] / CELL_M)},${
    Math.round(wrapped(yawOfPose(pose)) / CELL_RAD)}`;

  interface Place { readonly pose: AxlePose; readonly drivenM: number; readonly way: -1 | 0 | 1; readonly turnsBack: number }
  const easy = { ...profile, steeringRatio: profile.steeringRatio * EASY_TURN };
  if (!(turningRadius(easy) > turningRadius(profile))) throw new Error('A larger steering ratio turns less');
  // Places by how far they promise to be, in buckets of 0.25 m.
  const waiting: Place[][] = [];
  const put = (place: Place) => {
    const bucket = Math.floor((place.drivenM * 0.5 + place.turnsBack + toRoadM(place.pose)) * 4);
    (waiting[bucket] ??= []).push(place);
  };
  const seen = new Set<string>();
  for (const pose of placesInBay(id, bay, profile)) if (clear(pose)) put({ pose, drivenM: 0, way: 0, turnsBack: 0 });
  for (let looked = 0; looked < MOST_PLACES;) {
    const bucket = waiting.findIndex((places) => places !== undefined && places.length > 0);
    if (bucket < 0) return null;
    const place = waiting[bucket]!.pop()!;
    const key = keyOf(place.pose);
    if (seen.has(key)) continue;
    seen.add(key);
    looked += 1;
    if (onRoad(place.pose)) return { lengthM: place.drivenM, turnsBack: place.turnsBack };
    for (const way of [1, -1] as const) {
      for (const steer of ['straight', 'left', 'right'] as const) {
        const poses = manoeuvre(easy, place.pose, [[steer, way * LEG_M]], LEG_M / 3);
        const pose = poses.at(-1)!;
        if (!near(...pose.rear) || seen.has(keyOf(pose)) || !poses.every(clear)) continue;
        put({ pose, drivenM: place.drivenM + LEG_M, way,
          turnsBack: place.turnsBack + (place.way !== 0 && place.way !== way ? 1 : 0) });
      }
    }
  }
  return null;
}
