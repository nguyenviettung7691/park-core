import { describe, expect, it } from 'vitest';
import {
  applyGraphicsPreset,
  createDefaultGraphicsSettings,
  DEFAULT_GRAPHICS_CAPABILITIES,
  getGraphicsOptions,
  lowerGraphicsPreset,
  parseGraphicsSettings,
  updateGraphicsSettings,
  type GraphicsCapabilities,
  type GraphicsSettings,
} from './graphics-settings';

const fullCapabilities: GraphicsCapabilities = {
  resolutionScales: [1, 0.75, 0.5],
  frameRateCaps: ['display', 30, 60, 120, 144],
  antialiasSupported: true,
  mirrorQualities: ['high', 'low'],
  overheadQualities: ['high', 'low'],
};

describe('graphics settings defaults and presets', () => {
  it('starts at high quality without an additional frame cap', () => {
    expect(createDefaultGraphicsSettings(fullCapabilities)).toEqual({
      preset: 'high',
      resolutionScale: 1,
      frameRateCap: 'display',
      antialias: true,
      mirrorQuality: 'high',
      overheadQuality: 'high',
    });
  });

  it.each([
    ['high', 1, 'display', true, 'high', 'high'],
    ['balanced', 0.75, 60, true, 'low', 'low'],
    ['performance', 0.5, 60, false, 'low', 'low'],
  ] as const)(
    'maps the %s preset to its configured values',
    (preset, resolutionScale, frameRateCap, antialias, mirrorQuality, overheadQuality) => {
      expect(applyGraphicsPreset(preset, fullCapabilities)).toEqual({
        preset,
        resolutionScale,
        frameRateCap,
        antialias,
        mirrorQuality,
        overheadQuality,
      });
    },
  );
});

describe('graphics settings capability handling', () => {
  it('uses only supported choices for defaults and visible options', () => {
    const limited: GraphicsCapabilities = {
      resolutionScales: [0.5],
      frameRateCaps: [30],
      antialiasSupported: false,
      mirrorQualities: ['low'],
      overheadQualities: ['low'],
    };

    expect(createDefaultGraphicsSettings(limited)).toEqual({
      preset: 'high',
      resolutionScale: 0.5,
      frameRateCap: 30,
      antialias: false,
      mirrorQuality: 'low',
      overheadQuality: 'low',
    });
    expect(getGraphicsOptions(limited)).toEqual({
      resolutionScales: [0.5],
      frameRateCaps: [30],
      antialiasSupported: false,
      mirrorQualities: ['low'],
      overheadQualities: ['low'],
    });
  });

  it('falls back to supported high defaults for malformed persisted data', () => {
    expect(parseGraphicsSettings({
      preset: 'ultra',
      resolutionScale: 2,
      frameRateCap: 'unlimited',
      antialias: true,
      mirrorQuality: 'ultra',
      overheadQuality: 'ultra',
    }, fullCapabilities)).toEqual(createDefaultGraphicsSettings(fullCapabilities));
  });

  it('preserves the prior render scale when loading a legacy settings record', () => {
    expect(parseGraphicsSettings({ resolutionScale: 0.75 }, fullCapabilities)).toEqual({
      preset: 'custom',
      resolutionScale: 0.75,
      frameRateCap: 'display',
      antialias: true,
      mirrorQuality: 'high',
      overheadQuality: 'high',
    });
  });

  it('marks a changed setting as custom', () => {
    const initial: GraphicsSettings = createDefaultGraphicsSettings(fullCapabilities);
    expect(updateGraphicsSettings(initial, { resolutionScale: 0.75 }, fullCapabilities)).toEqual({
      ...initial,
      preset: 'custom',
      resolutionScale: 0.75,
    });
  });
});

describe('the level below the current one (#174)', () => {
  const custom = (patch: Parameters<typeof updateGraphicsSettings>[1]) =>
    updateGraphicsSettings(applyGraphicsPreset('high', DEFAULT_GRAPHICS_CAPABILITIES), patch,
      DEFAULT_GRAPHICS_CAPABILITIES);
  const below = (settings: GraphicsSettings) => lowerGraphicsPreset(settings, DEFAULT_GRAPHICS_CAPABILITIES);

  it('goes one preset down at a time, and ends at the lowest', () => {
    const preset = (name: 'high' | 'balanced' | 'performance') =>
      applyGraphicsPreset(name, DEFAULT_GRAPHICS_CAPABILITIES);
    expect(below(preset('high'))).toBe('balanced');
    expect(below(preset('balanced'))).toBe('performance');
    expect(below(preset('performance'))).toBeNull();
  });

  it('never turns up what the learner turned down by hand', () => {
    // Balanced would switch edge smoothing on again.
    expect(below(custom({ antialias: false }))).toBe('performance');
    // Balanced would raise the resolution.
    expect(below(custom({ resolutionScale: 0.5 }))).toBe('performance');
    expect(below(custom({ mirrorQuality: 'low' }))).toBe('balanced');
  });

  it('has nothing for a 30 FPS cap: every preset allows more', () => {
    expect(below(custom({ frameRateCap: 30 }))).toBeNull();
    expect(below(custom({ frameRateCap: 60 }))).toBe('balanced');
  });

  it('has nothing for custom settings no higher than the lowest preset', () => {
    const lowest = { resolutionScale: 0.5, antialias: false, mirrorQuality: 'low', overheadQuality: 'low' } as const;
    // A lower cap alone draws no frame faster.
    expect(below(custom({ ...lowest, frameRateCap: 'display' }))).toBeNull();
    expect(below(custom({ ...lowest, antialias: true }))).toBe('performance');
  });
});
