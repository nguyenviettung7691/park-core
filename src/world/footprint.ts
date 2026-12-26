import type { Vec3Data } from '../contracts';

export function orientedRectangle(
  centerM: Vec3Data,
  halfWidthM: number,
  halfLengthM: number,
  yawRad: number,
): readonly [Vec3Data, Vec3Data, Vec3Data, Vec3Data] {
  const cos = Math.cos(yawRad), sin = Math.sin(yawRad);
  const local = [
    [-halfWidthM, -halfLengthM],
    [halfWidthM, -halfLengthM],
    [halfWidthM, halfLengthM],
    [-halfWidthM, halfLengthM],
  ] as const;
  return [
    [centerM[0] + cos * local[0][0] + sin * local[0][1], centerM[1],
      centerM[2] - sin * local[0][0] + cos * local[0][1]],
    [centerM[0] + cos * local[1][0] + sin * local[1][1], centerM[1],
      centerM[2] - sin * local[1][0] + cos * local[1][1]],
    [centerM[0] + cos * local[2][0] + sin * local[2][1], centerM[1],
      centerM[2] - sin * local[2][0] + cos * local[2][1]],
    [centerM[0] + cos * local[3][0] + sin * local[3][1], centerM[1],
      centerM[2] - sin * local[3][0] + cos * local[3][1]],
  ];
}

export function polygonsOverlap(
  first: readonly Vec3Data[],
  second: readonly Vec3Data[],
): boolean {
  // Separating axes: the edges of the two outlines' points taken as one list.
  const n = first.length + second.length;
  const pointAt = (k: number) => (k < first.length ? first[k] : second[k - first.length]);
  for (let k = 0; k < n; k += 1) {
    const point = pointAt(k), next = pointAt((k + 1) % n);
    const axisX = -(next[2] - point[2]), axisZ = next[0] - point[0];
    let firstMin = Infinity, firstMax = -Infinity, secondMin = Infinity, secondMax = -Infinity;
    for (const [x, , z] of first) {
      const along = x * axisX + z * axisZ;
      firstMin = Math.min(firstMin, along);
      firstMax = Math.max(firstMax, along);
    }
    for (const [x, , z] of second) {
      const along = x * axisX + z * axisZ;
      secondMin = Math.min(secondMin, along);
      secondMax = Math.max(secondMax, along);
    }
    if (!(firstMax >= secondMin - 1e-8 && secondMax >= firstMin - 1e-8)) return false;
  }
  return true;
}
