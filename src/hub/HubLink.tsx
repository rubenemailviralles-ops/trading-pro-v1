import React, { useEffect, useRef, useState } from 'react';
import { LiveTrade, TradingSystem } from '../types';
import { call, hub, read, signedInId } from './api';
import { contestSystemId, phaseOf, reportLive, reportTest, shortTime, sinceJoining, timeLeft, TradeReport } from './contest';
import './hub.css';
import { follow } from './realtime';
import { HUB_CHANGED } from './signals';
import { readShow, SHOW_CHANGED, statsToShow } from './stats';
import { Competition, Entry } from './types';
import { goOffAir, useOnAir } from './video';

const AGAIN_MS = 5 * 60_000;
const STATS_AFTER_MS = 20_000;
const MOST_AT_ONCE = 100;
/** A result counts as it is told first, so a backtest waits until its row was left alone for a moment. */
const TYPED_AFTER_MS = 6000;

type Joined = Entry & { hub_competitions: Competition };

/**
 * Runs beside every page of the app, so that trades reach a competition the moment they are logged, wherever that is.
 * It shows nothing, except while the trader shares their screen or the time for a trade runs.
 */
export const HubLink: React.FC<{ systems: TradingSystem[]; liveTrades: LiveTrade[] }> = ({ systems, liveTrades }) => {
  const [me, setMe] = useState<string | null>(null);
  const [joined, setJoined] = useState<Joined[]>([]);
  const air = useOnAir();

  useEffect(() => {
    let isStopped = false;
    const load = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const id = await signedInId();
        const isIn = id && (await read<{ id: string }[]>(hub().from('hub_profiles').select('id').eq('id', id).eq('is_banned', false))).length > 0;
        if (isStopped) return;
        setMe(isIn ? id : null);
        const entries = isIn ? await read<Joined[]>(hub().from('hub_entries').select('*, hub_competitions(*)').eq('user_id', id).eq('has_left', false).eq('is_removed', false)) : [];
        if (!isStopped) setJoined(entries.filter(e => e.hub_competitions));
      } catch { /* tried again below */ }
    };
    void load();
    const timer = setInterval(load, AGAIN_MS);
    window.addEventListener(HUB_CHANGED, load);
    window.addEventListener('online', load);
    return () => { isStopped = true; clearInterval(timer); window.removeEventListener(HUB_CHANGED, load); window.removeEventListener('online', load); };
  }, []);

  // Requests for the trader's screen arrive here, also while another page is open
  useEffect(() => (me ? follow(`person:${me}`, me, {}) : undefined), [me]);

  // Tells each competition what it does not know yet. The database leaves out what it already has.
  const told = useRef(new Map<string, string>());
  const [round, setRound] = useState(0);
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const tell = (entry: Joined) => {
      const c = entry.hub_competitions;
      const phase = phaseOf(c, Date.now());
      if (phase === 'soon') {
        const wait = Date.parse(c.starts_at) - Date.now();
        if (wait < 2 ** 31) timers.push(setTimeout(() => setRound(n => n + 1), wait + 1000));
        return;
      }
      const reports: TradeReport[] = c.kind === 'live' ? sinceJoining(liveTrades, entry).map(reportLive) : (systems.find(s => s.id === contestSystemId(c.id))?.backtests ?? []).flatMap(reportTest);
      const keyOf = (r: TradeReport) => `${c.id} ${r.trade_id}`;
      const stateOf = (r: TradeReport) => JSON.stringify([r.is_open, r.is_open && r.target, r.exit, r.r, r.money]);
      // After the end only trades that were open by then can still change, and the database knows which
      const fresh = reports.filter(r => told.current.get(keyOf(r)) !== stateOf(r)).slice(0, MOST_AT_ONCE);
      if (fresh.length === 0) return;
      fresh.forEach(r => told.current.set(keyOf(r), stateOf(r)));
      call('report_trades', { competition: c.id, trades: fresh }).then(
        () => { if (fresh.length === MOST_AT_ONCE) setRound(n => n + 1); },
        () => { fresh.forEach(r => told.current.delete(keyOf(r))); setTimeout(() => setRound(n => n + 1), 15_000); },
      );
    };
    joined.forEach(entry => { if (entry.hub_competitions.kind === 'live') tell(entry); else timers.push(setTimeout(() => tell(entry), TYPED_AFTER_MS)); });
    return () => timers.forEach(clearTimeout);
  }, [joined, liveTrades, systems, round]);

  // Stats that the trader chose to show follow their trades
  const [show, setShow] = useState(readShow);
  useEffect(() => { const changed = () => setShow(readShow()); window.addEventListener(SHOW_CHANGED, changed); return () => window.removeEventListener(SHOW_CHANGED, changed); }, []);
  const shownStats = useRef<string>(undefined);
  const isChosen = useRef(false);
  useEffect(() => {
    if (!me) return;
    const wait = isChosen.current ? 0 : STATS_AFTER_MS;
    const timer = setTimeout(() => {
      const stats = statsToShow(systems, liveTrades, show);
      const text = JSON.stringify(stats);
      // Hidden from the start, there is nothing to take back
      if (text === shownStats.current || (stats.length === 0 && shownStats.current === undefined && !isChosen.current)) return;
      isChosen.current = false;
      call('show_stats', { stats }).then(() => { shownStats.current = text; }, () => undefined);
    }, wait);
    return () => clearTimeout(timer);
  }, [me, systems, liveTrades, show]);
  const before = useRef(show);
  if (before.current !== show) { before.current = show; isChosen.current = true; }

  // The open trade whose time runs out first
  const [now, setNow] = useState(Date.now);
  const timed = joined.filter(e => e.hub_competitions.kind === 'live' && e.hub_competitions.minutes_per_trade !== null && phaseOf(e.hub_competitions, now) === 'running')
    .flatMap(e => sinceJoining(liveTrades, e).filter(t => t.status === 'active').map(t => ({ trade: t, name: e.hub_competitions.name, left: timeLeft(e.hub_competitions, reportLive(t).opened_at, now)! })))
    .sort((a, b) => a.left - b.left)[0];
  const isTicking = !!timed || !!air;
  useEffect(() => { if (!isTicking) return; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [isTicking]);

  // Sharing ends with the competition
  const airing = joined.find(e => e.competition_id === air?.competitionId)?.hub_competitions;
  const isAiringOver = !!airing && phaseOf(airing, now) === 'over';
  useEffect(() => { if (isAiringOver) goOffAir(); }, [isAiringOver]);

  if (!air && !timed) return null;
  return (
    <div className="hub hub-pill" role="status">
      <span>
        {timed && <>{timed.trade.pair} in {timed.name}: <strong className={timed.left < 60_000 ? 'is-down' : ''}>{timed.left > 0 ? shortTime(timed.left) : 'over time'}</strong></>}
        {timed && air && ' · '}
        {air && <>You are live, {air.viewers === 0 ? 'nobody is watching' : `${air.viewers} watching`}</>}
      </span>
      {air ? <button type="button" className="hub-button is-danger" onClick={goOffAir}>Stop sharing</button> : <span className="w-1" />}
    </div>
  );
};
