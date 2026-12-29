// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { CHARTS_SETTING, chartsOf, freeName, openChart, parseCharts, readCharts, SavedChart, saveCharts, withChart, withOpen, withoutChart } from './savedCharts';

const chart = (id: string, name: string, marketId = 'btc', updatedAt = 1): SavedChart => ({ id, name, marketId, drawings: [{}], updatedAt });
const store = { charts: [chart('a', 'BTC chart 1'), chart('b', 'Levels', 'btc', 5), chart('c', 'Gold', 'gold')], open: { 'live:btc': 'a', 'replay:btc': 'b' } };

describe('saved charts', () => {
  beforeEach(() => localStorage.clear());

  it('keeps another chart open for the live chart and the replay', () => {
    expect(openChart(store, 'live', 'btc')?.id).toBe('a');
    expect(openChart(store, 'replay', 'btc')?.id).toBe('b');
    expect(openChart(store, 'live', 'gold')).toBeUndefined();
    expect(openChart(withOpen(store, 'live', 'btc', null), 'live', 'btc')).toBeUndefined();
    expect(openChart(withOpen(store, 'live', 'btc', 'c'), 'live', 'btc')).toBeUndefined(); // another market's
  });

  it('lists the charts of a market, the last one changed first', () => {
    expect(chartsOf(store, 'btc').map(c => c.id)).toEqual(['b', 'a']);
  });

  it('finds a name that is free in the market', () => {
    expect(freeName(store, 'btc', 'BTC chart')).toBe('BTC chart 2');
    expect(freeName(store, 'gold', 'BTC chart')).toBe('BTC chart 1');
  });

  it('replaces, adds and deletes', () => {
    expect(withChart(store, chart('a', 'New name')).charts.map(c => c.name)).toEqual(['New name', 'Levels', 'Gold']);
    expect(withChart(store, chart('d', 'More')).charts).toHaveLength(4);
    const left = withoutChart(store, 'a');
    expect(left.charts.map(c => c.id)).toEqual(['b', 'c']);
    expect(left.open).toEqual({ 'replay:btc': 'b' });
  });

  it('reads back what was saved, and survives broken data', () => {
    saveCharts(store);
    expect(readCharts()).toEqual(store);
    expect(localStorage.getItem(CHARTS_SETTING)).not.toBeNull();
    expect(parseCharts('{"charts":[null,{"id":1},{"id":"a","name":"A","marketId":"btc","drawings":[]}]}').charts).toHaveLength(1);
    expect(parseCharts('nonsense')).toEqual({ charts: [], open: {} });
  });
});
