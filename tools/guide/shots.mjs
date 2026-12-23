/* The pictures in the user guide, as plain data (#3). */

/**
 * @typedef {object} Shot
 * @property {string} id The picture is docs/guide/images/<id>.jpg and `{shot:<id> | caption}`.
 * @property {'ui' | 'drive' | 'fixture'} group Which sources it depends on: see `SOURCE_GROUPS`.
 * @property {string} state The app state to capture.
 * @property {Record<string, unknown>} [args] The state's arguments.
 * @property {[width: number, height: number]} window The browser window. A crop must fit in it.
 * @property {string} [crop] CSS selector of the part to keep: the box around everything it matches.
 * @property {2} [zoom] Captures at two pixels per CSS pixel, for small things.
 * @property {string[]} [markers] CSS selectors to number.
 * @property {1280 | 800} width Width of the saved picture, which is never enlarged.
 */

/*
 * The guide prints a picture at three quarters of its size, at most 850 wide and 540 high. So the
 * text of a crop stays readable when the crop is no larger than that, and a whole screen is taken in
 * the smallest window the app supports.
 */
const SCREEN = /** @type {const} */ ([1024, 576]);
/** Holds the whole menu page, and the tallest popup. */
const PAGE = /** @type {const} */ ([1280, 1700]);

/** @type {Shot[]} */
export const SHOTS = [
  {
    id: 'menu', group: 'ui', state: 'menu', args: { select: 4 }, window: PAGE,
    crop: '.lesson-spotlight, .menu-roadmap', width: 1280,
  },
  {
    id: 'hud-lesson', group: 'drive', state: 'lesson', args: { stage: 1 }, window: [1280, 720], width: 1280,
    // 1 step card, 2 quick settings, 3 sensors, 4 speed card.
    markers: ['#lesson-strip', '#session-controls .quick-settings', '#proximity', '#telemetry'],
  },
  { id: 'onboarding-goal', group: 'ui', state: 'onboarding', window: [1024, 720], crop: '.onboarding', width: 800 },
  {
    id: 'briefing-1', group: 'ui', state: 'briefing', args: { stage: 1 }, window: PAGE,
    crop: '.briefing .popup-title, .briefing-diagram, .briefing .primary-action', width: 800,
  },
  {
    id: 'menu-setup', group: 'ui', state: 'menu', args: { select: 4, map: 'two-way' },
    window: [1024, 1700], crop: '.setup-panel', width: 800,
  },
  {
    id: 'gamepad-guide', group: 'ui', state: 'help', window: PAGE,
    // Without the caption, which names a make of controller.
    crop: '.gamepad-guide figure svg', zoom: 2, width: 800,
  },
  {
    id: 'calibration-profile', group: 'ui', state: 'calibration', args: { mode: 'profile' }, window: PAGE,
    crop: '.calibration-progress-card, .calibration-banner', width: 800,
  },
  {
    id: 'calibration-manual', group: 'ui', state: 'calibration', args: { mode: 'manual' }, window: PAGE,
    crop: '.calibration-figure, [data-calibration-capture]', width: 800,
  },
  { id: 'pause', group: 'drive', state: 'pause', window: SCREEN, width: 800 },
  {
    id: 'view-chase', group: 'drive', state: 'drive',
    args: { map: 'two-way', settings: { cameraMode: 'chase' } }, window: SCREEN, width: 800,
  },
  {
    id: 'view-360', group: 'drive', state: 'drive',
    // Reversing with the wheel turned, so that the path bends.
    args: {
      map: 'garage', settings: { overhead: true, trajectory: true }, gear: 'R', keys: [['a', 0.6]], settleS: 0.1,
    },
    window: SCREEN, width: 800,
  },
  {
    id: 'mirrors', group: 'drive', state: 'drive',
    // A little way into the alley, so that the mirrors have houses to show.
    args: {
      map: 'alley', settings: { sensors: false, driverFovDeg: 80 }, gear: 'D', keys: [['w', 3], ['s', 2]],
      spots: { mirrors: [215, 180, 850, 350], left: [235, 385, 160, 125], rear: [808, 222, 228, 68] },
    },
    window: [1280, 720], crop: '[data-spot="mirrors"]', width: 800,
    // 1 rear-view mirror, 2 left mirror.
    markers: ['[data-spot="rear"]', '[data-spot="left"]'],
  },
  {
    id: 'dashboard', group: 'drive', state: 'drive',
    // From a raised seat, so that the steering wheel hides no lamp.
    args: {
      map: 'two-way', settings: { driverFovDeg: 50, seatPositions: { sedan: { foreAftCm: -10, heightCm: 5 } } },
      keys: [['h', 0.1], ['l', 0.1], ['k', 0.1]], look: [0, 150],
      spots: {
        cluster: [416, 406, 444, 112],
        headlights: [544, 423, 26, 22], wipers: [706, 423, 30, 22],
        seatbelt: [542, 459, 32, 22], hazard: [707, 456, 26, 23],
      },
    },
    window: [1280, 720], crop: '[data-spot="cluster"]', zoom: 2, width: 800,
    // 1 headlights, 2 wipers, 3 seat belt (lit while it is not fastened), 4 hazard lights.
    markers: ['headlights', 'wipers', 'seatbelt', 'hazard'].map((name) => `[data-spot="${name}"]`),
  },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((stage) => /** @type {const} */ ({
    id: `lesson-${stage}`, group: 'ui', state: 'menu', args: { select: stage }, window: PAGE,
    crop: '.lesson-spotlight .illustration-stage', width: 800,
  })),
  {
    id: 'recap-success', group: 'drive', state: 'recap', args: { result: 'success' }, window: [1280, 1000],
    crop: '.recap-popup', width: 800,
  },
  {
    id: 'recap-fail', group: 'drive', state: 'recap', args: { result: 'fail' }, window: [1280, 1000],
    crop: '.recap-popup', width: 800,
  },
  { id: 'history', group: 'ui', state: 'history', window: PAGE, crop: '.history-list', width: 800 },
  ...[
    // At each of these times the map's people and cars are in view.
    { map: 'garage', actorsAtS: 22, from: [25, 31, 33], at: [0.8, 0, 2] },
    { map: 'roadside', actorsAtS: 19, from: [-35, 39, 39], at: [-2, 0, 3.5] },
    { map: 'alley', actorsAtS: 26, from: [0, 68, 16], at: [0, 0, 1.5] },
    { map: 'two-way', actorsAtS: 22, from: [37, 45, -43], at: [1, 0, -2.5] },
    { map: 'park', actorsAtS: 12, from: [41, 49, -51], at: [2, 0, -4.5] },
    { map: 'carpark', actorsAtS: 14, from: [36, 41, 44], at: [0.5, 0, 2] },
  ].map((view) => /** @type {const} */ ({
    id: `map-${view.map}`, group: 'fixture', state: 'mapOverview', args: view, window: [800, 500], width: 800,
  })),
  {
    id: 'night', group: 'drive', state: 'drive',
    args: { map: 'two-way', time: 'night', keys: [['l', 0.1]] }, window: SCREEN, width: 800,
  },
  {
    id: 'fog', group: 'drive', state: 'drive',
    args: { map: 'two-way', weather: 'fog', keys: [['l', 0.1]] }, window: SCREEN, width: 800,
  },
  {
    id: 'storm', group: 'drive', state: 'drive',
    args: { map: 'two-way', weather: 'storm', keys: [['l', 0.1], ['k', 0.1]] }, window: SCREEN, width: 800,
  },
  {
    id: 'contact', group: 'drive', state: 'contact',
    args: { map: 'two-way', settings: { cameraMode: 'chase' } }, window: SCREEN, width: 800,
  },
  {
    id: 'settings-view', group: 'ui', state: 'settings', args: { tab: 'view' }, window: PAGE,
    crop: '.popup-card:not(:has(#graphics-controls))', width: 800,
  },
  {
    id: 'settings-graphics', group: 'ui', state: 'settings', args: { tab: 'view' }, window: PAGE,
    crop: '.popup-card:has(#graphics-controls)', width: 800,
  },
  {
    id: 'settings-audio', group: 'ui', state: 'settings', args: { tab: 'audio' }, window: PAGE,
    crop: '.popup-card', width: 800,
  },
];
