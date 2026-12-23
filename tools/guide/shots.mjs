/* The pictures in the user guide, as plain data (#3). */

/**
 * @typedef {object} Shot
 * @property {string} id The picture is docs/guide/images/<id>.jpg and `{shot:<id> | caption}`.
 * @property {'ui' | 'drive' | 'fixture'} group Which sources it depends on: see `SOURCE_GROUPS`.
 * @property {string} state The app state to capture.
 * @property {Record<string, unknown>} [args] The state's arguments.
 * @property {string} [crop] CSS selector of the part to keep.
 * @property {string[]} [markers] CSS selectors to number.
 * @property {1280 | 800} width Width of the saved picture.
 */

/** @type {Shot[]} */
export const SHOTS = [
  { id: 'menu', group: 'ui', state: 'menu', args: { completed: [1, 2, 3], select: 4 }, width: 1280 },
  {
    id: 'hud-lesson', group: 'drive', state: 'lesson', args: { stage: 1 }, width: 1280,
    // 1 step card, 2 quick settings, 3 sensors, 4 speed card.
    markers: ['#lesson-strip', '#session-controls .quick-settings', '#proximity', '#telemetry'],
  },
];
