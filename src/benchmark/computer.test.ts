import { describe, expect, it } from 'vitest';
import { chipName, fillDetail, measureRefreshHz, readComputer, type BrowserPort } from './computer';

const REFERENCE = {
  vendor: 'Google Inc. (AMD)',
  renderer: 'ANGLE (AMD, AMD Radeon RX 7700 XT (0x0000747E) Direct3D11 vs_5_0 ps_5_0, D3D11)',
};

function browser(
  hints: Partial<Record<'platform' | 'platformVersion', string>> & { brands?: readonly [string, string][] } = {},
  rest: Partial<Omit<BrowserPort, 'userAgentData'>> = {},
): BrowserPort {
  const { brands = [['Not:A-Brand', '24.0.0.0'], ['Chromium', '159.0.7900.41'], ['Google Chrome', '159.0.7900.41']],
    platform = 'Windows', platformVersion = '19.0.0' } = hints;
  return {
    deviceMemory: 32, hardwareConcurrency: 16, ...rest,
    userAgentData: { getHighEntropyValues: async () => ({
      platform, platformVersion, fullVersionList: brands.map(([brand, version]) => ({ brand, version })),
    }) },
  };
}
const texts = async (port: BrowserPort, renderer: typeof REFERENCE | null = REFERENCE) => {
  const { details } = await readComputer(renderer, port);
  return Object.fromEntries(Object.entries(details).map(([key, value]) => [key, value.text]));
};

describe('the name of the graphics chip', () => {
  it.each([
    [REFERENCE.renderer, 'AMD Radeon RX 7700 XT'],
    ['ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E9B) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel(R) UHD Graphics 630'],
    ['ANGLE (Intel, Mesa Intel(R) UHD Graphics (RPL-P), OpenGL 4.6)', 'Intel(R) UHD Graphics (RPL-P)'],
    ['ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3060/PCIe/SSE2, OpenGL 4.5.0)', 'NVIDIA GeForce RTX 3060'],
    ['ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)', 'Apple M1 Pro'],
    ['Mesa Intel(R) UHD Graphics (RPL-P)', 'Intel(R) UHD Graphics (RPL-P)'],
  ])('is read from %s', (renderer, name) => expect(chipName(renderer)).toBe(name));

  it.each([
    'Brave', 'WebKit WebGL', 'Apple GPU', 'Intel', 'qX3vbk9P',
    'ANGLE (NVIDIA, NVIDIA GeForce GTX 980 Direct3D11 vs_5_0 ps_5_0), or similar',
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    'ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)',
  ])('is not taken from %s', (renderer) => expect(chipName(renderer)).toBeNull());
});

describe('what the browser says about the computer', () => {
  it('reads the reference computer, and leaves out what no page can read', async () => {
    const { details, threads } = await readComputer(REFERENCE, browser());
    expect(details).toEqual({
      gpu: { text: 'AMD Radeon RX 7700 XT', said: 'AMD Radeon RX 7700 XT' },
      ram: { text: '≥32 GB', said: '32' },
      os: { text: 'Windows 11', said: 'Windows 19.0.0' },
      browser: { text: 'Google Chrome 159.0.7900.41', said: 'Google Chrome 159.0.7900.41' },
    });
    expect(threads).toBe(16);
  });

  it.each([
    ['Windows', '10.0.0', 'Windows 10'], ['Windows', '13.0.0', 'Windows 11'], ['macOS', '26.1.0', 'macOS 26.1.0'],
    ['Linux', '', 'Linux'],
  ])('names the system: %s %s', async (platform, platformVersion, name) =>
    expect((await texts(browser({ platform, platformVersion }))).os).toBe(name));

  it.each([['Windows', '0.3.0'], ['Windows', ''], ['', '19.0.0'], ['Unknown', '1.0.0']])(
    'does not guess the system from "%s" "%s"', async (platform, platformVersion) =>
      expect((await texts(browser({ platform, platformVersion }))).os).toBeUndefined());

  it.each([
    [[['Microsoft Edge', '159.0.3500.20'], ['Chromium', '159.0.7900.41'], ['Not)A;Brand', '8.0.0.0']], 'Microsoft Edge 159.0.3500.20'],
    [[['Chromium', '159.0.7900.41'], ['Not_A Brand', '99.0.0.0']], 'Chromium 159.0.7900.41'],
    // Not a version that anyone was given: the browser leaves the rest out.
    [[['Chromium', '159.0.0.0'], ['Brave', '159.0.0.0'], ['Not/A)Brand', '8.0.0.0']], 'Brave 159'],
  ] as const)('names the browser itself, not the engine or the made-up brand: %j', async (brands, name) =>
    expect((await texts(browser({ brands: brands.map(([a, b]) => [a, b]) }))).browser).toBe(name));

  // Browsers stop counting at 8 or at 32, so the computer may have more.
  it.each([[4, '4 GB'], [8, '≥8 GB'], [16, '16 GB'], [32, '≥32 GB']])('writes %i GB of memory as %s', async (gb, text) =>
    expect((await texts(browser({}, { deviceMemory: gb }))).ram).toBe(text));

  it('takes no number from a browser that hides the chip, because it makes those up too', async () => {
    const brave = browser({ brands: [['Brave', '159.0.0.0'], ['Chromium', '159.0.0.0']] });
    expect(await texts(brave, { vendor: 'Brave', renderer: 'Brave' })).toEqual({ os: 'Windows 11', browser: 'Brave 159' });
    expect(await texts(brave)).toEqual({ gpu: 'AMD Radeon RX 7700 XT', os: 'Windows 11', browser: 'Brave 159' });
    expect((await readComputer(REFERENCE, brave)).threads).toBeNull();
    expect((await readComputer({ renderer: 'hidden' }, browser())).details.ram).toBeUndefined();
  });

  it('still trusts the numbers when the page is only drawn by the processor', async () => {
    const software = { vendor: 'Google Inc. (Google)', renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)' };
    expect(await texts(browser(), software)).toMatchObject({ ram: '≥32 GB' });
    expect(await texts(browser(), software)).not.toHaveProperty('gpu');
  });

  it('gives what is left when the browser knows none of this, or refuses', async () => {
    expect(await readComputer(null, {})).toEqual({ details: {}, threads: null });
    const refusing: BrowserPort = { userAgentData: { getHighEntropyValues: () => Promise.reject(new Error('denied')) } };
    expect((await readComputer(REFERENCE, refusing)).details).toEqual({
      gpu: { text: 'AMD Radeon RX 7700 XT', said: 'AMD Radeon RX 7700 XT' },
    });
  });
});

describe('what goes into a box', () => {
  const now = { text: 'Windows 11', said: 'Windows 19.0.0' };

  it('takes what was entered last as long as the browser says the same, because that says more', () => {
    expect(fillDetail('os', now, { text: 'Windows 11 build 26300', said: 'Windows 19.0.0' }))
      .toEqual({ text: 'Windows 11 build 26300', source: 'remembered' });
  });

  it('takes the new reading when the browser says something else than then', () => {
    expect(fillDetail('os', now, { text: 'Windows 11 build 26200', said: 'Windows 18.0.0' }))
      .toEqual({ text: 'Windows 11', source: 'read' });
  });

  it('always takes the browser and the refresh rate as they are now', () => {
    expect(fillDetail('browser', { text: 'Google Chrome 160', said: 'Google Chrome 160' }, { text: 'Google Chrome 159' }))
      .toEqual({ text: 'Google Chrome 160', source: 'read' });
    expect(fillDetail('refresh', { text: '144', said: '144' }, { text: '60', said: '144' }))
      .toEqual({ text: '144', source: 'read' });
  });

  it('says that a text is read when nothing was added to it', () => {
    expect(fillDetail('os', now, { text: 'Windows 11', said: 'Windows 19.0.0' })).toEqual({ text: 'Windows 11', source: 'read' });
  });

  it('takes what was entered last where the browser says nothing, and otherwise leaves the box empty', () => {
    expect(fillDetail('driver', undefined, { text: '25.11.1' })).toEqual({ text: '25.11.1', source: 'remembered' });
    expect(fillDetail('driver', undefined, undefined)).toBeNull();
  });
});

describe('measuring the refresh rate', () => {
  /** Frames that come `gapsMs` apart, over and over, on a clock of their own. */
  function screen(gapsMs: readonly number[]) {
    let time = 0, index = 0;
    const timers: (() => void)[] = [];
    return {
      requestFrame: (callback: (time: number) => void) => {
        if (gapsMs.length === 0) return 0;
        time += gapsMs[index++ % gapsMs.length]!;
        const at = time;
        queueMicrotask(() => callback(at));
        return index;
      },
      cancelFrame: () => undefined,
      after: (callback: () => void) => { timers.push(callback); return () => undefined; },
      expire: () => timers.forEach((run) => run()),
    };
  }

  it.each([
    [[16.7, 16.6, 16.7], 60], [[1000 / 59.94], 60], [[6.9, 7, 6.9, 6.9, 7], 144], [[8.3, 8.4, 8.3], 120], [[1000 / 74.97], 75],
  ])('gives whole hertz from frames %j ms apart', async (gaps, hertz) =>
    expect(await measureRefreshHz(screen(gaps))).toBe(hertz));

  it('does not count the odd frame that was late', async () => {
    const gaps = [...new Array<number>(9).fill(1000 / 60), 50];
    expect(await measureRefreshHz(screen(gaps))).toBe(60);
  });

  it('gives up when the frames come at no steady rate, or not at all', async () => {
    expect(await measureRefreshHz(screen([5, 40, 12, 90, 25, 60]))).toBeNull();
    const hidden = screen([]);
    const measured = measureRefreshHz(hidden);
    hidden.expire();
    expect(await measured).toBeNull();
  });
});
