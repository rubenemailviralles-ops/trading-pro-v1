import React, { useState } from 'react';
import { ArrowDownUp, ChevronDown, Copy, FilePlus2, Layers, Pencil, Trash2 } from 'lucide-react';
import { saveLook, useChartLook } from '../../replay/chartLook';
import { offsetText, TIMEZONES } from '../../replay/timezone';
import { SavedChart } from '../../replay/savedCharts';
import { Drawings } from '../../replay/useDrawings';
import { ReplayDialog } from './IndicatorPicker';
import { localeOr } from '../../i18n';

const countText = (n: number) => `${n} ${n === 1 ? 'drawing' : 'drawings'}`;
const dayText = (moment: number) => new Date(moment).toLocaleDateString(localeOr('en-GB'), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const ChartRow: React.FC<{ chart: SavedChart; isOpen: boolean; drawings: Drawings; onOpen: () => void }> = ({ chart, isOpen, drawings, onOpen }) => {
  const [name, setName] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const rename = () => { if (name !== null) drawings.rename(chart, name); setName(null); };
  return (
    <li className={`chart-row ${isOpen ? 'is-open' : ''}`}>
      {name === null ? (
        <button type="button" className="chart-open" aria-current={isOpen} onClick={onOpen}>
          <span>{chart.name}</span>
          <small>{countText(chart.drawings.length)}, {dayText(chart.updatedAt)}</small>
        </button>
      ) : (
        <form className="chart-open" onSubmit={e => { e.preventDefault(); rename(); }}>
          <input autoFocus aria-label="Chart name" maxLength={60} value={name} onChange={e => setName(e.target.value)} onBlur={rename} onFocus={e => e.target.select()} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setName(null); } }} className="draw-field" />
        </form>
      )}
      <button type="button" onClick={() => setName(chart.name)} className="replay-icon" title="Rename" aria-label={`Rename ${chart.name}`}><Pencil className="w-4 h-4" /></button>
      <button type="button" onClick={() => drawings.duplicate(chart)} className="replay-icon" title="Make a copy" aria-label={`Copy ${chart.name}`}><Copy className="w-4 h-4" /></button>
      <button
        type="button" title={isDeleting ? 'Tap again to delete' : 'Delete'} aria-label={isDeleting ? `Tap again to delete ${chart.name}` : `Delete ${chart.name}`} className={`replay-icon ${isDeleting ? 'is-danger' : ''}`}
        onClick={() => { if (isDeleting) drawings.deleteChart(chart); else setIsDeleting(true); }} onBlur={() => setIsDeleting(false)}
      >
        <Trash2 className="w-4 h-4" />{isDeleting && <span className="text-xs">Sure?</span>}
      </button>
    </li>
  );
};

/** On a full touch screen the chart has all the room, and this brings the trade form back over it. */
export const TradePanelButton: React.FC<{ isOpen: boolean; onToggle: () => void }> = ({ isOpen, onToggle }) => (
  <button type="button" aria-pressed={isOpen} onClick={onToggle} className="replay-button panel-toggle"><ArrowDownUp className="w-4 h-4" />Trade</button>
);

/** Under the chart: the saved chart that is open, and the time zone. */
export const ChartFooter: React.FC<{ drawings: Drawings; pair: string }> = ({ drawings, pair }) => {
  const look = useChartLook();
  const [isOpen, setIsOpen] = useState(false);
  const { chart, charts } = drawings;
  return (
    <div className="chart-footer">
      <button type="button" onClick={() => setIsOpen(true)} className="chart-name" title="Saved charts">
        <Layers className="w-3.5 h-3.5" /><span>{chart?.name ?? 'Empty chart'}</span><ChevronDown className="w-3.5 h-3.5" />
      </button>
      <button type="button" onClick={drawings.startEmpty} disabled={!chart} className="chart-name" title="Open the same market on an empty chart. This one stays saved."><FilePlus2 className="w-3.5 h-3.5" /><span>New empty chart</span></button>
      <label className="chart-zone" title="Time zone of the chart">
        <span>{offsetText(look.timezone)}</span>
        <select aria-label="Time zone" value={look.timezone} onChange={e => saveLook({ ...look, timezone: e.target.value })}>
          {(TIMEZONES.some(([id]) => id === look.timezone) ? TIMEZONES : [...TIMEZONES, [look.timezone, look.timezone]]).map(([id, name]) => <option key={id} value={id}>{id === 'UTC' ? 'UTC' : `${name} (${offsetText(id)})`}</option>)}
        </select>
        <ChevronDown className="w-3.5 h-3.5" />
      </label>

      {isOpen && (
        <ReplayDialog title={`${pair} charts`} onClose={() => setIsOpen(false)} className="sm:max-w-md">
          <div className="p-3 border-b border-zinc-800">
            <button type="button" onClick={() => { drawings.startEmpty(); setIsOpen(false); }} className="replay-button is-strong w-full"><FilePlus2 className="w-4 h-4" /> New empty chart</button>
          </div>
          <ul className="flex-1 overflow-y-auto overscroll-contain p-2">
            {charts.length === 0 && <li className="p-6 text-center text-[13px] text-zinc-500">Draw on the chart and it is saved here by itself.</li>}
            {charts.map(c => <ChartRow key={c.id} chart={c} isOpen={c.id === chart?.id} drawings={drawings} onOpen={() => { drawings.open(c.id); setIsOpen(false); }} />)}
          </ul>
          <p className="px-5 py-3 border-t border-zinc-800 text-xs text-zinc-500">The live chart and chart replay share this list. Drawings show on every candle size.</p>
        </ReplayDialog>
      )}
    </div>
  );
};
