import React from 'react';

interface GaugeProps {
  label: string;
  value: string;
  /** How much of the arc is filled, from 0 to 1 */
  fill: number;
  /** Where to draw the mark that the value has to pass, from 0 to 1 */
  mark?: number;
  caption: string;
  color: string;
}

const RADIUS = 42;
// The arc covers three quarters of the circle and leaves the gap at the bottom
const ARC = 2 * Math.PI * RADIUS * 0.75;
const clamp = (n: number) => Math.min(1, Math.max(0, n));

export const Gauge: React.FC<GaugeProps> = ({ label, value, fill, mark, caption, color }) => (
  <div className="flex flex-col items-center text-center min-w-0">
    <dt className="order-2 -mt-3 text-xs text-zinc-400">{label}</dt>
    <dd className="relative w-28">
      <svg viewBox="0 0 100 100" className="block w-full" aria-hidden="true">
        <g transform="rotate(135 50 50)" fill="none" strokeWidth="6" strokeLinecap="round">
          <circle className="gauge-track" cx="50" cy="50" r={RADIUS} strokeDasharray={`${ARC} 1000`} />
          {clamp(fill) > 0 && (
            <circle className="gauge-fill" cx="50" cy="50" r={RADIUS} stroke={color} strokeDasharray={`${ARC * clamp(fill)} 1000`} />
          )}
          {mark !== undefined && (
            <line
              className="gauge-mark" x1={50 + RADIUS - 6} x2={50 + RADIUS + 6} y1="50" y2="50" strokeWidth="2"
              transform={`rotate(${270 * clamp(mark)} 50 50)`}
            />
          )}
        </g>
      </svg>
      <span className="figure absolute inset-0 grid place-items-center text-xl font-semibold text-zinc-100">{value}</span>
    </dd>
    <dd className="order-3 mt-0.5 text-[11px] text-zinc-500">{caption}</dd>
  </div>
);
