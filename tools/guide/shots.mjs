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
 * @property {number} [margin] CSS pixels kept around the crop, 8 by default.
 * @property {(string | { selector: string, place: 'above' | 'below' })[]} [markers] CSS selectors to
 *   number, on the element's top-left corner or clear of it.
 * @property {1280 | 800 | 640} width Width of the saved picture, which is never enlarged.
 */

/*
 * The guide prints a picture at three quarters of its size, at most 850 wide and 540 high. So the
 * text of a crop stays readable when the crop is no larger than that, and a whole screen is taken in
 * the smallest window of this shape that has the sensors where most learners see them, beside the
 * speed panel.
 */
const SCREEN = /** @type {const} */ ([1280, 720]);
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
    // 1 step card, 2 quick settings, 3 speed card, 4 sensors.
    markers: ['#lesson-strip', '#session-controls .quick-settings', '#telemetry', '#proximity'],
  },
  { id: 'onboarding-goal', group: 'ui', state: 'onboarding', window: [1024, 720], crop: '.onboarding', width: 800 },
  {
    id: 'briefing-1', group: 'ui', state: 'briefing', args: { stage: 1 }, window: PAGE,
    crop: '.briefing .popup-title, .briefing-diagram, .briefing .primary-action', width: 800,
  },
  {
    id: 'menu-setup', group: 'ui', state: 'menu', args: { select: 4, map: 'two-way' },
    // The whole menu fits in this height, so nothing has to scroll.
    window: [1024, 2300], crop: '.free-drive-panel', width: 800,
  },
  {
    id: 'update-ready', group: 'ui', state: 'update-ready', window: [1280, 720],
    crop: '.menu-status', margin: 14, zoom: 2, width: 800,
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
  {
    id: 'pause', group: 'drive', state: 'pause', window: [1280, 1200],
    // Its top part: with the list of controls below it, the panel is too tall to read in print.
    crop: '.pause-dock > .eyebrow, .pause-dock__title, .pause-dock__actions:has(~ .pause-dock__controls)',
    margin: 14, width: 800,
  },
  {
    id: 'view-chase', group: 'drive', state: 'drive',
    args: { map: 'two-way', settings: { cameraMode: 'chase' }, keys: [['b', 0.1]] }, window: SCREEN, width: 800,
  },
  {
    id: 'view-360', group: 'drive', state: 'drive',
    // Up to the first parked car, which leans in the picture beside the straight lines of its bay.
    args: {
      map: 'roadside', settings: { overhead: true, trajectory: true }, gear: 'D',
      keys: [['b', 0.1], ['w', 2.8], ['s', 1.8], ['a', 0.5]], settleS: 0.1,
    },
    window: SCREEN, width: 800,
  },
  {
    id: 'view-reversing', group: 'drive', state: 'drive',
    args: {
      map: 'two-way', settings: { overhead: true, reversingCamera: true }, gear: 'R',
      keys: [['b', 0.1], ['s', 0.5], ['d', 0.6]], settleS: 0.1, spots: ['CameraScreen'],
    },
    // The camera screen of the car, with its frame.
    window: [1280, 720], crop: '[data-spot]', margin: 16, zoom: 2, width: 800,
  },
  {
    id: 'mirrors', group: 'drive', state: 'drive',
    // A little way into the alley, so that the mirrors have houses to show.
    args: {
      map: 'alley', settings: { sensors: false, driverFovDeg: 80 }, gear: 'D',
      keys: [['b', 0.1], ['w', 3], ['s', 2]], spots: ['MirrorSurfaceRear', 'MirrorSurfaceLeft'],
    },
    // It ends above the words on the camera screen.
    window: [1280, 720], crop: '[data-spot]', margin: 38, width: 800,
    // 1 rear-view mirror, 2 left mirror.
    markers: ['[data-spot="MirrorSurfaceRear"]', '[data-spot="MirrorSurfaceLeft"]'],
  },
  {
    id: 'round-mirror', group: 'fixture', state: 'roundMirror',
    // At the head of the first ramp, while a car comes along the aisle behind the wall.
    args: {
      map: 'carpark', mirror: 2, startAt: { x: -15.4, y: 2.8, z: -13.6, yawRad: 0 }, look: [-60, -20],
      car: 'car-carpark-l1', between: [[-6, 2, -21], [-5, 4, -18]],
    },
    // A large window, so that the car in the glass is large enough to make out.
    window: [1920, 1080], crop: '[data-spot]', margin: 60, zoom: 2, width: 800,
  },
  {
    id: 'dashboard', group: 'drive', state: 'drive',
    // From a raised seat, so that the steering wheel hides no lamp.
    args: {
      map: 'two-way', settings: { driverFovDeg: 50, seatPositions: { sedan: { foreAftCm: -10, heightCm: 5 } } },
      keys: [['h', 0.1], ['l', 0.1], ['k', 0.1]], look: [0, 150],
      lamps: ['headlights', 'wipers', 'seatbelt', 'hazard', 'left', 'right'],
      spots: ['HeadlightLamp', 'WiperLamp', 'SeatbeltLamp', 'HazardLamp', 'SpeedometerNeedle',
        'IndicatorLeftLamp', 'IndicatorRightLamp', 'ParkingBrakeLamp', 'GearLampP'],
    },
    window: [1280, 720], crop: '[data-spot]', margin: 20, zoom: 2, width: 800,
    // 1 headlights, 2 wipers, 3 seat belt (lit while it is not fastened), 4 hazard lights.
    markers: [
      { selector: '[data-spot="HeadlightLamp"]', place: 'above' },
      { selector: '[data-spot="WiperLamp"]', place: 'above' },
      { selector: '[data-spot="SeatbeltLamp"]', place: 'below' },
      { selector: '[data-spot="HazardLamp"]', place: 'below' },
    ],
  },
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((stage) => /** @type {const} */ ({
    id: `lesson-${stage}`, group: 'ui', state: 'menu', args: { select: stage }, window: PAGE,
    crop: '.lesson-spotlight .illustration-stage', width: 800,
  })),
  {
    id: 'recap-success', group: 'drive', state: 'recap', args: { result: 'success' }, window: [1024, 1000],
    crop: '.recap-popup', width: 1280,
  },
  {
    id: 'recap-fail', group: 'drive', state: 'recap', args: { result: 'fail' }, window: [1024, 1000],
    crop: '.recap-popup', width: 1280,
  },
  {
    // `drive`: the drawing shows what stands on the map.
    id: 'attempt-path', group: 'drive', state: 'attemptPath', window: [1280, 1000],
    crop: '.path-drawing, .path-view__slider', zoom: 2, width: 800,
    // 1 start, 2 bay, 3 stop, 4 closest distance, 5 slider.
    markers: [
      '[data-part="start"]', '[data-part="bay"]', { selector: '[data-part="stop"]', place: 'above' },
      { selector: '[data-part="closest"]', place: 'below' }, '.path-view__slider input',
    ],
  },
  { id: 'history', group: 'ui', state: 'history', window: PAGE, crop: '.history-list', width: 800 },
  ...[
    // At each of these times the map's people and cars are in view. The main menu shows its pictures nearly
    // square: `menu` is its own view of a map that is too long for that, with the long side upright.
    { map: 'garage', actorsAtS: 20, from: [11, 84, -7], at: [0.5, 0, -7] },
    { map: 'roadside', actorsAtS: 20, from: [-24, 76, 46], at: [11, 0, 2] },
    { map: 'alley', actorsAtS: 29, from: [2, 64, 0], at: [-0.5, 0, 0],
      menu: { from: [1, 85, 17], at: [1, 0, 1] } },
    { map: 'two-way', actorsAtS: 58, from: [0, 84, -34], at: [0, 0, -1.5],
      menu: { from: [-60, 103, 0], at: [-5.5, 0, 0] } },
    { map: 'park', actorsAtS: 28, from: [0, 80, -46], at: [0, 0, -1.5],
      menu: { from: [-63, 107, 0], at: [-6, 0, 0] } },
    { map: 'carpark', actorsAtS: 104, from: [-36, 80, 13], at: [1.5, 0, 0.5] },
  ].map((view) => /** @type {const} */ ({
    id: `map-${view.map}`, group: 'fixture', state: 'mapOverview', args: view, window: [800, 500], width: 640,
  })),
  // By day the same place each time, with houses ahead for the light, and a gate behind for the mirror. At night a
  // street with lamps ahead.
  ...[
    { id: 'night', args: { map: 'roadside', time: 'night' } },
    { id: 'fog', args: { weather: 'fog' } },
    { id: 'storm', args: { weather: 'storm' }, wipers: true },
  ].map(({ id, args, wipers }) => /** @type {const} */ ({
    id, group: 'drive', state: 'drive', window: SCREEN, width: 800,
    args: {
      map: 'alley', ...args, gear: 'D',
      keys: [['b', 0.1], ['l', 0.1], ...wipers ? [['k', 0.1]] : [], ['w', 1.5], ['s', 1.5]],
      lamps: ['headlights', ...wipers ? ['wipers'] : []],
    },
  })),
  {
    id: 'bay-practice', group: 'drive', state: 'drive',
    // Stopped just before the gravel parking place, with its first bay marked.
    args: {
      map: 'park', settings: { cameraMode: 'chase' }, gear: 'D',
      keys: [['b', 0.1], ['w', 5], ['s', 2.2], ['f', 0.05]], settleS: 0.1,
    },
    window: SCREEN, width: 800,
  },
  {
    id: 'contact', group: 'drive', state: 'contact',
    args: { map: 'two-way', settings: { cameraMode: 'chase' }, keys: [['b', 0.1]] }, window: [1024, 536], width: 800,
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
