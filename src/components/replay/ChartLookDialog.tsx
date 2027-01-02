import React from 'react';
import { Candle } from '../../replay/engine';
import { ChartLook, ChartType, DEFAULT_LOOK, LineLook, LOOK_PRESETS, resolveLook, saveLook, useChartLook } from '../../replay/chartLook';
import { offsetText, TIMEZONES } from '../../replay/timezone';
import { ReplayDialog } from './IndicatorPicker';
import { ColorField, NumberField, Toggle } from './IndicatorSettings';
import { ReplayChart } from './ReplayChart';

const TYPES: Record<ChartType, string> = { candles: 'Candles', hollow: 'Hollow', heikin: 'Heikin Ashi', bars: 'Bars', line: 'Line', area: 'Area' };
const LINES: Record<LineLook, string> = { dashed: 'Dashed', dotted: 'Dotted', solid: 'Solid' };

/** Made-up prices for the preview, the same each time. */
const SAMPLE: Candle[] = (() => {
  let close = 100;
  return Array.from({ length: 160 }, (_, i) => {
    const open = close;
    close = open + Math.sin(i / 9) * 0.55 + Math.sin(i * 2.3) * 0.7 + Math.cos(i * 5.1) * 0.35;
    const reach = 0.25 + Math.abs(Math.sin(i * 3.7)) * 0.6;
    return { time: 1_760_000_400 + i * 900, open, close, high: Math.max(open, close) + reach, low: Math.min(open, close) - reach, volume: 400 + Math.abs(Math.sin(i * 1.9)) * 900 };
  });
})();
const NONE: never[] = [];
const ignore = () => {};

interface ChartLookDialogProps {
  isLight: boolean;
  winColor: string;
  lossColor: string;
  onClose: () => void;
}

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-center gap-3 min-h-11 py-1"><span className="mr-auto text-[13px] text-zinc-300">{label}</span>{children}</div>
);

const Group: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="look-group"><h4 className="pb-1 text-xs font-semibold text-zinc-500">{title}</h4>{children}</section>
);

/** How the charts look. Changes are saved and shown on every chart at once. */
export const ChartLookDialog: React.FC<ChartLookDialogProps> = ({ isLight, winColor, lossColor, onClose }) => {
  const app = { isLight, winColor, lossColor };
  const look = useChartLook();
  const shown = resolveLook(look, app);
  const set = (change: Partial<ChartLook>) => saveLook({ ...look, ...change });
  const hasBars = look.type !== 'line' && look.type !== 'area';
  const hasBodies = hasBars && look.type !== 'bars';
  const color = (label: string, key: 'up' | 'down' | 'borderUp' | 'borderDown' | 'wickUp' | 'wickDown' | 'line' | 'text' | 'grid' | 'crosshair' | 'background') => (
    <ColorField label={label} value={shown[key]} onChange={value => set({ [key]: value })} />
  );
  const toggle = (label: string, key: 'hasBorders' | 'hasWicks' | 'gridVertical' | 'gridHorizontal' | 'hasVolume' | 'hasPrices' | 'hasPriceLine' | 'hasCountdown' | 'hasWatermark' | 'hasNews' | 'isLog') => (
    <Toggle label={label} checked={look[key]} onChange={value => set({ [key]: value })} />
  );

  return (
    <ReplayDialog title="Chart customization" onClose={onClose} className="sm:max-w-4xl">
      <div className="look-body">
        <div className="look-preview" aria-label="Preview">
          <ReplayChart
            viewKey="look" candles={SAMPLE} digits={2} seconds={900} pair="Preview" levels={NONE} markers={NONE} indicators={NONE} recipes={NONE}
            {...app} onMoveLevel={ignore} onIndicatorFailed={ignore}
          />
        </div>
        <div className="look-settings">
          <Group title="Ready-made looks">
            <div className="look-presets">
              {LOOK_PRESETS.map(preset => {
                const c = resolveLook({ ...DEFAULT_LOOK, ...preset.colors }, app);
                const isOn = Object.entries(preset.colors).every(([key, value]) => look[key as keyof ChartLook] === value);
                return (
                  <button key={preset.id} type="button" aria-pressed={isOn} onClick={() => set(preset.colors)}>
                    <span style={{ background: preset.colors.backgroundEnd ? `linear-gradient(${c.background}, ${preset.colors.backgroundEnd})` : c.background }} aria-hidden="true">
                      <i style={{ height: '45%', background: c.down }} /><i style={{ height: '65%', background: c.up }} /><i style={{ height: '35%', background: c.down }} /><i style={{ height: '75%', background: c.up }} />
                    </span>
                    {preset.name}
                  </button>
                );
              })}
            </div>
          </Group>

          <Group title="Chart type">
            <div className="look-types" role="group" aria-label="Chart type">
              {(Object.keys(TYPES) as ChartType[]).map(type => (
                <button key={type} type="button" aria-pressed={look.type === type} onClick={() => set({ type })} className={`replay-chip is-small ${look.type === type ? 'is-selected' : ''}`}>{TYPES[type]}</button>
              ))}
            </div>
            {look.type === 'heikin' && <p className="pt-2 text-xs text-zinc-500">Heikin Ashi smooths the candles, so they don’t show the exact prices. Trades still use the real ones.</p>}
          </Group>

          <Group title={hasBars ? 'Candles' : 'Line'}>
            {hasBars && <Row label={hasBodies ? 'Body, up and down' : 'Bars, up and down'}>{color('Up colour', 'up')}{color('Down colour', 'down')}</Row>}
            {hasBodies && look.type !== 'hollow' && <Row label="Borders">{look.hasBorders && <>{color('Up border', 'borderUp')}{color('Down border', 'borderDown')}</>}{toggle('Borders', 'hasBorders')}</Row>}
            {hasBodies && <Row label="Wicks">{look.hasWicks && <>{color('Up wick', 'wickUp')}{color('Down wick', 'wickDown')}</>}{toggle('Wicks', 'hasWicks')}</Row>}
            {!hasBars && <Row label="Line colour">{color('Line colour', 'line')}</Row>}
            <Row label="Volume">{toggle('Volume', 'hasVolume')}</Row>
          </Group>

          <Group title="Background">
            <Row label="Colour">{color('Background', 'background')}</Row>
            <Row label="Fade to a second colour">
              {look.backgroundEnd && <ColorField label="Second background colour" value={look.backgroundEnd} onChange={backgroundEnd => set({ backgroundEnd })} />}
              <Toggle label="Fade to a second colour" checked={look.backgroundEnd !== ''} onChange={isOn => set({ backgroundEnd: isOn ? (shown.isLight ? '#dbeafe' : '#1e1b4b') : '' })} />
            </Row>
            <Row label="Upright grid lines">{toggle('Upright grid lines', 'gridVertical')}</Row>
            <Row label="Level grid lines">{toggle('Level grid lines', 'gridHorizontal')}</Row>
            {(look.gridVertical || look.gridHorizontal) && <Row label="Grid colour">{color('Grid colour', 'grid')}</Row>}
            <Row label="Market name behind the chart">{toggle('Market name behind the chart', 'hasWatermark')}</Row>
          </Group>

          <Group title="Crosshair">
            <Row label="Line">
              <select aria-label="Crosshair line" value={look.crosshairLine} onChange={e => set({ crosshairLine: e.target.value as LineLook })} className="look-select">
                {Object.entries(LINES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
              {color('Crosshair colour', 'crosshair')}
            </Row>
          </Group>

          <Group title="Prices and scale">
            <Row label="Text size and colour">
              <NumberField label="Text size" className="look-select" value={look.textSize} min={8} max={20} isWhole onChange={textSize => set({ textSize })} />
              {color('Text colour', 'text')}
            </Row>
            <Row label="Open, high, low and close">{toggle('Open, high, low and close', 'hasPrices')}</Row>
            <Row label="Line at the last price">{toggle('Line at the last price', 'hasPriceLine')}</Row>
            <Row label="Time left on the candle, below the price (live chart)">{toggle('Time left on the candle', 'hasCountdown')}</Row>
            <Row label="Big news and company results (live chart)">{toggle('Big news events', 'hasNews')}</Row>
            <Row label="Time zone">
              <select aria-label="Time zone" value={look.timezone} onChange={e => saveLook({ ...look, timezone: e.target.value })} className="look-select draw-wide">
                {TIMEZONES.map(([id, name]) => <option key={id} value={id}>{id === 'UTC' ? 'UTC' : `${name} (${offsetText(id)})`}</option>)}
              </select>
            </Row>
            <Row label="Logarithmic scale">{toggle('Logarithmic scale', 'isLog')}</Row>
          </Group>
        </div>
      </div>
      <div className="flex gap-2 p-4 border-t border-zinc-800">
        <button type="button" onClick={() => saveLook({ ...DEFAULT_LOOK, timezone: look.timezone, hasNews: look.hasNews })} className="replay-button">Reset everything</button>
        <button type="button" onClick={onClose} className="replay-button is-strong ml-auto">Done</button>
      </div>
    </ReplayDialog>
  );
};
