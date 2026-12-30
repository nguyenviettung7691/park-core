import type {
  AttemptSummary, CompletedAttemptRecord, DriveFacts, FailureReason, ObservationRecord, ObservationTarget,
} from '../contracts';
import { formatControls } from './control-text';
import { vi } from '../messages';
import type { AttemptHistoryStatus } from '../runtime-types';
import { OBSERVATION_TARGET_MESSAGES } from './observation-labels';
import { requiredTargets } from '../lessons/observation';
import { scenarios } from '../lessons/scenarios';

/* Attempt summary text shared by the recap and history screens (UI batch 03, #39). */

export const FAILURE_MESSAGES: Readonly<Record<FailureReason, keyof typeof vi>> = {
  collision: 'failureCollision',
  'curb-contact': 'failureCurbContact',
  'out-of-bounds': 'failureOutOfBounds',
  tipped: 'failureTipped',
  'speed-envelope': 'failureSpeedEnvelope',
  'wheel-stop-mounted': 'failureWheelStopMounted',
  'missed-observation': 'failureMissedObservation',
};
const STEP_LABELS = new Map(
  Object.values(scenarios).flatMap(({ steps }) =>
    steps.map((step) => [step.id, step.instructionKey] as const)),
);
const OBSTACLE_MESSAGES: Readonly<Record<string, keyof typeof vi>> = {
  ground: 'obstacleGround',
  'stage1-wheel-stop': 'obstacleWheelStop',
  'stage2-wheel-stop': 'obstacleWheelStop',
  'stage4-wheel-stop': 'obstacleWheelStop',
  'stage1-parked-left': 'obstacleStage1Left',
  'stage1-parked-right': 'obstacleStage1Right',
  'stage2-parked-left': 'obstacleStage2Left',
  'stage2-parked-right': 'obstacleStage2Right',
  'stage3-parked-rear': 'obstacleStage3Rear',
  'stage3-parked-front': 'obstacleStage3Front',
  'stage4-adjacent-vehicle': 'obstacleStage4Vehicle',
  'stage5-parked-rear': 'obstacleStage5Rear',
  'stage5-parked-front': 'obstacleStage5Front',
};
/** Layout-map solids and props by id pattern (`alley-house-c4`, `two-way-curb-north`, ...). */
const MAP_OBSTACLE_MESSAGES: readonly (readonly [RegExp, keyof typeof vi])[] = [
  [/-ground$/, 'obstacleGround'],
  [/-parked-car(-\d+)?$/, 'obstacleParkedCar'],
  [/-bike-/, 'obstacleMotorbike'],
  // Before the buildings: the kerbs round the block are `roadside-curb-loop-block-*`.
  [/^roadside-curb-/, 'obstacleRoadsideCurb'],
  [/-(house|block)-|^carpark-front-/, 'obstacleBuilding'],
  // Before the walls: the unseen edges of the alley, the two-way street, the park and the car park, not the walls
  // that closed the alley's lanes before.
  [/^(alley-end-south|two-way-end|park-end|carpark-end)-/, 'obstacleMapEnd'],
  [/^alley-(gate|end)-/, 'obstacleWall'],
  [/-tree-|^park-banyan$/, 'obstacleTree'],
  [/-prop-rock-/, 'obstacleRock'],
  [/^park-(hedge|bamboo|shrub|grove)-/, 'obstacleHedge'],
  [/^park-(pond|lotus)-/, 'obstaclePond'],
  [/^park-platform$/, 'obstaclePlatform'],
  [/^park-pavilion-/, 'obstaclePavilion'],
  [/^park-exercise-/, 'obstacleExercise'],
  [/^park-lamp-/, 'obstacleLamp'],
  [/^park-sign-/, 'obstacleParkSign'],
  [/^park-plants-/, 'obstacleFlowerBed'],
  [/^park-cafe-/, 'obstacleDrinkTables'],
  [/^park-temple-/, 'obstacleTemple'],
  [/^park-fence-/, 'obstacleFence'],
  [/^(park|two-way)-bench-/, 'obstacleBench'],
  [/^carpark-slab-/, 'obstacleDeck'],
  [/^carpark-ramp-(down-)?\d+$/, 'obstacleRamp'],
  [/^carpark-(ramp-(down-)?\d+-)?parapet/, 'obstacleParapet'],
  [/^carpark-ramp-(down-)?(end-)?wall$/, 'obstacleCarparkWall'],
  [/^carpark-pillar-/, 'obstaclePillar'],
  [/^carpark-core$/, 'obstacleStairCore'],
  [/^carpark-barrier$/, 'obstacleBarrier'],
  [/^carpark-barrier-arm$/, 'obstacleBarrierArm'],
  [/^garage-(deck|ceiling)-/, 'obstacleDeck'],
  [/^garage-ramp-/, 'obstacleRamp'],
  // The walls of the first garage (`garage-back-wall`, ...) too: old attempts name them.
  [/^garage-.*wall/, 'obstacleBasementWall'],
  [/^garage-pillar-/, 'obstaclePillar'],
  [/^garage-front$/, 'obstacleBuilding'],
  [/^garage-barrier-/, 'obstacleBarrier'],
  [/^garage-booth$/, 'obstacleBooth'],
  [/^garage-rail-/, 'obstacleRail'],
  [/^garage-lobby-/, 'obstacleLobby'],
  [/^(garage|carpark)-cabinet-/, 'obstacleCabinet'],
  [/^carpark-mirror-/, 'obstacleMirror'],
  [/-pole-/, 'obstaclePole'],
  [/^alley-stall-tea$/, 'obstacleTeaStall'],
  [/-stall-/, 'obstacleStall'],
  [/-plants-/, 'obstaclePlants'],
  [/-shrine$/, 'obstacleShrine'],
  [/-cart-/, 'obstacleCart'],
  [/^two-way-shelter$/, 'obstacleBusStop'],
  [/^two-way-gate-/, 'obstacleSchoolGate'],
  [/^two-way-flagpole$/, 'obstacleFlagpole'],
  [/-cafe-/, 'obstacleCafe'],
  [/-bin-/, 'obstacleBin'],
  [/-sign-/, 'obstacleSign'],
  [/^roadside-wall-school$/, 'obstacleSchoolFence'],
  [/^two-way-curb-/, 'obstacleRoadsideCurb'],
  [/^two-way-fence-/, 'obstacleSchoolFence'],
  [/^two-way-school$/, 'obstacleSchool'],
];

function obstacleMessage(obstacleId: string): keyof typeof vi {
  return OBSTACLE_MESSAGES[obstacleId]
    ?? MAP_OBSTACLE_MESSAGES.find(([pattern]) => pattern.test(obstacleId))?.[1]
    ?? (obstacleId.startsWith('ped-') ? 'obstaclePedestrian'
      : obstacleId.startsWith('car-') ? 'obstacleMovingCar'
        : 'historyObstacleGeneric');
}

export function historyStatusText(status: AttemptHistoryStatus): string {
  if (status === 'persistent') return vi.historyPersistent;
  if (status === 'reset-required') return vi.historyResetRequired;
  return vi.historySessionOnly;
}

function momentLabel(record: ObservationRecord, reverseNumber: number): string {
  if (record.moment === 'reverse') return `${vi.observationMomentReverse} ${reverseNumber}`;
  if (record.moment === 'moving-off') return vi.observationMomentMoveOff;
  return record.moment === 'signal-left'
    ? vi.observationMomentSignalLeft : vi.observationMomentSignalRight;
}

/** Required targets of a record, in the order the check lists them. */
function recordTargets(record: ObservationRecord): readonly ObservationTarget[] {
  const all = new Set([...record.performed, ...record.missed]);
  return requiredTargets(record.moment, record.side).filter((target) => all.has(target));
}

/** A [label, value] row, or a bare string for a section heading. */
export type SummaryRow = readonly [string, string] | string;

function observationRows(summary: AttemptSummary): readonly SummaryRow[] {
  let reverses = 0;
  if (!summary.observations.length) return [];
  const records = summary.observations.map((record) => {
    const label = momentLabel(record, record.moment === 'reverse' ? ++reverses : 0);
    const value = recordTargets(record).map((target) =>
      `${record.performed.includes(target) ? '✓' : '✗'} ${vi[OBSERVATION_TARGET_MESSAGES[target]]}`).join(' · ');
    return [label, value] as const;
  });
  return [vi.historyObservation, ...records];
}

export function failureText(summary: AttemptSummary): string {
  const message = vi[FAILURE_MESSAGES[summary.failureReason!]];
  if (summary.failureReason !== 'missed-observation') return message;
  const last = [...summary.observations].reverse().find((record) => record.moment === 'reverse');
  if (!last?.missed.length) return message;
  const missed = recordTargets(last).filter((target) => last.missed.includes(target));
  return `${message}: ${missed.map((target) => vi[OBSERVATION_TARGET_MESSAGES[target]]).join(', ')}`;
}

const AID_MESSAGES = {
  chase: 'aidChase', '360': 'aid360', 'reversing-camera': 'aidReversingCamera', trajectory: 'aidTrajectory',
  help: 'aidHelp',
} as const satisfies Record<AttemptSummary['usedAids'][number], keyof typeof vi>;

/** What was measured, before and after the row of a lesson's steps. */
function measuredRows(facts: DriveFacts) {
  const clearances = facts.closestSampledClearanceM === null
    ? vi.noRecordedValue
    : `${facts.closestSampledClearanceM.toFixed(2)} m`;
  const aids = facts.usedAids.length
    ? facts.usedAids.map((aid) => vi[AID_MESSAGES[aid]]).join(', ')
    : vi.noRecordedValue;
  const kinds = [...new Set(facts.nearMisses.map((miss) =>
    miss.actorId.startsWith('car-') ? vi.nearMissCar : vi.nearMissPedestrian))];
  const nearMisses = facts.nearMisses.length
    ? `${facts.nearMisses.length} (${kinds.join(', ')})`
    : vi.noRecordedValue;
  return {
    drive: [
      [vi.historyElapsed, `${facts.elapsedSimulationS.toFixed(1)} giây`],
      [vi.historyClosestClearance, clearances],
      [vi.historyPeakSpeed, `${(facts.peakSpeedMps * 3.6).toFixed(1)} km/h`],
      [vi.historyDirectionChanges, String(facts.directionChanges)],
      [vi.metricCurbTouches, String(facts.curbTouches)],
      [vi.historyNearMisses, nearMisses],
    ],
    aids: [vi.historyAids, aids],
  } as const;
}

/** The rows of a free drive, which has no steps. */
export function factRows(facts: DriveFacts): readonly (readonly [string, string])[] {
  const { drive, aids } = measuredRows(facts);
  return [...drive, aids];
}

export function summaryRows(summary: AttemptSummary): readonly SummaryRow[] {
  const steps = summary.acknowledgedStepIds.length
    ? summary.acknowledgedStepIds
      .map((id) => {
        const key = STEP_LABELS.get(id);
        return key ? formatControls(vi[key]) : vi.historyUnknownStep;
      }).join('; ')
    : vi.noRecordedValue;
  const { drive, aids } = measuredRows(summary);
  const rows: SummaryRow[] = [...drive, [vi.historyAcknowledged, steps], aids];
  if (summary.failureReason) {
    rows.push([vi.historyFailure, failureText(summary)]);
  }
  if (summary.obstacleId) {
    rows.push([vi.historyObstacle, vi[obstacleMessage(summary.obstacleId)]]);
  }
  rows.push(...observationRows(summary));
  return rows;
}

export function recordLabel(record: CompletedAttemptRecord): string {
  const date = new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(record.completedAt));
  const vehicle = record.summary.vehicleId === 'sedan' ? vi.sedan : vi.cuv;
  const result = record.summary.outcome === 'success' ? vi.outcomeSuccess : vi.outcomeFail;
  return `${date} — ${vi[`stage${record.summary.stageId}`]} — ${vehicle} — ${result}`;
}

/** Metric rows only: the summary rows without the observation section. */
export function metricRows(summary: AttemptSummary): readonly (readonly [string, string])[] {
  const rows = summaryRows(summary);
  return rows.slice(0, rows.length - observationRows(summary).length)
    .filter((row): row is readonly [string, string] => typeof row !== 'string');
}

/** Observation records as moment + per-target checks, in the order observationRows lists them. */
export function observationChecks(summary: AttemptSummary): readonly {
  readonly moment: string;
  readonly checks: readonly { readonly label: string; readonly ok: boolean }[];
}[] {
  let reverses = 0;
  return summary.observations.map((record) => ({
    moment: momentLabel(record, record.moment === 'reverse' ? ++reverses : 0),
    checks: recordTargets(record).map((target) => ({
      label: vi[OBSERVATION_TARGET_MESSAGES[target]],
      ok: record.performed.includes(target),
    })),
  }));
}
