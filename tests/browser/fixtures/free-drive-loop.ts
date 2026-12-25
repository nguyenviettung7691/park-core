import type { AppObservation } from '../../../src/app-observation';
import type { Vec3Data, VehicleTelemetry } from '../../../src/contracts';
import { profiles } from '../../../src/vehicle/profiles';
import type { RenderStats } from '../frames';
import { steerAlong } from '../steering';
import type {} from '../lesson-driver';

// Runs inside the page (free-drive-driver.ts imports it there): the pad answers each telemetry reading in
// the frame that shows it, however slowly the runner draws frames or answers the test.

export interface FreeDriveEnd {
  /** What the app paused for, or null when the drive ended at the line's end. */
  readonly paused: string | null;
  /** Where the car stopped, or its last reading when the line ended. */
  readonly positionM: readonly number[];
}

export interface FreeDrivePlan {
  /** The line for the rear axle, going forwards; null backs straight up instead. */
  readonly route: readonly Vec3Data[] | null;
  readonly speedMps: number;
  readonly lookaheadSamples: number;
  /** Simulated seconds from the first reading on. */
  readonly limitS: number;
  /** Wall time without an end after which the drive counts as stalled. */
  readonly hangMs: number;
}

/**
 * Where the car is when the app pauses: a pause sends no reading, and the last one can be metres back on a
 * slow runner, so this goes on from it at its speed and heading for the time simulated since.
 */
function stoppedAt({ pose, headingRad, signedSpeedMps, simulationTimeS }: VehicleTelemetry): Vec3Data {
  const stats = (window as unknown as { __parkCoreRenderStats(): RenderStats }).__parkCoreRenderStats();
  const alongM = signedSpeedMps * (stats.simulationS - simulationTimeS);
  const [x, y, z] = pose.positionM;
  return [x - Math.sin(headingRad) * alongM, y, z - Math.cos(headingRad) * alongM];
}

/** Drives the sedan, already in gear with the parking brake off, until the app pauses or the line ends. */
export function runFreeDrive({ route, speedMps, lookaheadSamples, limitS, hangMs }: FreeDrivePlan): Promise<FreeDriveEnd> {
  return new Promise((resolve, reject) => {
    const pad = window.lessonPad;
    const set = (index: number, value: number) => {
      pad.buttons[index] = { value, pressed: value > 0.5, touched: value > 0 };
    };
    const press = (steering: number, throttle: number, brake: number) => {
      pad.axes[0] = steering;
      set(7, throttle);
      set(6, brake);
    };
    let near = 0;
    let startS: number | null = null;
    let last: VehicleTelemetry | null = null;
    const finish = (done: () => void) => {
      clearTimeout(hang);
      window.removeEventListener('park-core:observation', onObservation);
      press(0, 0, 0);
      done();
    };
    const end = (paused: string | null) => finish(() => resolve({
      paused, positionM: !last ? [] : paused === null ? last.pose.positionM : stoppedAt(last),
    }));
    const fail = (what: string) => finish(() => reject(new Error(`${what}, at ${last?.pose.positionM.join(', ')}`)));
    const hang = setTimeout(() => fail('the free drive stalled'), hangMs);
    const onObservation = (raw: Event) => {
      const event = (raw as CustomEvent<AppObservation>).detail;
      if (event.kind === 'paused') { end(event.reason); return; }
      if (event.kind === 'closed') { fail('the drive closed'); return; }
      if (event.kind !== 'telemetry') return;
      last = event.telemetry;
      startS ??= last.simulationTimeS;
      let axis = 0;
      if (route) {
        // Past the line's end it steers for the last point.
        ({ near, axis } = steerAlong(route, near, last, profiles.sedan, lookaheadSamples));
        if (near === route.length - 1) { end(null); return; }
      }
      if (last.simulationTimeS - startS > limitS) { fail(`still driving after ${limitS} simulated seconds`); return; }
      const alongMps = Math.abs(last.signedSpeedMps);
      // Half throttle does not climb a 1:8 ramp from a crawl.
      press(axis, Math.min(1, Math.max(0, 2 * (speedMps - alongMps))), alongMps > speedMps + 0.5 ? 0.3 : 0);
    };
    window.addEventListener('park-core:observation', onObservation);
    // A pause between the caller's last look and this listener sends no event any more.
    const paused = window.parkObs.pausedFor();
    if (paused !== null) finish(() => reject(new Error(`paused (${paused}) before the drive began`)));
  });
}
