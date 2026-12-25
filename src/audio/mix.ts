/**
 * Mixing constants for the soundscape. The beep keeps its own gain (volume x TONE_GAIN);
 * driving sounds run on a separate bus so they can be turned down without losing the beep.
 */

/** Peak gain of the parking-sensor beep at volume 1. */
export const TONE_GAIN = 0.15;
export const DEFAULT_DRIVING_VOLUME = 0.6;

/** Driving bus factor while a sensor warning is active, so the beep is never masked. */
export const DUCK_FACTOR = 0.35;
/** Short linear duck-in, so a one-shot starting in the same frame as a warning is lowered. */
export const DUCK_ATTACK_S = 0.005;
export const DUCK_RELEASE_S = 0.3;

/** Voice peaks at bus gain 1. Ducked, each stays at least 6 dB under TONE_GAIN. */
export const ENGINE_IDLE_GAIN = 0.03;
export const ENGINE_PEAK_GAIN = 0.09;
/** Two full-scale oscillators drift into phase, so each gets half of the engine peak. */
export const ENGINE_BRANCH_GAIN = 0.5;
export const SCRUB_PEAK_GAIN = 0.06;
export const THUMP_PEAK_GAIN = 0.18;
export const TICK_PEAK_GAIN = 0.06;
export const IMPACT_PEAK_GAIN = 0.2;

export const HANDBRAKE_PEAK_GAIN = 0.12;
export const HEADLIGHT_PEAK_GAIN = 0.1;
/** Peak for P and R; D plays at two thirds of it. */
export const GEAR_PEAK_GAIN = 0.15;
export const STALK_PEAK_GAIN = 0.06;
export const SEATBELT_PEAK_GAIN = 0.1;
export const HAZARD_BUTTON_PEAK_GAIN = 0.08;
export const PEDAL_PEAK_GAIN = 0.035;
export const WIPER_PEAK_GAIN = 0.05;
export const HAZARD_TICK_PEAK_GAIN = 0.06;
export const STEERING_PEAK_GAIN = 0.04;
/** Intake hiss on throttle; a peak on the bus like the other voices. */
export const INTAKE_PEAK_GAIN = 0.03;
/** Starter-motor whine; the catch burst after it stays under this too. */
export const IGNITION_CRANK_PEAK_GAIN = 0.1;
/**
 * Shutdown shudder plus thunk (their peaks sum to this). Alone it is under the ducked limit. Its
 * sum with a fading engine is deliberately not asserted: the usual stop is held in P, where the
 * engine is already silent, and a stop from D overlaps only a falling engine.
 */
export const IGNITION_STOP_PEAK_GAIN = 0.05;
/**
 * Sub-octave branch gain inside the engine voice. Like ENGINE_BRANCH_GAIN it is not a bus peak
 * (the engine gain after it is), so it is not listed in VOICE_PEAKS.
 */
export const ENGINE_SUB_GAIN = 0.35;

/** NPC car engine and wheel-roll voices (up to three of each) and pedestrian footsteps. */
export const NPC_ENGINE_PEAK_GAIN = 0.04;
export const NPC_WHEEL_PEAK_GAIN = 0.012;
export const FOOTSTEP_PEAK_GAIN = 0.03;
/** Low-pass on actor voices so they sound heard through the cabin. */
export const NPC_CABIN_CUTOFF_HZ = 700;

/** Weather, time-of-day and map ambience, heard through one shared cabin low-pass. */
export const RAIN_PEAK_GAIN = 0.05;
export const WIND_PEAK_GAIN = 0.035;
export const AIR_PEAK_GAIN = 0.03;
export const MARKET_PEAK_GAIN = 0.03;
export const ROOM_PEAK_GAIN = 0.02;
/** Above the engine's idle gain: thunder is rare and mostly sub-bass, so it may exceed it. */
export const THUNDER_PEAK_GAIN = 0.07;
/** Tonal one-shots stay at or under ENGINE_IDLE_GAIN; provisional until a listening pass. */
export const ROOSTER_PEAK_GAIN = 0.02;
export const BIRD_PEAK_GAIN = 0.02;
export const BARK_PEAK_GAIN = 0.025;
/** The one-way street: a traffic bed and three passing one-shots. */
export const TRAFFIC_PEAK_GAIN = 0.03;
export const HORN_PEAK_GAIN = 0.02;
export const MOTORBIKE_PEAK_GAIN = 0.03;
export const VENDOR_PEAK_GAIN = 0.02;
/** The basement: a fan bed and five one-shots heard indoors; provisional until a listening pass. */
export const FANS_PEAK_GAIN = 0.025;
export const ECHO_BIKE_PEAK_GAIN = 0.025;
export const SQUEAK_PEAK_GAIN = 0.015;
export const DOOR_PEAK_GAIN = 0.025;
/** Clearly softer than the sensor's beep, as well as lower. */
export const CHIME_PEAK_GAIN = 0.012;
export const DRIP_PEAK_GAIN = 0.01;
/**
 * The alley, two-way street and park; provisional until a listening pass. Each is the level before the
 * cabin low-pass (AMBIENCE_CABIN_CUTOFF_HZ), about what is heard of a low sound. The insect beds gain
 * what it takes from them, so theirs is the level heard (see voices/insects.ts); the kitchen's clinks,
 * at 1.75 to 2.6 kHz, do not, and are heard well below its peak.
 */
export const CICADAS_PEAK_GAIN = 0.02;
export const CRICKETS_PEAK_GAIN = 0.015;
export const LEAVES_PEAK_GAIN = 0.02;
export const KITCHEN_PEAK_GAIN = 0.015;
export const TELEVISION_PEAK_GAIN = 0.012;
export const SCHOOL_BELL_PEAK_GAIN = 0.015;
export const CHILDREN_PEAK_GAIN = 0.015;
export const FROG_PEAK_GAIN = 0.015;
export const AMBIENCE_CABIN_CUTOFF_HZ = 1200;
/** Outdoor ambience scale when the map is covered; approached with a time constant. */
export const SHELTER_OUTDOOR_SCALE = 0.1;
/** The same under cover at the basement's street gateways; the ramps lie between the two. */
export const SHELTER_GATE_SCALE = 0.6;

/** Every peak added for driver-control voices; models.test.ts checks them against the beep. */
export const VOICE_PEAKS: readonly number[] = [
  HANDBRAKE_PEAK_GAIN, HEADLIGHT_PEAK_GAIN, GEAR_PEAK_GAIN, STALK_PEAK_GAIN,
  SEATBELT_PEAK_GAIN, HAZARD_BUTTON_PEAK_GAIN, PEDAL_PEAK_GAIN,
  WIPER_PEAK_GAIN, HAZARD_TICK_PEAK_GAIN, STEERING_PEAK_GAIN, INTAKE_PEAK_GAIN,
  IGNITION_CRANK_PEAK_GAIN, IGNITION_STOP_PEAK_GAIN,
  NPC_ENGINE_PEAK_GAIN, NPC_WHEEL_PEAK_GAIN, FOOTSTEP_PEAK_GAIN,
  RAIN_PEAK_GAIN, WIND_PEAK_GAIN, AIR_PEAK_GAIN, MARKET_PEAK_GAIN, ROOM_PEAK_GAIN,
  THUNDER_PEAK_GAIN, ROOSTER_PEAK_GAIN, BIRD_PEAK_GAIN, BARK_PEAK_GAIN,
  TRAFFIC_PEAK_GAIN, HORN_PEAK_GAIN, MOTORBIKE_PEAK_GAIN, VENDOR_PEAK_GAIN,
  FANS_PEAK_GAIN, ECHO_BIKE_PEAK_GAIN, SQUEAK_PEAK_GAIN, DOOR_PEAK_GAIN, CHIME_PEAK_GAIN,
  DRIP_PEAK_GAIN, CICADAS_PEAK_GAIN, CRICKETS_PEAK_GAIN, LEAVES_PEAK_GAIN, KITCHEN_PEAK_GAIN,
  TELEVISION_PEAK_GAIN, SCHOOL_BELL_PEAK_GAIN, CHILDREN_PEAK_GAIN, FROG_PEAK_GAIN,
];

/** Most one-shot bursts scheduled at once; the rest of a crowded frame is dropped. */
export const MAX_ONE_SHOTS = 12;

export function drivingBusGain(
  volume: number, muted: boolean, drivingVolume: number, ducked: boolean,
): number {
  if (muted) return 0;
  return volume * drivingVolume * (ducked ? DUCK_FACTOR : 1);
}
