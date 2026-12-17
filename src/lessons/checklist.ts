import type {
  Checkpoint,
  LessonRuntime,
  MessageKey,
  ScenarioDefinition,
  VehicleTelemetry,
} from '../contracts';
import { checkpointSatisfied } from './checkpoints';

/** Lesson checklist view model for the HUD lesson card (#76). */
export type ChecklistStepState = 'done' | 'current' | 'upcoming';

export interface ChecklistItem {
  readonly labelKey: MessageKey;
  readonly done: boolean;
}

export interface ChecklistStep {
  readonly id: string;
  readonly titleKey: MessageKey;
  readonly instructionKey: MessageKey;
  readonly state: ChecklistStepState;
  /** One item per requirement; only filled for the current step. */
  readonly items: readonly ChecklistItem[];
}

const GEAR_LABELS = {
  P: 'checkItemGearP', R: 'checkItemGearR', N: 'checkItemGearN', D: 'checkItemGearD',
} as const satisfies Record<string, MessageKey>;

const INDICATOR_LABELS = {
  left: 'checkItemIndicatorLeft', right: 'checkItemIndicatorRight', off: 'checkItemIndicatorOff',
} as const satisfies Record<string, MessageKey>;

export function checkpointLabel(checkpoint: Checkpoint): MessageKey {
  switch (checkpoint.kind) {
    case 'region':
      return checkpoint.regionId === 'setup' ? 'checkItemRegionSetup'
        : checkpoint.regionId === 'target' ? 'checkItemRegionTarget' : 'checkItemRegionOther';
    case 'heading':
      return 'checkItemHeading';
    case 'stopped':
      return 'checkItemStopped';
    case 'gear':
      return GEAR_LABELS[checkpoint.gear];
    case 'parking-brake':
      return checkpoint.applied ? 'checkItemBrakeOn' : 'checkItemBrakeOff';
    case 'indicator':
      return INDICATOR_LABELS[checkpoint.value];
    case 'seatbelt':
      return checkpoint.buckled ? 'checkItemSeatbeltOn' : 'checkItemSeatbeltOff';
    case 'hazard':
      return checkpoint.on ? 'checkItemHazardOn' : 'checkItemHazardOff';
    case 'ignition':
      return checkpoint.on ? 'checkItemIgnitionOn' : 'checkItemIgnitionOff';
    case 'acknowledgement':
      return 'checkItemAcknowledge';
  }
}

/**
 * Derives the checklist from the step data and the live telemetry. The HUD only receives the
 * runtime when the step or acknowledgements change, so its dwell is stale: `stopped` is read as
 * "below the stopped speed" and ticks just before the step's dwell completes.
 */
export function lessonChecklist(
  scenario: ScenarioDefinition,
  runtime: LessonRuntime,
  telemetry: VehicleTelemetry | null,
): readonly ChecklistStep[] {
  const live: LessonRuntime = { ...runtime, stepDwellS: Number.POSITIVE_INFINITY };
  return scenario.steps.map((step, index) => {
    const state: ChecklistStepState = index < runtime.stepIndex ? 'done'
      : index === runtime.stepIndex ? 'current' : 'upcoming';
    const items = state !== 'current' ? [] : step.required.map((checkpoint) => ({
      labelKey: checkpointLabel(checkpoint),
      done: checkpoint.kind === 'acknowledgement'
        ? runtime.acknowledgedStepIds.includes(step.id)
        : telemetry !== null && checkpointSatisfied(checkpoint, step, scenario, live, telemetry),
    }));
    return {
      id: step.id, titleKey: step.titleKey, instructionKey: step.instructionKey, state, items,
    };
  });
}
