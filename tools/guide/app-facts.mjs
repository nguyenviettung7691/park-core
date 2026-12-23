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
    const { MAP_NAMES, TIME_NAMES, WEATHER_NAMES } = await load('/src/ui/condition-labels.ts');
    const { FAILURE_MESSAGES } = await load('/src/ui/attempt-summary.ts');

    const text = (value) => formatControls(value, DEFAULT_DEVICE_CONTEXT);
    const caps = (context) =>
      mapValues(KEYBOARD_BINDINGS, (_, action) => [...controlLabel(action, context).caps]);
    const ui = mapValues(vi, text);

    return {
      ui,
      stage: Object.fromEntries(STAGE_IDS.map((id) => [id, ui[`stage${id}`]])),
      map: mapValues(MAP_NAMES, text),
      time: mapValues(TIME_NAMES, text),
      weather: mapValues(WEATHER_NAMES, text),
      fail: mapValues(FAILURE_MESSAGES, (key) => ui[key]),
      key: caps(DEFAULT_DEVICE_CONTEXT),
      pad: caps({ ...DEFAULT_DEVICE_CONTEXT, source: 'gamepad' }),
    };
  } finally {
    await server.close();
  }
}
