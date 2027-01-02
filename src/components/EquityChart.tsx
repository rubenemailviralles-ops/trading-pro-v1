import React, { useMemo } from 'react';
import { axisTicks } from '../axisTicks';
import { Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

interface EquityChartProps {
  /** The starting value, then the value after each closed trade */
  values: number[];
  inDollars: boolean;
}

/** Equity after each trade. The shaded gap below the highest point so far is the drawdown. */
export const EquityChart: React.FC<EquityChartProps> = ({ values, inDollars }) => {
  const data = useMemo(() => {
    let peak = -Infinity;
    return values.map((value, trade) => {
      peak = Math.max(peak, value);
      return { trade, value, peak, gap: [value, peak] };
    });
  }, [values]);
  const ticks = useMemo(() => axisTicks(data, 'trade'), [data]);
  const last = data[data.length - 1];
  const format = (n: number) => (inDollars ? `$${Math.round(n).toLocaleString()}` : `${Number(n.toFixed(2))}R`);

  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="equityFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--win-color)" stopOpacity={0.28} />
            <stop offset="100%" stopColor="var(--win-color)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="var(--grid-line)" vertical={false} />
        <XAxis dataKey="trade" ticks={ticks} stroke="var(--axis-text)" fontSize={11} tickLine={false} axisLine={false} minTickGap={28} />
        <YAxis stroke="var(--axis-text)" fontSize={11} tickLine={false} axisLine={false} width={inDollars ? 62 : 44} tickFormatter={format} domain={['auto', 'auto']} />
        <Tooltip
          cursor={{ stroke: 'var(--axis-text)', strokeDasharray: '3 3' }}
          content={({ active, payload }) => {
            const point = active && payload?.[0]?.payload as typeof last | undefined;
            if (!point) return null;
            return (
              <div className="chart-tip">
                <p>{point.trade === 0 ? 'Start' : `Trade ${point.trade}`}</p>
                <strong className="figure">{format(point.value)}</strong>
                {point.peak > point.value && <p>{format(point.peak - point.value)} below the high</p>}
              </div>
            );
          }}
        />
        <ReferenceLine y={values[0]} stroke="var(--axis-text)" strokeOpacity={0.5} strokeDasharray="4 4" />
        <Area isAnimationActive={false} type="linear" dataKey="value" stroke="none" fill="url(#equityFill)" activeDot={false} />
        <Area isAnimationActive={false} type="linear" dataKey="gap" stroke="none" fill="var(--loss-color)" fillOpacity={0.16} activeDot={false} />
        <Line isAnimationActive={false} type="linear" dataKey="value" stroke="var(--win-color)" strokeWidth={2} dot={false} activeDot={{ r: 4, fill: 'var(--win-color)', strokeWidth: 0 }} />
        <ReferenceDot x={last.trade} y={last.value} r={4} fill="var(--win-color)" stroke="none" className="equity-now" />
      </ComposedChart>
    </ResponsiveContainer>
  );
};
