import React from 'react';
import { X } from 'lucide-react';
import { brokerOf } from '../../brokers';
import { partsOf } from '../../brokers/keys';
import { useCountdown, useTimeLeft } from '../../candleClock';
import { Timeframe } from '../../replay/markets';
import { Waiting } from '../../useCloseOrders';
import { Toggle } from './IndicatorSettings';

/** Lets new trades wait until the candle closes. */
export const CloseSwitch: React.FC<{ isOn: boolean; onChange: (isOn: boolean) => void; timeframe: Timeframe; lastOpened: number; /** The broker, or null for the journal */ to: string | null }> = ({ isOn, onChange, timeframe, lastOpened, to }) => {
  const left = useTimeLeft(lastOpened, timeframe.seconds);
  return (
    <div>
      <div className="flex items-center justify-between gap-3 min-h-9">
        <span className="text-[13px] text-zinc-200">
          Place when the candle closes
          <span className="block text-xs tabular-nums text-zinc-500">{left ? `${timeframe.label} candle, ${left} left` : 'This market is closed'}</span>
        </span>
        <Toggle label="Place when the candle closes" checked={isOn} onChange={onChange} />
      </div>
      {isOn && (
        <p className="pt-1 text-xs text-zinc-500 leading-relaxed">
          {to ? `Sent to ${to} the moment the candle closes. If it is rejected, the app tries again until the next candle closes, at the closing price or a better one for you, never a worse one.` : 'Added to your journal at the closing price of the candle.'}
        </p>
      )}
    </div>
  );
};

/** The trade that waits for its candle, or that is being sent again until it is filled. */
export const WaitingTrade: React.FC<{ waiting: Waiting; onCancel: () => void }> = ({ waiting: { trade, timeframe, closesAt, broker, reference, tries, reason, isStopping }, onCancel }) => {
  const isSent = reference !== null;
  const left = useCountdown(isSent ? closesAt + timeframe.seconds : closesAt);
  const [id, account] = broker ? partsOf(broker.connection) : [null, null];
  const side = trade.direction === 'long' ? 'buy' : 'sell';
  const where = id ? `${brokerOf(id).name}${account === 'demo' ? ' demo' : ', real money'}` : 'Journal';
  return (
    <section aria-label="Waiting trade" className={`close-trade ${account === 'real' ? 'is-real' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[13px] font-semibold text-zinc-100">{isSent ? 'Trying' : 'Waiting'} to <span className={trade.direction === 'long' ? 'text-emerald-400' : 'text-rose-400'}>{side}</span> {trade.pair}</h3>
          <p className="text-xs text-zinc-500">{where}{broker && `, risk ${broker.plan.riskPercent}%`}</p>
        </div>
        <span className="figure text-lg font-semibold tabular-nums text-zinc-100" role="timer" aria-label="Time left">{left}</span>
      </div>
      <p role="status" className="text-xs leading-relaxed text-zinc-400">
        {isStopping ? 'Stopping…' : isSent
          ? <>At {reference} or better, until the next {timeframe.label} candle closes.{tries > 0 && ` Sent ${tries === 1 ? 'once' : `${tries} times`}.`} {reason}</>
          : `Goes in when this ${timeframe.label} candle closes. Keep the app open until then.`}
      </p>
      <button type="button" disabled={isStopping} onClick={onCancel} className="replay-button w-full"><X className="w-3.5 h-3.5" /> Cancel this trade</button>
    </section>
  );
};
