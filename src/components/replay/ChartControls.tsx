import React from 'react';
import { ChevronsRight, Maximize2, Minimize2, Minus, Plus } from 'lucide-react';
import { ChartMoves, ChartPlace } from './chartMoves';
import { FullScreen } from '../../hooks/useFullScreen';

/** The buttons on the chart itself: zoom, back to the newest candle, automatic prices, and full screen on touch screens. */
export const ChartControls: React.FC<{ moves: React.RefObject<ChartMoves | null>; place: ChartPlace; full?: FullScreen }> = ({ moves, place, full }) => (
  <>
    <div className="chart-controls" role="group" aria-label="Move the chart" style={{ right: place.axisWidth + 8, top: place.pricesHeight }}>
      <button type="button" className="is-zoom" onClick={() => moves.current?.zoom(1.35)} aria-label="Zoom out" title="Zoom out"><Minus /></button>
      <button type="button" className="is-zoom" onClick={() => moves.current?.zoom(1 / 1.35)} aria-label="Zoom in" title="Zoom in"><Plus /></button>
      {!place.isAuto && <button type="button" className="is-auto" onClick={() => moves.current?.fitPrice()} title="Fit the price scale to the candles again. You can also double-click the prices.">Auto</button>}
      {!place.isAtLatest && <button type="button" onClick={() => moves.current?.toLatest()} aria-label="Go to the newest candle" title="Go to the newest candle"><ChevronsRight /></button>}
    </div>
    {full && (
      <button type="button" className={`chart-full ${full.isFull ? 'is-on' : ''}`} style={{ top: place.pricesHeight }} onClick={full.toggle} aria-label={full.isFull ? 'Leave full screen' : 'Full screen'} title={full.isFull ? 'Leave full screen' : 'Full screen'}>
        {full.isFull ? <Minimize2 /> : <Maximize2 />}
      </button>
    )}
  </>
);
