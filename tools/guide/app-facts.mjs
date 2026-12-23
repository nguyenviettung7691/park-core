/* Reads the names and controls the user guide quotes from the app's own modules (#3). */
import { createServer } from 'vite';

/**
 * @typedef {object} AppFacts
 * @property {Record<string, string>} ui Message key to text, with keyboard keys filled in.
 * @property {Record<string, string>} stage Stage id to lesson name.
 * @property {Record<string, string>} map Environment id to map name.
 * @property {Record<string, string>} time Time of day to its name.
 * @property {Record<string, string>} weather Weather to its name.
 * @property {Record<string, string>} fail Failure reason to its message.
 * @property {Record<string, string[]>} key Control action to keyboard keycaps.
 * @property {Record<string, string[]>} pad Control action to the keycaps of an uncalibrated gamepad.
 * @property {Record<string, string[]>} wheel Control action to the keycaps of a preset steering wheel.
 * @property {Record<'pad' | 'wheel', Record<string, boolean>>} keyboardOnly Whether the gamepad or
 *   wheel player is shown a keyboard key for the action.
 */

const mapValues = (object, value) =>
  Object.fromEntries(Object.entries(object).map(([name, item]) => [name, value(item, name)]));

/**
 * @param {string} root The repository root.
 * @returns {Promise<AppFacts>}
 */
export async function loadAppFacts(root) {
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'error',
    server: { middlewareMode: true, watch: null, ws: false },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const load = (path) => server.ssrLoadModule(path);
    const { vi } = await load('/src/messages.ts');
    const { controlLabel, KEYBOARD_BINDINGS } = await load('/src/input/bindings.ts');
    const { DEFAULT_DEVICE_CONTEXT, formatControls } = await load('/src/ui/control-text.ts');
    const { STAGE_IDS } = await load('/src/lessons/stage-ids.ts');
    const { calibrationForProfile, controllerProfiles } = await load('/src/input/profiles.ts');
    const { MAP_NAMES, TIME_NAMES, WEATHER_NAMES } = await load('/src/ui/condition-labels.ts');
    const { FAILURE_MESSAGES } = await load('/src/ui/attempt-summary.ts');

    const text = (value) => formatControls(value, DEFAULT_DEVICE_CONTEXT).normalize('NFC');
    const labels = (context) => mapValues(KEYBOARD_BINDINGS, (_, action) => controlLabel(action, context));
    const caps = (controls) => mapValues(controls, (label) => label.caps.map((cap) => cap.normalize('NFC')));
    const keyboard = labels(DEFAULT_DEVICE_CONTEXT);
    const pad = labels({ ...DEFAULT_DEVICE_CONTEXT, source: 'gamepad' });
    // A wheel drives only once set up, so it is named as its preset sets it up; all presets are alike.
    const preset = controllerProfiles.find((profile) => profile.kind === 'wheel');
    const wheel = labels({
      ...DEFAULT_DEVICE_CONTEXT, source: 'gamepad', kind: 'wheel',
      calibration: calibrationForProfile(preset.id, 'guide'),
    });
    const ui = mapValues(vi, text);

    return {
      ui,
      stage: Object.fromEntries(STAGE_IDS.map((id) => [id, ui[`stage${id}`]])),
      map: mapValues(MAP_NAMES, text),
      time: mapValues(TIME_NAMES, text),
      weather: mapValues(WEATHER_NAMES, text),
      fail: mapValues(FAILURE_MESSAGES, (key) => ui[key]),
      key: caps(keyboard),
      pad: caps(pad),
      wheel: caps(wheel),
      keyboardOnly: {
        pad: mapValues(pad, (label) => label.keyboardOnly),
        wheel: mapValues(wheel, (label) => label.keyboardOnly),
      },
    };
  } finally {
    await server.close();
  }
}
