// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK, heikinAshi, LOOK_PRESETS, parseLook, resolveLook } from './chartLook';

const app = { isLight: false, winColor: '#00ff00', lossColor: '#ff0000' };

describe('chart look', () => {
  it('keeps good settings and replaces damaged ones', () => {
    expect(parseLook(null)).toEqual(DEFAULT_LOOK);
    expect(parseLook('{broken')).toEqual(DEFAULT_LOOK);
    expect(parseLook(JSON.stringify({ type: 'area', up: '#123456', down: 'url(x)', textSize: 400, isLog: 'yes' })))
      .toEqual({ ...DEFAULT_LOOK, type: 'area', up: '#123456' });
    LOOK_PRESETS.forEach(p => expect(parseLook(JSON.stringify({ ...DEFAULT_LOOK, ...p.colors }))).toEqual({ ...DEFAULT_LOOK, ...p.colors }));
  });

  it('follows the app until a colour is chosen, and keeps text readable on any background', () => {
    expect(resolveLook(DEFAULT_LOOK, app)).toMatchObject({ up: '#00ff00', wickDown: '#ff0000', isLight: false });
    const onWhite = resolveLook({ ...DEFAULT_LOOK, background: '#ffffff', up: '#0000ff' }, app);
    expect(onWhite).toMatchObject({ isLight: true, up: '#0000ff', borderUp: '#0000ff', text: '#475569' });
  });

  it('works out Heikin Ashi candles', () => {
    const [a, b] = heikinAshi([
      { time: 0, open: 10, high: 14, low: 8, close: 12, volume: 1 }, { time: 60, open: 12, high: 16, low: 11, close: 15, volume: 1 },
    ]);
    expect([a.open, a.close]).toEqual([11, 11]);
    expect([b.open, b.close, b.high, b.low]).toEqual([11, 13.5, 16, 11]);
  });
});
