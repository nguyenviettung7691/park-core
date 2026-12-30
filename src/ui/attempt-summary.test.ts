// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { AttemptSummary, CompletedAttemptRecord } from '../contracts';
import { vi } from '../messages';
import {
  factRows, failureText, historyStatusText, metricRows, observationChecks, recordLabel, summaryRows,
} from './attempt-summary';
import { collidersForEnvironment } from '../world/colliders';

const summary: AttemptSummary = {
  stageId: 1,
  vehicleId: 'sedan',
  outcome: 'fail',
  failureReason: 'missed-observation',
  obstacleId: 'stage1-parked-left',
  elapsedSimulationS: 12.34,
  closestSampledClearanceM: 0.456,
  peakSpeedMps: 2.5,
  directionChanges: 3,
  curbTouches: 1,
  nearMisses: [{ actorId: 'car-1', atS: 2 }, { actorId: 'ped-1', atS: 4 }],
  observations: [
    { moment: 'reverse', atS: 3, side: null,
      performed: ['mirror-rear', 'mirror-left', 'mirror-right', 'rear-window'], missed: [] },
    { moment: 'reverse', atS: 8, side: null,
      performed: ['mirror-rear'], missed: ['mirror-left', 'mirror-right', 'rear-window'] },
  ],
  acknowledgedStepIds: [],
  usedAids: ['chase', '360', 'reversing-camera', 'help'],
};

const FIRST = `✓ ${vi.observationMirrorRear} · ✓ ${vi.observationMirrorLeft} · ✓ ${vi.observationMirrorRight} · ✓ ${vi.observationRearWindow}`;
const SECOND = `✓ ${vi.observationMirrorRear} · ✗ ${vi.observationMirrorLeft} · ✗ ${vi.observationMirrorRight} · ✗ ${vi.observationRearWindow}`;
const FAILURE = `${vi.failureMissedObservation}: ${vi.observationMirrorLeft}, ${vi.observationMirrorRight}, ${vi.observationRearWindow}`;

describe('the rows of a free drive (#204)', () => {
  it('are those of a lesson without its steps, outcome and checks', () => {
    const lesson = summaryRows({ ...summary, observations: [], obstacleId: null, outcome: 'success', failureReason: null });
    expect(factRows(summary)).toEqual(lesson.filter(([label]) => label !== vi.historyAcknowledged));
  });
});

describe('attempt summary', () => {
  const obstacleLabel = (obstacleId: string) =>
    summaryRows({ ...summary, obstacleId }).find((row) => row[0] === vi.historyObstacle)![1];

  it('names the lesson maps\' solids instead of a generic obstacle', () => {
    expect(obstacleLabel('alley-parked-car')).toBe(vi.obstacleParkedCar);
    expect(obstacleLabel('alley-house-c4')).toBe(vi.obstacleBuilding);
    expect(obstacleLabel('alley-block-n1')).toBe(vi.obstacleBuilding);
    expect(obstacleLabel('alley-gate-a')).toBe(vi.obstacleWall);
    expect(obstacleLabel('alley-bike-a1')).toBe(vi.obstacleMotorbike);
    expect(obstacleLabel('alley-stall-tea')).toBe('Quán trà đá');
    expect(obstacleLabel('alley-plants-w')).toBe('Chậu cây');
    expect(obstacleLabel('alley-shrine')).toBe('Cây hương thờ');
    expect(obstacleLabel('alley-pole-a')).toBe(vi.obstaclePole);
    expect(obstacleLabel('park-tree-n3')).toBe(vi.obstacleTree);
    for (const [id, label] of [['park-banyan', 'Thân cây'], ['park-pond-ne', 'Bờ hồ sen'], ['park-lotus-e', 'Bờ hồ sen'],
      ['park-platform', 'Sàn câu cá'], ['park-pavilion-floor', 'Chòi nghỉ'], ['park-pavilion-column-sw', 'Chòi nghỉ'],
      ['park-cart-juice', 'Xe hàng rong'], ['park-cafe-juice', 'Bàn ghế quán nước'], ['park-exercise-bars', 'Dụng cụ tập thể dục'],
      ['park-lamp-nw', 'Cột đèn'], ['park-sign-name', 'Biển công viên'], ['park-sign-map', 'Biển công viên'],
      ['park-bin-n', 'Thùng rác'], ['park-bench-pond', 'Ghế công viên'], ['park-plants-lawn', 'Bồn hoa'],
      ['park-shrub-sw', 'Hàng rào cây'], ['park-temple-gate', 'Cổng đền'], ['park-grove-nw', 'Hàng rào cây']] as const) {
      expect(obstacleLabel(id), id).toBe(label);
    }
    expect(obstacleLabel('park-prop-rock-2')).toBe(vi.obstacleRock);
    expect(obstacleLabel('carpark-pillar-e-sw')).toBe(vi.obstaclePillar);
    expect(obstacleLabel('carpark-parapet-l0-east')).toBe(vi.obstacleParapet);
    expect(obstacleLabel('carpark-ramp-1-parapet')).toBe(vi.obstacleParapet);
    expect(obstacleLabel('carpark-ramp-1')).toBe(vi.obstacleRamp);
    expect(obstacleLabel('carpark-ramp-down-2')).toBe(vi.obstacleRamp);
    expect(obstacleLabel('carpark-ramp-down-2-parapet')).toBe(vi.obstacleParapet);
    expect(obstacleLabel('carpark-parapet-l0-east-lesson')).toBe(vi.obstacleParapet);
    expect(obstacleLabel('carpark-ramp-down-end-wall')).toBe(vi.obstacleCarparkWall);
    expect(obstacleLabel('carpark-front-over-in')).toBe(vi.obstacleBuilding);
    expect(obstacleLabel('carpark-house-over')).toBe(vi.obstacleBuilding);
    expect(obstacleLabel('carpark-end-out')).toBe(vi.obstacleMapEnd);
    expect(obstacleLabel('carpark-slab-l1-main')).toBe(vi.obstacleDeck);
    expect(obstacleLabel('carpark-ramp-wall')).toBe(vi.obstacleCarparkWall);
    expect(obstacleLabel('carpark-core')).toBe(vi.obstacleStairCore);
    expect(obstacleLabel('carpark-barrier')).toBe(vi.obstacleBarrier);
    expect(obstacleLabel('carpark-barrier-arm')).toBe(vi.obstacleBarrierArm);
    expect(obstacleLabel('carpark-parked-car-2')).toBe(vi.obstacleParkedCar);
    expect(obstacleLabel('two-way-curb-north')).toBe(vi.obstacleRoadsideCurb);
    expect(obstacleLabel('two-way-curb-south')).toBe(vi.obstacleRoadsideCurb);
    expect(obstacleLabel('two-way-fence-west')).toBe(vi.obstacleSchoolFence);
    expect(obstacleLabel('two-way-school')).toBe(vi.obstacleSchool);
    expect(obstacleLabel('two-way-house-n3')).toBe(vi.obstacleBuilding);
    expect(obstacleLabel('two-way-bike-n2')).toBe(vi.obstacleMotorbike);
    expect(obstacleLabel('two-way-parked-car-1')).toBe(vi.obstacleParkedCar);
    expect(obstacleLabel('two-way-tree-yard-west')).toBe(vi.obstacleTree);
    expect(obstacleLabel('two-way-plants-nw')).toBe('Chậu cây');
    expect(obstacleLabel('two-way-stall-fruit')).toBe('Sạp hàng');
    expect(obstacleLabel('two-way-cart-kem')).toBe('Xe hàng rong');
    expect(obstacleLabel('two-way-shelter')).toBe('Trạm xe buýt');
    expect(obstacleLabel('two-way-gate-west')).toBe('Cổng trường');
    expect(obstacleLabel('two-way-flagpole')).toBe('Cột cờ');
    expect(obstacleLabel('two-way-bench-east')).toBe(vi.obstacleBench);
    expect(obstacleLabel('two-way-end-west')).toBe('Hết khu vực lái');
    expect(obstacleLabel('two-way-end-east')).toBe('Hết khu vực lái');
    expect(obstacleLabel('park-end-west')).toBe('Hết khu vực lái');
    expect(obstacleLabel('park-end-east')).toBe('Hết khu vực lái');
    expect(obstacleLabel('park-bamboo-w1')).toBe(vi.obstacleHedge);
    expect(obstacleLabel('roadside-curb-right')).toBe(vi.obstacleRoadsideCurb);
    expect(obstacleLabel('roadside-curb-loop-east')).toBe(vi.obstacleRoadsideCurb);
    expect(obstacleLabel('roadside-block-w1')).toBe(vi.obstacleBuilding);
    expect(obstacleLabel('roadside-wall-school')).toBe(vi.obstacleSchoolFence);
    expect(obstacleLabel('roadside-tree-l1')).toBe(vi.obstacleTree);
    expect(obstacleLabel('roadside-pole-l1')).toBe('Cột điện');
    expect(obstacleLabel('roadside-stall-l1')).toBe('Sạp hàng');
    expect(obstacleLabel('roadside-cafe-l1')).toBe('Bàn ghế quán cà phê');
    expect(obstacleLabel('roadside-bin-l1')).toBe('Thùng rác');
    expect(obstacleLabel('roadside-sign-one-way-south')).toBe('Biển báo');
    expect(obstacleLabel('roadside-bike-1')).toBe(vi.obstacleMotorbike);
    for (const environmentId of ['park', 'alley', 'carpark', 'two-way'] as const) {
      for (const { id } of collidersForEnvironment(environmentId)) {
        expect(obstacleLabel(id), id).not.toBe(vi.historyObstacleGeneric);
      }
    }
  });

  it('keeps the summary rows the history screens showed before', () => {
    expect(summaryRows(summary)).toEqual([
      [vi.historyElapsed, '12.3 giây'],
      [vi.historyClosestClearance, '0.46 m'],
      [vi.historyPeakSpeed, '9.0 km/h'],
      [vi.historyDirectionChanges, '3'],
      [vi.metricCurbTouches, '1'],
      [vi.historyNearMisses, `2 (${vi.nearMissCar}, ${vi.nearMissPedestrian})`],
      [vi.historyAcknowledged, vi.noRecordedValue],
      [vi.historyAids, `${vi.aidChase}, ${vi.aid360}, ${vi.aidReversingCamera}, ${vi.aidHelp}`],
      [vi.historyFailure, FAILURE],
      [vi.historyObstacle, vi.obstacleStage1Left],
      vi.historyObservation,
      [`${vi.observationMomentReverse} 1`, FIRST],
      [`${vi.observationMomentReverse} 2`, SECOND],
    ]);
    expect(failureText(summary)).toBe(FAILURE);
  });

  it('metricRows drops the observation section', () => {
    const rows = metricRows(summary);
    expect(rows.every((row) => typeof row !== 'string')).toBe(true);
    expect(rows.map((row) => row[0])).not.toContain(vi.historyObservation);
    expect(rows).toHaveLength(10);
  });

  it('observationChecks mirrors the observation rows', () => {
    expect(observationChecks(summary)).toEqual([
      { moment: `${vi.observationMomentReverse} 1`, checks: [
        { label: vi.observationMirrorRear, ok: true },
        { label: vi.observationMirrorLeft, ok: true },
        { label: vi.observationMirrorRight, ok: true },
        { label: vi.observationRearWindow, ok: true },
      ] },
      { moment: `${vi.observationMomentReverse} 2`, checks: [
        { label: vi.observationMirrorRear, ok: true },
        { label: vi.observationMirrorLeft, ok: false },
        { label: vi.observationMirrorRight, ok: false },
        { label: vi.observationRearWindow, ok: false },
      ] },
    ]);
    expect(observationChecks({ ...summary, observations: [] })).toEqual([]);
  });

  it('labels records and statuses', () => {
    const record: CompletedAttemptRecord = { id: 'a', completedAt: '2026-01-02T03:04:00Z', summary };
    expect(recordLabel(record)).toContain(`${vi.stage1} — ${vi.sedan} — ${vi.outcomeFail}`);
    expect(historyStatusText('persistent')).toBe(vi.historyPersistent);
    expect(historyStatusText('reset-required')).toBe(vi.historyResetRequired);
    expect(historyStatusText('session-only')).toBe(vi.historySessionOnly);
  });
});
