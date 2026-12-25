import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadAppFacts } from '../../tools/guide/app-facts.mjs';
import { expandTokens, findTokens } from '../../tools/guide/tokens.mjs';
import { controlLabel } from '../input/bindings';
import { calibrationForProfile } from '../input/profiles';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));

const facts = {
  ui: { startStage: 'Bắt đầu bài học', help: 'Trợ giúp', odd: 'A <b> & "c"' },
  stage: { 1: 'Giai đoạn 1' },
  map: { alley: 'Ngõ hẹp' },
  time: { night: 'Ban đêm' },
  weather: { fog: 'Sương mù' },
  fail: { collision: 'Va chạm' },
  key: { seatbelt: ['B'], sound: ['N'], lookLeft: ['chuột'] },
  pad: { seatbelt: ['R3', 'D-pad Trái'], sound: ['N'], lookLeft: ['X'] },
  wheel: { seatbelt: ['B'], sound: ['N'], lookLeft: ['nút 3'] },
  keyboardOnly: {
    pad: { seatbelt: false, sound: true, lookLeft: false },
    wheel: { seatbelt: true, sound: true, lookLeft: false },
  },
};

const labelsEn = {
  'ui:startStage': { vi: 'Bắt đầu bài học', en: 'Start lesson' },
  'ui:help': { vi: 'Trợ giúp', en: 'Help' },
  'ui:odd': { vi: 'A <b> & "c"', en: '<i> & more' },
  'stage:1': { vi: 'Giai đoạn 1', en: 'Stage 1' },
  'map:alley': { vi: 'Ngõ hẹp', en: 'Narrow alley' },
  'time:night': { vi: 'Ban đêm', en: 'Night' },
  'weather:fog': { vi: 'Sương mù', en: 'Fog' },
  'fail:collision': { vi: 'Va chạm', en: 'Collision' },
  'cap:chuột': { vi: 'chuột', en: 'mouse' },
  'cap:D-pad Trái': { vi: 'D-pad Trái', en: 'D-pad Left' },
  'cap:nút 3': { vi: 'nút 3', en: 'button 3' },
};

const figure = (id, caption) => `<figure data-id="${id}">${caption}</figure>`;
const viOptions = { facts, lang: 'vi', labelsEn, figure };
const enOptions = { facts, lang: 'en', labelsEn, figure };
const inVietnamese = (markdown) => expandTokens(markdown, viOptions);
const inEnglish = (markdown) => expandTokens(markdown, enOptions);
const without = (id) => ({ ...enOptions, labelsEn: { ...labelsEn, [id]: undefined } });

describe('findTokens', () => {
  it('lists tokens with their kind, id, caption and line', () => {
    expect(findTokens('# A\r\n{ui:help} và {key:seatbelt}\r\n{shot:menu | Màn hình chính }')).toEqual([
      { kind: 'ui', id: 'help', line: 2 },
      { kind: 'key', id: 'seatbelt', line: 2 },
      { kind: 'shot', id: 'menu', caption: 'Màn hình chính', line: 3 },
    ]);
  });

  it('leaves braces that are not a token shape alone', () => {
    const text = 'a { } b {1, 2} c {} d } e { \n f {';
    expect(findTokens(text)).toEqual([]);
    expect(inVietnamese(text)).toBe(text);
  });

  it.each([
    ['{uii:help}', /line 1.*unknown token kind.*uii:help/],
    ['{ưeather:fog}', /line 1.*malformed token.*ưeather:fog/],
    ['{ủi:help}', /line 1.*malformed token.*ủi:help/],
    ['{UI:help}', /line 1.*unknown token kind/],
    ['{startStage}', /line 1.*malformed token.*\{startStage\}/],
    ['{ui help}', /line 1.*malformed token/],
    ['{ ui:help}', /line 1.*malformed token/],
    ['{ui :help}', /line 1.*malformed token/],
    ['{ui:}', /line 1.*malformed token/],
    ['{ui:help | x}', /line 1.*only shot takes a caption/],
    ['{ui:startStage', /line 1.*unclosed/],
    ['{ui:startStage\n}', /line 1.*unclosed/],
    ['{ui:startStage {ui:help}', /line 1.*unclosed/],
    ['{shot:menu | nhấn {key:seatbelt}}', /line 1.*unclosed/],
    ['ui:help}', /line 1.*missing "\{".*ui:help\}/],
  ])('rejects %j', (markdown, message) => {
    expect(() => findTokens(markdown)).toThrow(message);
  });
});

describe('expandTokens in Vietnamese', () => {
  it('fills a label', () => {
    expect(inVietnamese('Nhấn {ui:startStage}.')).toBe('Nhấn <b class="ui">Bắt đầu bài học</b>.');
  });

  it('fills every label kind', () => {
    expect(inVietnamese('{stage:1}{map:alley}{time:night}{weather:fog}{fail:collision}')).toBe(
      ['Giai đoạn 1', 'Ngõ hẹp', 'Ban đêm', 'Sương mù', 'Va chạm']
        .map((text) => `<b class="ui">${text}</b>`).join(''));
  });

  it('draws keycaps', () => {
    expect(inVietnamese('{key:seatbelt}')).toBe('<kbd>B</kbd>');
    expect(inVietnamese('{key:lookLeft}')).toBe('<kbd>chuột</kbd>');
    expect(inVietnamese('{pad:seatbelt}')).toBe('<kbd>R3</kbd> + <kbd>D-pad Trái</kbd>');
  });

  it('marks a pad action that falls back to the keyboard', () => {
    expect(inVietnamese('{pad:sound}')).toBe('<kbd>N</kbd> (bàn phím)');
  });

  it('draws wheel keycaps and marks those that are keyboard keys', () => {
    expect(inVietnamese('{wheel:lookLeft}')).toBe('<kbd>nút 3</kbd>');
    expect(inVietnamese('{wheel:seatbelt}')).toBe('<kbd>B</kbd> (bàn phím)');
  });

  it('takes the keyboard note from the app, not from caps that look alike', () => {
    const real = { ...viOptions, facts: { ...facts, pad: { ...facts.pad, seatbelt: ['B'] } } };
    expect(expandTokens('{pad:seatbelt}', real)).toBe('<kbd>B</kbd>');
  });

  it('rejects a quoted label that still holds a placeholder, naming it', () => {
    const options = { ...viOptions, facts: { ...facts, ui: { ...facts.ui, step: 'Giữ {button}.' } } };
    expect(() => expandTokens('a\n{ui:step}', options)).toThrow(/line 2.*\{ui:step\}.*\{button\}/);
    expect(expandTokens('{ui:help}', options)).toContain('Trợ giúp');
  });

  it('escapes app text and captions', () => {
    expect(inVietnamese('{ui:odd}')).toBe('<b class="ui">A &lt;b&gt; &amp; &quot;c&quot;</b>');
    expect(inVietnamese('{shot:menu | <x> & y}'))
      .toBe('<figure data-id="menu">&lt;x&gt; &amp; y</figure>');
  });

  it('inserts app text literally', () => {
    const odd = { ...viOptions, facts: { ...facts, ui: { money: "$& $' {ui:x}" } } };
    expect(expandTokens('{ui:money}.', odd)).toBe('<b class="ui">$&amp; $&#39; {ui:x}</b>.');
  });

  it.each([
    ['a\n{ui:startStge}', /line 2.*ui:startStge/],
    ['{ui:constructor}', /line 1.*ui:constructor.*unknown id/],
    ['\n\n{key:horn}', /line 3.*key:horn.*unknown id/],
    ['{wheel:horn}', /line 1.*wheel:horn.*unknown id/],
    ['{stage:10}', /line 1.*stage:10.*unknown id/],
  ])('rejects the unknown id in %j', (markdown, message) => {
    expect(() => inVietnamese(markdown)).toThrow(message);
  });

  it('adds the line to a picture error', () => {
    const failing = { ...viOptions, figure: () => { throw new Error('no such picture'); } };
    expect(() => expandTokens('a\n{shot:nope}', failing)).toThrow(/line 2.*shot:nope.*no such picture/);
  });
});

describe('expandTokens in English', () => {
  it('names the Vietnamese label and its meaning', () => {
    expect(inEnglish('Press {ui:startStage}.'))
      .toBe('Press <b class="ui" lang="vi">Bắt đầu bài học</b> (Start lesson).');
    expect(inEnglish('{map:alley}')).toBe('<b class="ui" lang="vi">Ngõ hẹp</b> (Narrow alley)');
    expect(inEnglish('{ui:odd}')).toContain('(&lt;i&gt; &amp; more)');
  });

  it('explains only the keycaps that are not ASCII', () => {
    expect(inEnglish('{key:seatbelt}')).toBe('<kbd>B</kbd>');
    expect(inEnglish('{pad:seatbelt}'))
      .toBe('<kbd>R3</kbd> + <kbd lang="vi">D-pad Trái</kbd> (D-pad Left)');
    expect(inEnglish('{pad:sound}')).toBe('<kbd>N</kbd> (keyboard)');
    expect(inEnglish('{wheel:lookLeft}')).toBe('<kbd lang="vi">nút 3</kbd> (button 3)');
    expect(inEnglish('{wheel:seatbelt}')).toBe('<kbd>B</kbd> (keyboard)');
  });

  it('rejects a label or keycap with no English entry', () => {
    expect(() => expandTokens('{ui:help}', without('ui:help'))).toThrow(/line 1.*labels-en\.json.*ui:help/);
    expect(() => expandTokens('{key:lookLeft}', without('cap:chuột'))).toThrow(/labels-en\.json.*cap:chuột/);
  });
});

describe('loadAppFacts', () => {
  let app;
  beforeAll(async () => { app = await loadAppFacts(root); });

  it('reads the names and controls from the app', () => {
    const counts = Object.fromEntries(Object.entries(app).map(([name, map]) => [name, Object.keys(map).length]));
    expect(counts).toMatchObject({ stage: 9, map: 6, time: 6, weather: 6, fail: 7, key: 25, pad: 25, wheel: 25 });
    expect(app.ui.startStage).toBe('Bắt đầu bài học');
    expect(app.map.alley).toBe(app.ui.mapAlley);
    expect(app.fail.collision).toBe(app.ui.failureCollision);
    expect(app.key.seatbelt).toEqual(['B']);
    expect(app.pad.seatbelt).toEqual(['R3', 'D-pad Trái']);
  });

  it('reads the values themselves: a lesson, a map, a key and a fail reason', () => {
    expect(app.stage[5]).toBe('Giai đoạn 5 — Ngõ: đỗ song song trong ngõ hẹp');
    expect(app.map.carpark).toBe('Bãi đỗ xe nhiều tầng');
    expect(app.key.indicatorLeft).toEqual(['Q']);
    expect(app.key.wipers).toEqual(['K']);
    expect(app.fail['wheel-stop-mounted']).toBe('Bánh xe vượt qua cục chặn');
  });

  it('fills control placeholders inside labels with the keyboard keys', () => {
    expect(app.ui.tutorialReadyCaption).toBe('Nhấn Escape khi đang lái để tạm dừng');
  });

  it('labels the wheel controls as the app does for a preset wheel', () => {
    const calibrated = {
      source: 'gamepad', kind: 'wheel', calibration: calibrationForProfile('logitech-g29', 'guide'),
      lamps: null, switches: null,
    };
    for (const action of Object.keys(app.wheel)) {
      const label = controlLabel(action, calibrated);
      expect(app.wheel[action], action).toEqual(label.caps);
      expect(app.keyboardOnly.wheel[action], action).toBe(label.keyboardOnly);
    }
    expect(app.wheel.steer).toEqual(['vô lăng']);
    expect(app.wheel.gearShift).toEqual(['nút R / D']);
  });

  it('adds the keyboard note to exactly the pad and wheel actions that have no control of their own', () => {
    const contexts = {
      pad: { source: 'gamepad', kind: 'gamepad', calibration: null, lamps: null, switches: null },
      wheel: {
        source: 'gamepad', kind: 'wheel', calibration: calibrationForProfile('logitech-g29', 'guide'),
        lamps: null, switches: null,
      },
    };
    for (const [kind, context] of Object.entries(contexts)) {
      for (const action of Object.keys(app[kind])) {
        const shown = expandTokens(`{${kind}:${action}}`, { ...viOptions, facts: app });
        expect(shown.endsWith(' (bàn phím)'), `${kind}:${action}`)
          .toBe(controlLabel(action, context).keyboardOnly);
      }
    }
  });

  it('gives every name and keycap as composed letters', () => {
    const strings = (value) => typeof value === 'string' ? [value]
      : typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
    expect(strings(app).filter((value) => value !== value.normalize('NFC'))).toEqual([]);
  });
});
