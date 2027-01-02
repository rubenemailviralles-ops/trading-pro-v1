import React from 'react';
import { ActiveIndicator, findIndicator, IndicatorEntry, isInputActive } from '../../replay/indicators';
import { ReplayDialog } from './IndicatorPicker';

const SOURCES: Record<string, string> = {
  open: 'Open', high: 'High', low: 'Low', close: 'Close', hl2: '(High + Low) / 2', hlc3: '(High + Low + Close) / 3',
  ohlc4: '(Open + High + Low + Close) / 4', hlcc4: '(High + Low + 2 × Close) / 4', volume: 'Volume',
};
const TIMEFRAMES: Record<string, string> = {
  '': 'Same as chart', '1': '1 minute', '5': '5 minutes', '15': '15 minutes', '30': '30 minutes', '60': '1 hour', '240': '4 hours', '1D': '1 day', '1W': '1 week', '1M': '1 month',
};

/** Colour inputs only take #rrggbb, but indicators also use rgba() and #rrggbbaa. */
const splitColor = (color: string): { hex: string; alpha: string } => {
  const parts = /^rgba?\(([^)]+)\)$/i.exec(color)?.[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  if (parts) {
    const toHex = (n: number) => Math.round(n).toString(16).padStart(2, '0');
    return { hex: `#${parts.slice(0, 3).map(toHex).join('')}`, alpha: parts[3] === undefined || parts[3] >= 1 ? '' : toHex(parts[3] * 255) };
  }
  return { hex: /^#[0-9a-f]{6}/i.test(color) ? color.slice(0, 7) : '#888888', alpha: /^#[0-9a-f]{8}$/i.test(color) ? color.slice(7) : '' };
};

export const ColorField: React.FC<{ label: string; value: string; onChange: (color: string) => void }> = ({ label, value, onChange }) => {
  const { hex, alpha } = splitColor(value);
  return <input type="color" aria-label={label} value={hex} onChange={e => onChange(e.target.value + alpha)} className="replay-color" />;
};

export const Toggle: React.FC<{ label: string; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }> = ({ label, checked, disabled, onChange }) => (
  <button type="button" role="switch" aria-label={label} aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} className="replay-switch"><span /></button>
);

const FIELD = 'w-40 h-9 px-2.5 rounded-lg border border-zinc-800 bg-zinc-950 text-[13px] text-zinc-100 tabular-nums disabled:opacity-40';

/** The control for one indicator setting. */
export const InputField: React.FC<{ input: IndicatorEntry['inputConfig'][number]; values: Record<string, unknown>; onChange: (value: unknown) => void }> = ({ input, values, onChange }) => {
  const label = input.title || input.id;
  const value = values[input.id];
  const disabled = !isInputActive(input, values);
  const select = (options: Record<string, string>) => (
    <select aria-label={label} disabled={disabled} value={String(value)} onChange={e => onChange(input.options?.find(o => String(o) === e.target.value) ?? e.target.value)} className={FIELD}>
      {Object.entries(String(value) in options ? options : { ...options, [String(value)]: String(value) }).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
    </select>
  );
  if (input.type === 'bool') return <Toggle label={label} checked={Boolean(value)} disabled={disabled} onChange={onChange} />;
  if (input.type === 'color') return <ColorField label={label} value={String(value)} onChange={onChange} />;
  if (input.type === 'source') return select(SOURCES);
  if (input.type === 'timeframe' && !input.options) return select(TIMEFRAMES);
  if (input.options) return select(Object.fromEntries(input.options.map(o => [String(o), input.optionsTitles?.[String(o)] ?? String(o)])));
  if (input.type === 'int' || input.type === 'float') {
    return <NumberField label={label} className={FIELD} disabled={disabled} value={Number(value)} min={input.min} max={input.max} isWhole={input.type === 'int'} step={input.step} onChange={onChange} />;
  }
  return <input type="text" aria-label={label} disabled={disabled} value={String(value ?? '')} onChange={e => onChange(e.target.value)} className={FIELD} />;
};

interface IndicatorSettingsProps {
  indicator: ActiveIndicator;
  onChange: (indicator: ActiveIndicator) => void;
  onRemove: () => void;
  onClose: () => void;
}

export const IndicatorSettings: React.FC<IndicatorSettingsProps> = ({ indicator, onChange, onRemove, onClose }) => {
  const entry = findIndicator(indicator.id)!;
  const values: Record<string, unknown> = { ...entry.defaultInputs, ...indicator.inputs };
  const setInput = (id: string, value: unknown) => onChange({ ...indicator, inputs: { ...indicator.inputs, [id]: value } });
  const plots = entry.plotConfig.filter(p => p.display !== 'none' && p.color !== 'transparent' && (entry.lines?.includes(p.id) ?? true));

  let group: string | undefined;
  return (
    <ReplayDialog title={entry.name} onClose={onClose} className="sm:max-w-md">
      <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-3">
        {entry.inputConfig.map(input => {
          const label = input.title || input.id;
          const heading = input.group !== group && input.group;
          group = input.group;
          return (
            <React.Fragment key={input.id}>
              {heading && <h4 className="pt-4 pb-1 text-xs font-semibold text-zinc-500">{heading}</h4>}
              <div className="flex items-center justify-between gap-4 min-h-11 py-1" title={input.tooltip}>
                <span className={`text-[13px] ${isInputActive(input, values) ? 'text-zinc-300' : 'text-zinc-600'}`}>{label}</span>
                <InputField input={input} values={values} onChange={value => setInput(input.id, value)} />
              </div>
            </React.Fragment>
          );
        })}
        {plots.length > 0 && <h4 className="pt-4 pb-1 text-xs font-semibold text-zinc-500">Style</h4>}
        {plots.map(plot => {
          const override = indicator.plots[plot.id];
          const name = plot.title || plot.id;
          const setPlot = (change: object) => onChange({ ...indicator, plots: { ...indicator.plots, [plot.id]: { ...override, ...change } } });
          return (
            <div key={plot.id} className="flex items-center gap-3 min-h-11 py-1">
              <span className="mr-auto text-[13px] text-zinc-300">{name}</span>
              <ColorField label={`${name} colour`} value={override?.color ?? plot.color} onChange={color => setPlot({ color })} />
              <Toggle label={`Show ${name}`} checked={override?.visible ?? true} onChange={visible => setPlot({ visible })} />
            </div>
          );
        })}
        {entry.credit && (
          <p className="mt-4 pt-3 border-t border-zinc-800 text-xs leading-relaxed text-zinc-500">
            “{entry.credit.title}” by {entry.credit.author}, shared under the <a href={entry.credit.link} target="_blank" rel="noreferrer" className="underline">{entry.credit.licence}</a>. <a href={entry.credit.source} target="_blank" rel="noreferrer" className="underline">Read its code</a>
          </p>
        )}
      </div>
      <div className="flex gap-2 p-4 border-t border-zinc-800">
        <button type="button" onClick={onRemove} className="replay-button is-danger">Remove</button>
        <button type="button" onClick={() => onChange({ ...indicator, inputs: {}, plots: {} })} className="replay-button">Reset</button>
        <button type="button" onClick={onClose} className="replay-button is-strong ml-auto">Done</button>
      </div>
    </ReplayDialog>
  );
};

/** Lets the field be empty or half typed, and passes on only numbers the indicator accepts. */
export const NumberField: React.FC<{
  label: string; className: string; disabled?: boolean; value: number; min?: number; max?: number; step?: number; isWhole: boolean; onChange: (value: number) => void;
}> = ({ label, className, disabled, value, min, max, step, isWhole, onChange }) => {
  const [text, setText] = React.useState(String(value));
  React.useEffect(() => { setText(current => (Number(current) === value && current !== '' ? current : String(value))); }, [value]);
  return (
    <input
      type="number" aria-label={label} className={className} disabled={disabled} value={text} min={min} max={max} step={step ?? (isWhole ? 1 : 'any')}
      onChange={e => {
        setText(e.target.value);
        const number = Number(e.target.value);
        if (e.target.value === '' || !Number.isFinite(number) || (isWhole && !Number.isInteger(number))) return;
        if ((min !== undefined && number < min) || (max !== undefined && number > max)) return;
        onChange(number);
      }}
      onBlur={() => setText(String(value))}
    />
  );
};
