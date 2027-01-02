import React, { useMemo, useState } from 'react';
import { ArrowRight, TriangleAlert } from 'lucide-react';
import { useNow } from '../hooks/useNow';
import { alertPlace, alertTitle, drawingOf, LineAlert, useAlertState, watchedAlerts } from '../alerts/alerts';
import { isSloped } from '../alerts/lines';
import { openMarket } from '../alerts/openMarket';
import { propStop } from '../guards/prop';
import type { RiskGuards } from '../guards/useRiskGuards';
import type { LossLimit } from '../lossLimit';
import { dayNews, distanceTo, focusIdeas, roomLeft, tradedCurrencies, usualDay, weekOf } from '../morning/morning';
import { readFocus, saveFocus } from '../morning/settings';
import { Loaded, PriceJob, useMorningPrices } from '../morning/useMorningPrices';
import { JUST_NOW, nameOf, SOON, viewNews, waitText } from '../news/news';
import type { NewsEvent } from '../news/types';
import { useNews } from '../news/useNews';
import { useChartLook } from '../replay/chartLook';
import { rMultiple } from '../replay/engine';
import { marketOf, toPosition } from '../replay/live';
import { findMarket, findTimeframe, Market, MARKETS } from '../replay/markets';
import { localeOr } from '../i18n';
import { offsetText, zonedText } from '../replay/timezone';
import { loadReviews } from '../reviewStore';
import type { LiveTrade, TradingSystem } from '../types';
import { RoomBars } from './guards/PropRoom';
import { clockOf } from './NewsWarning';
import { signedR, toneOf } from './shell/Today';

const HOUR = findTimeframe('1h');
const percent = (value: number) => `${Number(value.toFixed(1))}%`;
const jobFor = (market: Market): PriceJob => ({ key: market.id, market, timeframe: HOUR });
const scaleKey = (alert: LineAlert) => `${alert.id}-${alert.armedAt}`;
const priceOf = (loaded: Loaded | undefined) => loaded?.candles?.at(-1)?.close;
const marketOfTrade = (trade: LiveTrade) => MARKETS.find(m => m.id === trade.chart?.marketId) ?? marketOf(trade.pair ?? '');

const Section: React.FC<{ title: string; note?: string; children: React.ReactNode }> = ({ title, note, children }) => (
  <section className="panel" aria-label={title}>
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
        {note && <span className="text-xs text-zinc-500">{note}</span>}
      </div>
      {children}
    </div>
  </section>
);

const Empty: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="text-[13px] text-zinc-400">{children}</p>;

const Focus: React.FC<{ week: string; trades: LiveTrade[]; systems: TradingSystem[] }> = ({ week, trades, systems }) => {
  const [saved, setSaved] = useState(readFocus);
  const [draft, setDraft] = useState<string | null>(null);
  const text = saved[week];
  const isWriting = draft !== null || !text;
  const ideas = useMemo(() => (isWriting ? focusIdeas(trades, systems, loadReviews(), week) : []), [isWriting, trades, systems, week]);
  const keep = (next: string) => { setSaved(saveFocus(week, next)); setDraft(null); };
  return (
    <Section title="Your focus this week">
      {!isWriting ? (
        <div className="flex items-baseline justify-between gap-4">
          <p translate="no" className="text-lg leading-snug font-semibold text-zinc-100 whitespace-pre-wrap break-words min-w-0">{text}</p>
          <button type="button" onClick={() => setDraft(text)} className="morning-link">Change your focus</button>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); keep(draft ?? ''); }}>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text" aria-label="Your focus this week" placeholder="One thing to do better, such as: wait for the candle to close" maxLength={200}
              value={draft ?? ''} onChange={e => setDraft(e.target.value)}
              className="sm:flex-1 min-w-0 h-10 max-sm:h-11 shrink-0 sm:shrink px-3 rounded-lg border border-zinc-800 bg-zinc-950 text-[13px] text-zinc-100"
            />
            <div className="flex gap-2">
              <button type="submit" disabled={!text && !draft?.trim()} className="replay-button is-strong flex-1">Save</button>
              {text && <button type="button" onClick={() => setDraft(null)} className="replay-button flex-1">Cancel</button>}
            </div>
          </div>
          {ideas.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-zinc-500">Ideas from your last weeks</p>
              <ul className="flex flex-wrap gap-2">
                {ideas.map(idea => <li key={idea} className="max-w-full"><button type="button" onClick={() => keep(idea)} translate="no" className="morning-idea">{idea}</button></li>)}
              </ul>
            </div>
          )}
        </form>
      )}
    </Section>
  );
};

const PropLeft: React.FC<NonNullable<RiskGuards['active']>> = ({ account, state }) => {
  const stop = propStop(account, state);
  return (
    <div className="space-y-2">
      <p translate="no" className="text-[13px] font-semibold text-zinc-100 break-words">{account.name}</p>
      <RoomBars account={account} state={state} />
      {stop && <p role="status" className="text-[13px] font-semibold text-rose-400">{stop}</p>}
    </div>
  );
};

const RoomLeft: React.FC<{ today: LossLimit; prop?: RiskGuards['active']; open: LiveTrade[]; limit: number; riskPerTrade: number; onOpenSettings: () => void }> = ({ today, prop, open, limit, riskPerTrade, onOpenSettings }) => {
  const room = roomLeft(open, limit, today.usedLimit, riskPerTrade);
  return (
    <Section title="What you can still lose today" note={limit > 0 ? `Limit ${percent(limit)} a day` : undefined}>
      {limit <= 0 ? (
        <Empty>You have no daily loss limit. <button type="button" onClick={onOpenSettings} className="morning-link">Set a limit</button></Empty>
      ) : today.isLocked ? (
        <p role="status" className="text-[13px] font-semibold text-rose-400">{today.message}</p>
      ) : (
        <>
          <p className="text-2xl font-semibold tabular-nums text-zinc-100">{percent(room.left)} <span className="text-[13px] font-normal text-zinc-400">before your loss limit</span></p>
          <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden" aria-hidden="true"><div className="h-full bg-rose-500" style={{ width: `${today.usedLimit * 100}%` }} /></div>
          <p className="text-[13px] text-zinc-400">
            {room.atRisk > 0 && <span>Your open trades could still lose {percent(room.atRisk)}.</span>}{' '}
            {room.losses === 0
              ? <span>There is no room for a new trade that risks {percent(riskPerTrade)}.</span>
              : <span>{room.atRisk > 0
                ? (room.losses === 1 ? `After that there is room for 1 more loss of ${percent(riskPerTrade)}.` : `After that there is room for ${room.losses} more losses of ${percent(riskPerTrade)}.`)
                : (room.losses === 1 ? `There is room for 1 loss of ${percent(riskPerTrade)}.` : `There is room for ${room.losses} losses of ${percent(riskPerTrade)}.`)}</span>}{' '}
            {room.unknown > 0 && <span>{room.unknown === 1 ? '1 open trade without a stop is not counted.' : `${room.unknown} open trades without a stop are not counted.`}</span>}
          </p>
        </>
      )}
      {prop && <PropLeft {...prop} />}
      {today.closedCount > 0 && <p className="text-xs text-zinc-500"><span>{`Trades closed today: ${today.closedCount}`}</span>, <span className={toneOf(today.resultR)}>{signedR(today.resultR)}</span></p>}
    </Section>
  );
};

const News: React.FC<{ currencies: string[]; now: number }> = ({ currencies, now }) => {
  const file = useNews();
  const { timezone } = useChartLook();
  const known = [...new Set(file.sources.map(s => s.currency))];
  const shown = currencies.length > 0 ? currencies : known;
  const { today, next } = dayNews(file, shown, timezone, now);
  const { gaps } = viewNews(file, shown, now);
  const key = (e: NewsEvent) => `${e.time}${e.currency}${e.title}`;
  return (
    <Section title="Today’s news" note={`Times in ${offsetText(timezone, now)}`}>
      {today.length > 0 ? (
        <ul className="morning-rows">
          {today.map(e => {
            const wait = e.time - now;
            const isClose = wait <= SOON && wait > -JUST_NOW;
            return (
              <li key={key(e)} className={wait <= -JUST_NOW ? 'is-past' : ''}>
                <span className="w-12 shrink-0 tabular-nums text-zinc-400">{zonedText(e.time, timezone, { hour: '2-digit', minute: '2-digit' })}</span>
                <span className="mr-auto min-w-0 break-words text-zinc-100">{nameOf(e)}</span>
                <span className={`shrink-0 tabular-nums ${isClose ? 'font-semibold text-amber-400' : 'text-zinc-400'}`}>{e.isAbout ? 'about this time' : waitText(wait)}</span>
              </li>
            );
          })}
        </ul>
      ) : <Empty>No big news is listed for today.</Empty>}
      {next && <p className="text-xs text-zinc-500">After today: {nameOf(next)}, {zonedText(next.time, timezone, { weekday: 'short', day: 'numeric', month: 'short' })} {clockOf(next, timezone)}.</p>}
      <p className="text-xs text-zinc-500">
        {currencies.length > 0 ? `News for ${new Intl.ListFormat(localeOr('en-GB')).format(currencies)}, from the markets you trade.` : 'News for every listed currency.'}
      </p>
      {gaps.length > 0 && <p className="text-xs text-amber-400">{gaps.length === 1 ? gaps[0].text : `Some ${new Intl.ListFormat(localeOr('en-GB')).format([...new Set(gaps.map(g => g.currency))])} news dates are old or missing`}. Check a news calendar too.</p>}
    </Section>
  );
};

const OpenTrades: React.FC<{ open: LiveTrade[]; systems: TradingSystem[]; prices: Record<string, Loaded> }> = ({ open, systems, prices }) => (
  <Section title="Open trades" note={open.length > 0 ? String(open.length) : undefined}>
    {open.length === 0 ? <Empty>You have no open trades.</Empty> : (
      <ul className="morning-rows">
        {open.map(t => {
          const market = marketOfTrade(t);
          const loaded = market && prices[market.id];
          const price = priceOf(loaded);
          const position = toPosition(t);
          const r = position && price !== undefined ? rMultiple(position, price) : null;
          const system = systems.find(s => s.id === t.systemId)?.name;
          const why = !market ? 'There are no live prices for this market.' : !position ? 'It has no stop, so its R is not known.' : loaded?.problem;
          return (
            <li key={t.id}>
              <button type="button" disabled={!market} onClick={() => openMarket(market!.id)} className="morning-row">
                <span className={`w-9 shrink-0 text-start ${t.direction === 'long' ? 'text-emerald-400' : 'text-rose-400'}`}>{t.direction === 'long' ? 'Buy' : 'Sell'}</span>
                <span className="mr-auto min-w-0 text-start">
                  <span className="block truncate text-zinc-100">{t.pair}</span>
                  <span translate={why ? undefined : 'no'} className="block text-xs text-zinc-500 break-words">{why ?? system}</span>
                </span>
                {r !== null && <b className={`shrink-0 tabular-nums ${toneOf(r)}`}>{signedR(r)}</b>}
              </button>
            </li>
          );
        })}
      </ul>
    )}
  </Section>
);

const Alerts: React.FC<{ alerts: LineAlert[]; signalCount: number; prices: Record<string, Loaded>; now: number }> = ({ alerts, signalCount, prices, now }) => {
  const { isLog } = useChartLook();
  const [showsAll, setShowsAll] = useState(false);
  const rows = alerts.map(alert => {
    const market = findMarket(alert.marketId);
    const loaded = prices[market.id];
    const price = priceOf(loaded);
    const drawing = drawingOf(alert);
    const needsScale = drawing !== undefined && market.source !== 'binance' && isSloped(drawing.kind);
    const scale = needsScale ? prices[scaleKey(alert)] : undefined;
    const isReady = price !== undefined && drawing && (!needsScale || scale?.candles);
    const distance = isReady
      ? distanceTo(drawing, { candles: scale?.candles ?? [], seconds: findTimeframe(alert.timeframeId).seconds, isLog }, price, usualDay(loaded!.candles!), now)
      : null;
    return { alert, market, distance, problem: loaded?.problem ?? scale?.problem };
  }).sort((a, b) => (a.distance?.percent ?? Infinity) - (b.distance?.percent ?? Infinity));
  // An alert whose distance is not known may be close, so it is never hidden
  const close = rows.filter(r => !r.distance || r.distance.isClose);
  const shown = showsAll ? rows : close;
  const hidden = rows.length - close.length;
  return (
    <Section title="Alerts close to price" note={rows.length > 0 ? 'Within a normal day’s price range' : undefined}>
      {shown.length > 0 && (
        <ul className="morning-rows">
          {shown.map(({ alert, market, distance, problem }) => (
            <li key={alert.id}>
              <button type="button" onClick={() => openMarket(market.id)} className="morning-row">
                <span className="mr-auto min-w-0 text-start">
                  <span className="block truncate text-zinc-100">{alertPlace(alert)}</span>
                  <span className="block text-xs text-zinc-500 break-words"><span>{alertTitle(alert)}</span>{distance?.name && <>, <span>{distance.name}</span></>}{distance ? <>: <span>{distance.price.toFixed(market.digits)}</span></> : <>. <span>{problem ?? 'Loading the price…'}</span></>}</span>
                </span>
                {distance && <span className={`shrink-0 tabular-nums ${distance.isClose ? 'font-semibold text-amber-400' : 'text-zinc-400'}`}>{distance.isAbove ? `${distance.percent.toFixed(2)}% above` : `${distance.percent.toFixed(2)}% below`}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {rows.length === 0 ? <Empty>You have no price alerts on your drawings. Make one from a drawing on the live chart.</Empty> : close.length === 0 && !showsAll && <Empty>No alert is close to the price.</Empty>}
      {hidden > 0 && <button type="button" aria-expanded={showsAll} onClick={() => setShowsAll(!showsAll)} className="morning-link">{showsAll ? 'Show only the nearest alerts' : hidden === 1 ? 'Show the alert that is further away' : `Show the ${hidden} alerts that are further away`}</button>}
      {signalCount > 0 && <p className="text-xs text-zinc-500">{signalCount === 1 ? '1 indicator alert is on too. It waits for a signal, not a price.' : `${signalCount} indicator alerts are on too. They wait for a signal, not a price.`}</p>}
    </Section>
  );
};

interface MorningPageProps {
  trades: LiveTrade[];
  systems: TradingSystem[];
  today: LossLimit;
  /** The prop firm account that is being traded */
  prop?: RiskGuards['active'];
  /** The daily loss limit in percent, or 0 without one */
  limit: number;
  riskPerTrade: number;
  onStart: () => void;
  onOpenSettings: () => void;
}

/** What to know before the first trade of the day, on one screen. */
export const MorningPage: React.FC<MorningPageProps> = ({ trades, systems, today, prop, limit, riskPerTrade, onStart, onOpenSettings }) => {
  const clock = useNow();
  const now = Math.floor(clock.getTime() / 1000);
  const state = useAlertState();
  const watched = useMemo(() => watchedAlerts(state), [state]);
  const lines = watched.filter((a): a is LineAlert => a.kind === 'line');
  const open = useMemo(() => trades.filter(t => t.status === 'active'), [trades]);

  const markets = [...new Set([...open.map(marketOfTrade), ...lines.map(a => findMarket(a.marketId))])].filter((m): m is Market => m !== undefined);
  // A chart leaves out hours without prices, so a sloped line there can only be placed with the chart's own candles
  const scales = lines.flatMap((alert): PriceJob[] => {
    const market = findMarket(alert.marketId);
    const drawing = drawingOf(alert);
    if (!drawing || market.source === 'binance' || !isSloped(drawing.kind)) return [];
    return [{ key: scaleKey(alert), market, timeframe: findTimeframe(alert.timeframeId), since: Math.min(...drawing.points.map(p => Number(p.time))) }];
  });
  const prices = useMorningPrices([...markets.map(jobFor), ...scales]);
  const currencies = useMemo(() => tradedCurrencies(trades, watched.map(a => findMarket(a.marketId).pair), clock), [trades, watched, weekOf(clock)]);

  return (
    <div className="morning-page">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-zinc-100">{clock.toLocaleDateString(localeOr('en-GB'), { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
          <p className="text-[13px] text-zinc-400">A quick look before you trade.</p>
        </div>
        <button type="button" onClick={onStart} className="replay-button is-strong">Go to live trades <ArrowRight className="w-4 h-4" /></button>
      </header>
      {today.isLocked && <p role="alert" className="flex items-center gap-2 text-[13px] text-rose-400"><TriangleAlert className="w-4 h-4 shrink-0" aria-hidden="true" />Your trading day is over.</p>}
      <Focus key={weekOf(clock)} week={weekOf(clock)} trades={trades} systems={systems} />
      <div className="morning-grid">
        <RoomLeft today={today} prop={prop} open={open} limit={limit} riskPerTrade={riskPerTrade} onOpenSettings={onOpenSettings} />
        <News currencies={currencies} now={now} />
        <OpenTrades open={open} systems={systems} prices={prices} />
        <Alerts alerts={lines} signalCount={watched.length - lines.length} prices={prices} now={now} />
      </div>
    </div>
  );
};
