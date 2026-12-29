import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Gear } from '../contracts';
import { deriveVehicleAssetContract } from '../vehicle/asset-contract';
import { profiles } from '../vehicle/profiles';
import { screenShows, type ScreenShows } from './dash-screen';
import { headEyeLocal, ZERO_SEAT, type SeatOffset } from './head-pose';
import { distanceGuides } from './reversing-camera';

describe('what the camera screen shows (#201)', () => {
  const gears: readonly Gear[] = ['P', 'R', 'N', 'D'];
  it.each([
    [false, false, { P: 'none', R: 'none', N: 'none', D: 'none' }],
    [true, false, { P: 'overhead', R: 'overhead', N: 'overhead', D: 'overhead' }],
    [false, true, { P: 'none', R: 'reversing', N: 'none', D: 'none' }],
    [true, true, { P: 'overhead', R: 'reversing', N: 'overhead', D: 'overhead' }],
  ] as const satisfies readonly (readonly [boolean, boolean, Record<Gear, ScreenShows>])[])(
    'with the 360° camera %s and the reversing camera %s', (overhead, reversing, expected) => {
      for (const gear of gears) {
        expect(screenShows({ ignition: true, gear }, { overhead, reversing }), gear).toBe(expected[gear]);
        expect(screenShows({ ignition: false, gear }, { overhead, reversing }), `${gear}, engine off`).toBe('off');
      }
    });
});

describe.each(['sedan', 'cuv'] as const)('the camera screen from the seat of the %s', (id) => {
  const contract = deriveVehicleAssetContract(profiles[id]);
  const { positionM, rotation, halfSizeM } = contract.cameraScreen;
  /** Where the window shows a place of the screen, from 0 to 1 from the top left of each. */
  const inWindow = (seat: SeatOffset, [x, y]: readonly [number, number]) => {
    const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 100);
    camera.position.set(...headEyeLocal(contract.driverEyeLocalM, seat, 0, contract.headClearance));
    camera.updateMatrixWorld(true);
    const at = new Vector3((2 * x - 1) * halfSizeM[0], (1 - 2 * y) * halfSizeM[1], 0)
      .applyQuaternion(new Quaternion(...rotation)).add(new Vector3(...positionM)).project(camera);
    return { x: (at.x + 1) / 2, y: (1 - at.y) / 2 };
  };

  it('is whole in the window from the default seat, and large enough to read', () => {
    const [topLeft, topRight, bottomLeft, bottomRight] = ([[0, 0], [1, 0], [0, 1], [1, 1]] as const)
      .map((corner) => inWindow(ZERO_SEAT, corner)) as [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }];
    for (const { x, y } of [topLeft, topRight, bottomLeft, bottomRight]) {
      expect(Math.min(x, y, 1 - x, 1 - y)).toBeGreaterThan(0);
    }
    // In a window of 1280 by 720.
    expect((topRight.x - topLeft.x) * 1280).toBeGreaterThan(240);
    expect((bottomLeft.y - topLeft.y) * 720).toBeGreaterThan(180);
  });

  it('shows every distance line, with its label, from any seat', () => {
    const { foreAft, height } = contract.seatRangeM;
    for (const foreAftM of foreAft) for (const heightM of height) {
      for (const { zone, corner } of distanceGuides(profiles[id])) {
        // Half a label's height lower than the line across.
        const { y } = inWindow({ foreAftM, heightM }, [corner[0], corner[1] + 0.035]);
        expect(y, `${zone} from ${foreAftM}, ${heightM}`).toBeLessThan(1);
      }
    }
  });
});
