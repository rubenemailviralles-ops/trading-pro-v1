import React, { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Area, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AgainstTest, compareWithTest, Comparison, judgeAgainst, RScore } from '../liveAgainstTest';
import { ALL_SYSTEMS, DELETED_SYSTEM, tradesOfSystem } from '../liveSystems';
import { LiveTrade, TradingSystem } from '../types';
import { signedR, toneOf } from './shell/Today';

interface LiveAgainstTestProps {
  systems: TradingSystem[];
  trades: LiveTrade[];
  /** The system that the Live page shows, or all of them */
  view: string;
  onView: (id: string) => void;
}

// What needs a decision comes first
const ORDER: Comparison[] = ['worse', 'better', 'in-line', 'early', 'no-live', 'few-tests', 'no-test'];
const PER_TRADE = (score: RScore) => (score.trades === 0 ? '–' : signedR(score.averageR));

/** Whether live trades do what the system's own backtests promised. */
export const LiveAgainstTest: React.FC<LiveAgainstTestProps> = ({ systems, trades, view, onView }) => {
  const only = view === ALL_SYSTEMS && systems.length === 1 ? systems[0] : systems.find(s => s.id === view);
  return (
    <div className="space-y-4 text-left">
      <div>
        <h4 className="text-xs font-semibold text-zinc-200">Live against test</h4>
        {only && <p translate="no" className="mt-1 text-[13px] font-medium text-zinc-100 break-words">{only.name}</p>}
        {!only && <p className="mt-1 text-xs text-zinc-500">{view === DELETED_SYSTEM ? 'Deleted systems have no test left to compare with.' : 'Whether each system does live what it did in its own backtests.'}</p>}
      </div>
      {only
        ? <OneSystem system={only} trades={trades} onBack={systems.length > 1 ? () => onView(ALL_SYSTEMS) : undefined} />
        : view !== DELETED_SYSTEM && <EverySystem systems={systems} trades={trades} onView={onView} />}
    </div>
  );
};

const EverySystem: React.FC<Omit<LiveAgainstTestProps, 'view'>> = ({ systems, trades, onView }) => {
  const rows = useMemo(() => systems
    .map(system => ({ system, result: compareWithTest(system.backtests ?? [], tradesOfSystem(trades, system.id, systems), { withPath: false }) }))
    .sort((a, b) => ORDER.indexOf(a.result.status) - ORDER.indexOf(b.result.status)), [systems, trades]);
  if (rows.length === 0) return <p className="py-8 text-center text-xs text-zinc-500">Add a trading system to compare it with its test.</p>;
  return (
    <ul className="against-list">
      {rows.map(({ system, result }) => {
        const { tone, label } = judgeAgainst(result);
        return (
          <li key={system.id}>
            <button type="button" onClick={() => onView(system.id)}>
              <span className="min-w-0">
                <span className="against-name" translate="no">{system.name}</span>
                <span className={`against-label ${['worse', 'better', 'in-line'].includes(result.status) ? `is-${tone}` : ''}`}>{label}</span>
              </span>
              <span><b className={`figure ${result.live.trades > 0 ? toneOf(result.live.averageR) : 'text-zinc-500'}`}>{PER_TRADE(result.live)}</b><small>Live, per trade</small></span>
              <span><b className={`figure ${result.test.trades > 0 ? toneOf(result.test.averageR) : 'text-zinc-500'}`}>{PER_TRADE(result.test)}</b><small>Test, per trade</small></span>
              <ChevronRight className="w-4 h-4 text-zinc-500" aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
};

const OneSystem: React.FC<{ system: TradingSystem; trades: LiveTrade[]; onBack?: () => void }> = ({ system, trades, onBack }) => {
  const result = useMemo(() => compareWithTest(system.backtests ?? [], trades.filter(t => t.systemId === system.id)), [system, trades]);
  const { live, test, path, reasons, unmeasured, status } = result;
  const verdict = judgeAgainst(result);
  const won = (score: RScore) => `${score.winRate.toFixed(0)}%`;
  const rows: [string, (score: RScore) => string][] = [
    ['Trades', s => String(s.trades)], ['Trades won', won], ['Average per trade', s => signedR(s.averageR)],
    ['Average winner', s => signedR(s.averageWin)], ['Average loser', s => signedR(-s.averageLoss || 0)],
  ];

  return (
    <>
      <div className={`strategy-verdict is-${verdict.tone}`} role="status">
        <strong>{verdict.title}</strong>
        <p>{verdict.text}</p>
      </div>
      {path.length > 2 && <PathChart result={result} />}
      {reasons.length > 0 && (
        <div className="against-reasons">
          <strong>{status === 'in-line' ? 'Small differences so far' : 'Where the difference comes from'}</strong>
          <ul>{reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
        </div>
      )}
      {live.trades > 0 && test.trades > 0 && (
        <table className="strategy-table">
          <thead><tr><th scope="col"><span className="sr-only">Figure</span></th><th scope="col">Live</th><th scope="col">Test</th></tr></thead>
          <tbody>{rows.map(([label, text]) => <tr key={label}><th scope="row">{label}</th><td>{text(live)}</td><td>{text(test)}</td></tr>)}</tbody>
        </table>
      )}
      {unmeasured > 0 && <p className="text-xs text-zinc-500">{unmeasured} closed live {unmeasured === 1 ? 'trade has' : 'trades have'} no result in R, so {unmeasured === 1 ? 'it is' : 'they are'} left out.</p>}
      {onBack && <button type="button" onClick={onBack} className="maker-link"><ChevronLeft className="w-4 h-4" /> All systems</button>}
    </>
  );
};

/** The live total after each trade, over the range that the test makes likely. */
const PathChart: React.FC<{ result: AgainstTest }> = ({ result: { path, live } }) => {
  const format = (n: number) => `${Number(n.toFixed(1))}R`;
  return (
    <figure>
      <figcaption className="against-legend">
        <span><i className="is-live" /> Live</span><span><i className="is-middle" /> Middle of the test</span><span><i className="is-range" /> 19 of 20 times</span>
      </figcaption>
      <div className="h-56" role="img" aria-label={`Live total of ${signedR(live.totalR)} after ${live.trades} trades. From the test, between ${signedR(path[path.length - 1].range[0])} and ${signedR(path[path.length - 1].range[1])} is likely.`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={path} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--grid-line)" vertical={false} />
            <XAxis dataKey="trade" type="number" domain={[0, 'dataMax']} allowDecimals={false} stroke="var(--axis-text)" fontSize={11} tickLine={false} axisLine={false} minTickGap={28} />
            <YAxis stroke="var(--axis-text)" fontSize={11} tickLine={false} axisLine={false} width={44} tickFormatter={format} domain={['auto', 'auto']} />
            <Tooltip
              cursor={{ stroke: 'var(--axis-text)', strokeDasharray: '3 3' }}
              content={({ active, payload }) => {
                const point = active && payload?.[0]?.payload as AgainstTest['path'][number] | undefined;
                if (!point) return null;
                return (
                  <div className="chart-tip">
                    <p>{point.trade === 0 ? 'Start' : `After ${point.trade} ${point.trade === 1 ? 'trade' : 'trades'}`}</p>
                    <strong className="figure">{signedR(point.live)}</strong>
                    {point.trade > 0 && <p>Test: {format(point.range[0])} to {format(point.range[1])}</p>}
                  </div>
                );
              }}
            />
            <ReferenceLine y={0} stroke="var(--axis-text)" strokeOpacity={0.5} strokeDasharray="4 4" />
            <Area isAnimationActive={false} type="linear" dataKey="range" stroke="none" fill="var(--axis-text)" fillOpacity={0.2} activeDot={false} />
            <Line isAnimationActive={false} type="linear" dataKey="middle" stroke="var(--axis-text)" strokeWidth={1.5} strokeDasharray="5 4" dot={false} activeDot={false} />
            <Line isAnimationActive={false} type="linear" dataKey="live" stroke="var(--accent-ink)" strokeWidth={2} dot={false} activeDot={{ r: 4, fill: 'var(--accent-ink)', strokeWidth: 0 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
};
