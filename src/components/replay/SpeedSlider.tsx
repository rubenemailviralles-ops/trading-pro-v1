import React from 'react';
import { Rabbit, Turtle } from 'lucide-react';

const STEPS = 100;

interface SpeedSliderProps {
  /** Candles a second */
  speed: number;
  min: number;
  max: number;
  onChange: (speed: number) => void;
}

/** Two figures are enough, and the ends are exact. */
const round = (speed: number) => (speed < 10 ? Math.round(speed * 10) / 10 : Number(speed.toPrecision(2)));

/** Each part of the bar multiplies the speed by the same amount, so very slow and very fast are equally easy to set. */
export const speedAt = (step: number, min: number, max: number) => (step >= STEPS ? max : step <= 0 ? min : round(min * (max / min) ** (step / STEPS)));
export const stepOf = (speed: number, min: number, max: number) => Math.round((Math.log(Math.min(max, Math.max(min, speed)) / min) / Math.log(max / min)) * STEPS);
export const speedText = (speed: number) => (speed < 1 ? `1 candle every ${Math.round(10 / speed) / 10} seconds` : `${speed.toLocaleString('en')} ${speed === 1 ? 'candle' : 'candles'} a second`);

/** One bar for how fast the chart runs. */
export const SpeedSlider: React.FC<SpeedSliderProps> = ({ speed, min, max, onChange }) => {
  const step = stepOf(speed, min, max);
  return (
    <div className="speed-slider">
      <Turtle className="w-4 h-4" aria-hidden="true" />
      <input
        type="range" min={0} max={STEPS} step={1} value={step} aria-label="Speed" aria-valuetext={speedText(speed)} style={{ '--at': `${step}%` } as React.CSSProperties}
        onChange={e => onChange(speedAt(Number(e.target.value), min, max))}
      />
      <Rabbit className="w-4 h-4" aria-hidden="true" />
      <output>{speedText(speed)}</output>
    </div>
  );
};
