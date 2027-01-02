import type { InfoTopic } from './ui/info-content';
import type * as THREE from 'three';
import type { ControllerProfileId } from './input/profiles';
import type { MirrorId, MirrorSpec } from './vehicle/asset-contract';
import type { SavedMirrorOffsets } from './views/mirror-adjust';
import type { SavedSeatPosition } from './views/seat-position';
import type { HeadClearance } from './views/head-pose';
import type { QuickSetting } from './ui/quick-settings';
import type { Conditions } from './world/weather/conditions';
import type { WorldElements } from './world/world-elements';
import type {
  AppState,
  AttemptSummary,
  BodyPose,
  CameraMode,
  EnvironmentId,
  ControllerCalibration,
  CompletedAttemptRecord,
  DriveFacts,
  InputAction,
  InputFrame,
  InputSource,
  MessageKey,
  StageId,
  Vec3Data,
  VehicleId,
  VehicleTelemetry,
  ProgressSave,
} from './contracts';
import type { ContactWith } from './contact-stop';
import type { GraphicsOfferView } from './graphics-offer';

export interface PhysicsSnapshot {
  readonly telemetry: VehicleTelemetry;
  readonly wheelPoses: readonly [BodyPose, BodyPose, BodyPose, BodyPose];
  readonly wheelEdges: readonly [WheelEdgeContact, WheelEdgeContact, WheelEdgeContact, WheelEdgeContact];
}

export interface RenderFrame {
  readonly previous: PhysicsSnapshot;
  readonly current: PhysicsSnapshot;
  readonly alpha: number;
}

export type TyreEdgeState = 'none' | 'touching' | 'climbing' | 'over';

export interface WheelEdgeContact {
  readonly colliderId: string | null;
  readonly kind: 'curb' | 'wheel-stop' | null;
  readonly state: TyreEdgeState;
}

export interface ColliderBox {
  readonly id: string;
  readonly kind: 'ground' | 'obstacle' | 'curb' | 'wheel-stop';
  readonly centerM: Vec3Data;
  readonly halfExtentsM: Vec3Data;
  readonly yawRad: number;
  /** Tilt about the box's local X, applied before yaw; positive raises the local -Z end. */
  readonly pitchRad?: number;
  /** An unseen map-end wall (kind 'obstacle'): the sensors ignore it. */
  readonly boundary?: true;
}

export interface AssetLoadProgress {
  readonly resource: 'vehicle' | 'environment' | 'npc-vehicle';
  readonly loadedBytes: number;
  readonly totalBytes: number | null;
}

export const MIRROR_EXCLUDED_LAYER = 1;
export const OVERHEAD_EXCLUDED_LAYER = 2;
/** For the screen itself: in no mirror and in no camera picture. */
export const MAIN_VIEW_LAYER = 3;

export interface VehicleAnchors {
  readonly driverEyeLocalM: Vec3Data;
  /** Vehicle-local box the driver's eye must stay inside. */
  readonly headClearance: HeadClearance;
  readonly mirrors: Readonly<Record<MirrorId, MirrorSpec>>;
}

export interface SceneAssets {
  readonly environment: THREE.Group;
  readonly vehicle: THREE.Group;
  /** Both car models as NPC templates; the learner's own is the `vehicle` root. */
  readonly npcVehicles: Readonly<Record<VehicleId, THREE.Group>>;
  readonly wheelNodes: readonly [
    THREE.Object3D, THREE.Object3D, THREE.Object3D, THREE.Object3D
  ];
  readonly anchors: VehicleAnchors;
  dispose(): void;
}

export interface ControlNotice {
  readonly messageKey: MessageKey;
}

export interface InputPoll {
  readonly frame: InputFrame;
  readonly actions: readonly InputAction[];
  readonly issue: MessageKey | null;
}

import type { GraphicsSettings } from './views/graphics-settings';
import type { OfflineStatus } from './pwa/offline';

export interface SettingsSaveV1 extends GraphicsSettings {
  readonly version: 1;
  readonly volume: number;
  readonly muted: boolean;
  /** Driving sounds level (0-1) under the master volume; absent means the default (0.6). */
  readonly drivingVolume?: number;
  /** Controller rumble on/off; absent means on. */
  readonly rumbleEnabled?: boolean;
  /** Controller rumble intensity (0-1); absent means the default (0.7). */
  readonly rumbleIntensity?: number;
  readonly driverFovDeg: number;
  readonly cameraMode: CameraMode;
  readonly overhead: boolean;
  /** The reversing camera, which shows while the gear is in R; absent means off. */
  readonly reversingCamera?: boolean;
  readonly trajectory: boolean;
  /** Parking-sensor silhouette and proximity tones; absent means on. */
  readonly sensors?: boolean;
  /** What to do with the wheel and when, on the step card of lessons 1 to 4; absent means on. */
  readonly steeringCues?: boolean;
  readonly inputSource: InputSource;
  /** Driver mirror adjustments per vehicle (degrees); absent means default aim. */
  readonly mirrorAdjustments?: Readonly<Partial<Record<VehicleId, SavedMirrorOffsets>>>;
  /** Driver seat position per vehicle (whole cm); absent means the nominal eye point. */
  readonly seatPositions?: Readonly<Partial<Record<VehicleId, SavedSeatPosition>>>;
}

export type PersistenceRecord = 'progress' | 'settings' | 'calibration';
export type RecordStatus = 'persistent' | 'session-only' | 'reset-required';

export interface OnboardingSnapshot {
  readonly dismissed: boolean;
  readonly status: RecordStatus;
}

export interface OnboardingStore {
  snapshot(): OnboardingSnapshot;
  dismiss(): OnboardingSnapshot;
  reset(): OnboardingSnapshot;
}

export interface PersistenceSnapshot {
  readonly progress: ProgressSave;
  readonly settings: SettingsSaveV1;
  readonly calibrations: readonly ControllerCalibration[];
  readonly recordStatus: Readonly<Record<PersistenceRecord, RecordStatus>>;
}

export interface PersistenceResult {
  readonly record: PersistenceRecord;
  readonly status: RecordStatus;
}

export type AttemptHistoryStatus =
  | 'saving' | 'persistent' | 'session-only' | 'reset-required';

export interface AttemptHistorySnapshot {
  readonly records: readonly CompletedAttemptRecord[];
  readonly status: AttemptHistoryStatus;
}

export interface AttemptHistoryStore {
  list(): Promise<AttemptHistorySnapshot>;
  append(summary: AttemptSummary): Promise<{
    readonly record: CompletedAttemptRecord;
    readonly status: AttemptHistoryStatus;
  }>;
  reset(): Promise<AttemptHistoryStatus>;
}

export interface ScreenContext {
  readonly onboarding: OnboardingSnapshot;
  readonly onboardingResetRequested: boolean;
  readonly progress: ProgressSave;
  readonly settings: SettingsSaveV1;
  readonly selectedStageId: StageId;
  /** Lesson shown in the menu spotlight when it differs from the selection (a locked lesson). */
  readonly previewStageId?: StageId | null;
  readonly selectedVehicleId: VehicleId;
  readonly selectedFreeDriveMap: EnvironmentId;
  /** Time of day and weather for free drive, from the main-menu selects. */
  readonly selectedConditions: Conditions;
  readonly selectedWorldElements: WorldElements;
  readonly unlockedStageIds: readonly StageId[];
  readonly recordStatus: Readonly<Record<PersistenceRecord, RecordStatus>>;
  readonly resetRequested: PersistenceRecord | null;
}

/** What in the pause menu throws the drive away. */
export type LeaveAction = 'menu' | 'retry' | 'reset-preview';
export type ScreenAction =
  | { readonly type: 'tutorial-next' | 'tutorial-back' | 'dismiss-tutorial' |
      'replay-tutorial' | 'open-help' | 'close-overlay' |
      'request-onboarding-reset' | 'confirm-onboarding-reset' | 'cancel-onboarding-reset' }
  | { readonly type: 'tutorial-go'; readonly step: OnboardingStep }
  | { readonly type: 'preview-stage'; readonly stageId: StageId }
  | { readonly type: 'open-settings'; readonly tab: SettingsTab }
  | { readonly type: 'open-info'; readonly topic: InfoTopic }
  | { readonly type: 'start'; readonly stageId: StageId; readonly vehicleId: VehicleId }
  | { readonly type: 'start-driving' }
  | { readonly type: 'free-drive' }
  | { readonly type: 'open-history' }
  | { readonly type: 'select-attempt'; readonly id: string }
  | { readonly type: 'back-to-history' }
  | { readonly type: 'request-history-reset' }
  | { readonly type: 'confirm-history-reset' }
  | { readonly type: 'cancel-history-reset' }
  | { readonly type: 'select-stage'; readonly stageId: StageId }
  | { readonly type: 'verify-saved-calibration' }
  | { readonly type: 'open-profile-verification'; readonly profileId: ControllerProfileId }
  | { readonly type: 'request-reset'; readonly record: PersistenceRecord }
  | { readonly type: 'confirm-reset'; readonly record: PersistenceRecord }
  | { readonly type: 'cancel-reset' }
  | { readonly type: 'retry' }
  | { readonly type: 'apply-update' }
  | { readonly type: 'install-app' }
  | { readonly type: 'menu' }
  | { readonly type: 'continue' }
  | { readonly type: 'resume' }
  | { readonly type: 'open-calibration' }
  | { readonly type: 'select-input'; readonly source: InputSource;
      readonly gamepadIndex: number | null }
  | { readonly type: 'update-settings'; readonly settings: SettingsSaveV1 }
  | { readonly type: 'quick-setting'; readonly setting: QuickSetting }
  | { readonly type: 'answer-graphics-offer'; readonly accept: boolean }
  | { readonly type: 'recenter-view' }
  | { readonly type: 'reset-mirrors' }
  /** The answer to "throw the drive away?" (#234). */
  | { readonly type: 'confirm-leave' }
  | { readonly type: 'cancel-leave' }
  /** The controls guide of the pause menu, opened or closed by the learner. */
  | { readonly type: 'show-controls'; readonly shown: boolean }
  | { readonly type: 'set-seat'; readonly seat: SavedSeatPosition }
  | { readonly type: 'reset-seat' }
  | { readonly type: 'open-preview' }
  | { readonly type: 'close-preview' }
  | { readonly type: 'put-back' }
  | { readonly type: 'reset-preview' }
  | { readonly type: 'select-vehicle'; readonly vehicleId: VehicleId }
  | { readonly type: 'select-free-drive-map'; readonly environmentId: EnvironmentId }
  | { readonly type: 'select-conditions'; readonly conditions: Conditions }
  | { readonly type: 'select-world-elements'; readonly elements: WorldElements };

export type PreviewPhase = 'closed' | 'running' | 'paused';
export type PreviewPauseReason = 'user' | 'focus' | 'controller' | 'contact';

export type ShellOrigin = 'menu' | 'paused';
export type OnboardingStep = 0 | 1 | 2;
export type SettingsTab = 'view' | 'audio' | 'input';
export type OverlayReturn = { readonly kind: ShellOrigin }
  | { readonly kind: 'onboarding'; readonly step: OnboardingStep; readonly origin: ShellOrigin };
export type ShellOverlay =
  | { readonly kind: 'onboarding'; readonly step: OnboardingStep; readonly origin: ShellOrigin }
  | { readonly kind: 'settings'; readonly tab: SettingsTab; readonly returnTo: OverlayReturn }
  | { readonly kind: 'help'; readonly origin: ShellOrigin }
  | { readonly kind: 'info'; readonly topic: InfoTopic };

export interface ShellView {
  readonly overlay?: ShellOverlay;
  readonly state: AppState;
  readonly preview: PreviewPhase;
  readonly calibrating?: boolean;
  readonly calibrationProfileId?: ControllerProfileId | null;
  readonly pauseReason?: PreviewPauseReason | null;
  /** What a 'contact' pause hit: NPC traffic or the map end; null for a wall, kerb or the ground. */
  readonly contactWith?: ContactWith | null;
  /** The learner has parked in the bay marked in free drive (#204): what the recap shows, once. */
  readonly parkedFacts?: DriveFacts | null;
  /** Driver seat the settings panel adjusts: the open session's vehicle, movable only while held. */
  readonly seat?: { readonly vehicleId: VehicleId; readonly adjustable: boolean };
  /** The pause menu asks whether to throw the drive away for this (#234). */
  readonly leaving?: LeaveAction;
  /** The controls guide of the pause menu as the learner left it in this drive (#235). */
  readonly controlsShown?: boolean;
  /** Whether the view of the open session is straight ahead; absent without a session. */
  readonly viewCentred?: boolean;
  readonly assetLoadProgress?: AssetLoadProgress | null;
  /** The offer of lower graphics for the pause panel and the results (#174). */
  readonly graphicsOffer?: GraphicsOfferView | null;
  /** Offline status for the main menu (#4). */
  readonly offline?: OfflineStatus;
  /** The browser offers installation (#4). */
  readonly installAvailable?: boolean;
}
