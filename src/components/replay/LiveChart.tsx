import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Columns2, History, Maximize2, Minimize2, X } from 'lucide-react';
import { LiveTrade, TradingSystem } from '../../types';
import { computeOutcomeAndR } from '../../outcome';
import { SetupChecklist } from '../SetupChecklist';
import { TicketGuards } from '../guards/TicketGuards';
import { RiskGuards } from '../../guards/useRiskGuards';
import { NewsWarning } from '../NewsWarning';
import { SimilarTradesCheck } from '../SimilarTradesCheck';
import { nextTradeNumber } from '../../analytics';
import { currenciesOf, eventsFor, isShare } from '../../news/news';
import { earningsEvents, useEarnings } from '../../news/useEarnings';
import { useNews } from '../../news/useNews';
import { averageRange, Candle, checkLevels, DEFAULT_PLAN, Direction, ExitPlan, movesAfterMove, Position, raiseStop, rMultiple } from '../../replay/engine';
import { keptMoves, Moves, movesOf, movesWithout, NO_MOVES, planMoves } from '../../replay/trails';
import { readExitPlans, saveExitPlans } from '../../replay/exitPlans';
import { advance, drawnStart, isPairOf, marketOf, openedAt, pricesBetween, pricesSince, Progress, toPosition } from '../../replay/live';
import { findMarket, findTimeframe, fitTimeframe, atLeastMinute, MARKETS, timeframesOf } from '../../replay/markets';
import { freeSlot, nextView, Others, Shown, Slot, withShown } from '../../replay/useReplays';
import { onOpenMarket } from '../../alerts/openMarket';
import { checkNow, readOpenTrades, useTradeProgress } from '../../alerts/trades';
import { useChartAlerts } from '../../alerts/useChartAlerts';
import { useChartLook } from '../../replay/chartLook';
import { offsetText, zonedText } from '../../replay/timezone';
import { BrokerError, money, OrderPlan, TradeAccount } from '../../brokers/broker';
import { brokerOf } from '../../brokers';
import { connectionOf } from '../../brokers/keys';
import { saveSetting } from '../../storage';
import { BrokerTrading, ExitChange, homeOf } from '../../useBrokerTrading';
import { CloseOrders } from '../../useCloseOrders';
import { closeOf } from '../../candleClock';
import { signedR, toneOf } from '../shell/Today';
import { AlertButton, AlertsDialog } from './AlertsDialog';
import { BrokerOrderDetails, useBrokerOrder } from './BrokerOrder';
import { ChartFooter, TradePanelButton } from './ChartFooter';
import { CloseSwitch, WaitingTrade } from './CloseTrade';
import { CompareButton } from './CompareTools';
import { useFullScreen } from '../../hooks/useFullScreen';
import { useKept } from '../../hooks/useKept';
import { DrawButton, DrawingBar, DrawingLayer, DrawnTrade, useDrawingKeys } from './DrawingLayer';
import { IndicatorButtons, IndicatorChips, IndicatorDialogs, useIndicatorTools, useMainTools } from './IndicatorTools';
import { draftLevels, positionLevels } from './levels';
import { MarketPicker } from './MarketPicker';
import { createLink } from './chartLink';
import { LivePane, LivePaneHeader, LivePaneKeeper, NoPrices, PaneComparison, useLivePane } from './LivePane';
import { ChartMarker, Level, LevelName, ReplayChart } from './ReplayChart';
import { tr } from '../../i18n';
import { Draft, entryOf, TradeTicket } from './TradeTicket';

const VIEW_SETTING = 'live_chart';
const SAVE_DRAG_MS = 300;
const ASK_AGAIN_MS = { binance: 10_000, twelvedata: 60_000 };

type Levels = Pick<Position, 'stop' | 'target'> & Moves;

interface LiveChartProps {
  systems: TradingSystem[];
  liveTrades: LiveTrade[];
  isLight: boolean;
  winColor: string;
  lossColor: string;
  onAddLiveTrade: (trade: LiveTrade) => void;
  onUpdateLiveTrade: (trade: LiveTrade) => void;
  onDeleteLiveTrade: (tradeId: string) => void;
  onUpdateSystemRules: (systemId: string, rules: string[]) => void;
  /** Null while broker connections are switched off. */
  trading: BrokerTrading | null;
  /** The trade that waits for its candle to close */
  closeOrders: CloseOrders;
  /** The loss limit, prop firm rules, breaks and earned risk. They can lock new broker trades. */
  guards: RiskGuards;
  onOpenBrokers: () => void;
  /** Told which market is on the chart, at the start and after each change. */
  onMarketChange?: (pair: string) => void;
  /** The system that new trades go to */
  systemId: string;
  onSystemChange: (systemId: string) => void;
}

/** Where a new trade goes. */
type SendTo = 'journal' | TradeAccount;
const SEND_TO: [SendTo, string][] = [['journal', 'Journal'], ['demo', 'Demo'], ['real', 'Real']];

const NO_LEVELS: Level[] = [];
const NO_MARKERS: ChartMarker[] = [];

const readView = (): { marketId?: string; timeframeId?: string; others?: ({ marketId: string; timeframeId: string } | null)[]; isJournalOnly?: boolean; sendTo?: SendTo; isAtClose?: boolean } => {
  try {
    return JSON.parse(localStorage.getItem(VIEW_SETTING) ?? '{}') ?? {};
  } catch {
    return {};
  }
};

const nowSeconds = () => Math.floor(Date.now() / 1000);
const messageOf = (e: unknown) => {
  if (e instanceof BrokerError) return e.message;
  console.error('Broker order failed', e);
  return 'Something went wrong. Check the trade at your broker.';
};
const sideName = (direction: Direction) => (direction === 'long' ? 'Buy' : 'Sell');

export const LiveChart: React.FC<LiveChartProps> = ({ systems, liveTrades, isLight, winColor, lossColor, onAddLiveTrade, onUpdateLiveTrade, onDeleteLiveTrade, onUpdateSystemRules, trading, closeOrders, guards, onOpenBrokers, onMarketChange, systemId, onSystemChange }) => {
  const openTrades = useMemo(() => liveTrades.filter(t => t.status === 'active'), [liveTrades]);
  const [saved] = useState(readView);
  /** What each place for a chart shows. The first always has something. */
  const [shown, setShown] = useState<[Shown, ...Others]>(() => {
    const fitted = (marketId: string, timeframeId: string): Shown => { const market = findMarket(marketId); return { market, view: fitTimeframe(market, findTimeframe(timeframeId)) }; };
    return [
      fitted(saved.marketId ?? (openTrades[0] && marketOf(openTrades[0].pair)?.id) ?? MARKETS[0].id, saved.timeframeId ?? '15m'),
      ...(saved.others ?? []).map(other => other && fitted(other.marketId, other.timeframeId)),
    ];
  });
  const [kept, keepPane] = useKept<LivePane>();
  const visible: Slot[] = shown.flatMap((s, slot) => (s && (slot === 0 || kept.has(slot)) ? [slot] : []));
  const isSplit = visible.length > 1;
  /** The chart that the trade form, the tools and the keys belong to */
  const [pickedSlot, setPickedSlot] = useState<Slot>(0);
  const active: Slot = visible.includes(pickedSlot) ? pickedSlot : 0;
  const { market, view: timeframe } = shown[active]!;
  const timeframeId = timeframe.id;
  const put = (slot: Slot, next: Shown | null) => {
    const fitted = next && { ...next, view: fitTimeframe(next.market, next.view) };
    setShown(([first, ...others]) => (slot === 0 ? [fitted ?? first, ...others] : [first, ...withShown(others, slot, fitted)]));
  };
  const setTimeframeId = (id: string, slot = active) => put(slot, { ...shown[slot]!, view: findTimeframe(id) });
  const newTradeSystem = systems.find(s => s.id === systemId) ?? systems[0];
  // Starts on demo. Real is only ever chosen by hand, and only for as long as the app stays open.
  const [sendTo, setSendTo] = useState<SendTo>(saved.sendTo ?? (saved.isJournalOnly ? 'journal' : 'demo'));
  /** New trades wait until the candle on the chart closes */
  const [wantsClose, setWantsClose] = useState(saved.isAtClose === true);
  /** Candles of seconds are over before an order could get there */
  const canWait = timeframe.seconds >= 60;
  /** The candles that a trailing stop follows, which are read now and then */
  const trailSeconds = atLeastMinute(timeframe).seconds;
  const isAtClose = wantsClose && canWait;
  useEffect(() => {
    const [first, ...others] = shown.map(s => s && { marketId: s.market.id, timeframeId: s.view.id });
    saveSetting(VIEW_SETTING, JSON.stringify({ ...first, others, sendTo: sendTo === 'real' ? 'demo' : sendTo, isAtClose: wantsClose }));
  }, [shown, sendTo, wantsClose]);

  useEffect(() => onMarketChange?.(market.pair), [market.pair, onMarketChange]);

  const { timezone, hasNews } = useChartLook();
  const firstTools = useIndicatorTools();
  const mainTools = useMainTools(firstTools);
  const firstPane = useLivePane(0, shown[0], firstTools, timezone);
  const panes = new Map<Slot, LivePane>(visible.map(slot => [slot, slot === 0 ? firstPane : kept.get(slot)!]));
  const activePane = panes.get(active)!;
  const { live: { key: viewKey, candles, drawn, error }, tools, drawings } = activePane;
  const compareError = visible.map(slot => panes.get(slot)!.compareError).find(Boolean);
  const [link] = useState(createLink);
  const frame = useRef<HTMLDivElement>(null);
  const full = useFullScreen(frame, firstPane.live.drawn.length > 0);
  const { isFull: isFocused } = full;
  const [isPanelOpen, setIsPanelOpen] = useState(false);

  const { digits } = market;
  const newsDates = useNews();
  const earnings = useEarnings(hasNews ? visible.map(slot => shown[slot]!.market).filter(m => isShare(m.pair)).map(m => m.pair) : []);
  const newsOf = useMemo(() => new Map(visible.map(slot => {
    const { pair } = shown[slot]!.market;
    return [slot, hasNews ? [...eventsFor(newsDates, currenciesOf(pair)), ...earningsEvents(pair, earnings(pair), Date.now() / 1000)] : []];
  })), [hasNews, newsDates, earnings, shown, visible.length]);
  const asClock = (seconds: number) => `${zonedText(seconds, timezone, { weekday: 'short', hour: '2-digit', minute: '2-digit' })} ${offsetText(timezone, seconds)}`;
  useDrawingKeys(drawings, tools.isDialogOpen);
  const last: Candle | undefined = candles[candles.length - 1];
  const price = last?.close ?? 0;
  const alerts = useChartAlerts({ drawings, market, timeframe: atLeastMinute(timeframe), price: last ? price : null });
  const isMoving = last !== undefined && last.time + Math.max(60, timeframe.seconds * 2) > Date.now() / 1000;

  // --- Open trades in this market ---
  const tradesHere = useMemo(() => openTrades.filter(t => isPairOf(market, t.pair)), [openTrades, market]);
  const [picked, setPicked] = useState<string | null>(null); // a trade's id, or "new" while adding one
  const selected = picked === 'new' ? undefined : tradesHere.find(t => t.id === picked) ?? tradesHere[0];

  const tracked = useRef(new Map<string, Progress & { key: string }>());
  const seen = useRef<{ viewKey: string; candle: Candle } | null>(null);
  const [progress, setProgress] = useState<ReadonlyMap<string, Progress>>(new Map());

  const tradeProgress = useTradeProgress();
  const askedAt = useRef(0);

  // Shows trailing stops as the price moves. The checks that run apart from this chart decide when a trade closes, as
  // they see every minute since it began. A price at a level makes them look at once.
  useEffect(() => {
    if (!last) return;
    const now = nowSeconds();
    const before = seen.current?.viewKey === viewKey ? seen.current.candle : null;
    const next = new Map<string, Progress & { key: string }>();
    const watched = readOpenTrades();
    tradesHere.forEach(trade => {
      const position = toPosition(trade);
      if (!position) return;
      const key = JSON.stringify([viewKey, position, trade.chart]);
      if (trade.chart?.hit) { // opened again by the trader
        next.set(trade.id, { key, position, hit: null });
        return;
      }
      const watch = watched.find(t => t.id === trade.id);
      const checked = watch && tradeProgress[trade.id]?.key === watch.key ? tradeProgress[trade.id].position : null;
      const old = tracked.current.get(trade.id);
      const isOnBroker = Boolean(trade.broker?.live);
      // A stop that follows whole candles is moved by those checks
      const ahead = old?.key === key && checked ? raiseStop(old.position, checked.stop) : old?.position;
      const result = old?.key === key && before
        ? advance(ahead!, pricesBetween(before, candles, now), digits)
        : isOnBroker ? advance(position, pricesSince(candles, trade.chart?.since ?? position.openedAt, now), digits) : { position: checked ?? position, hit: null };
      // A broker closes its own trades, at its own prices. Here the line of a trailing stop is only an estimate.
      if (isOnBroker) {
        next.set(trade.id, { key, position: result.position, hit: null });
        return;
      }
      next.set(trade.id, { key, ...result });
      if (result.hit && watch?.marketId === market.id && Date.now() - askedAt.current > ASK_AGAIN_MS[market.source]) {
        askedAt.current = Date.now();
        checkNow(market.id);
      }
    });
    tracked.current = next;
    seen.current = { viewKey, candle: last };
    setProgress(next);
  }, [viewKey, candles, tradesHere, digits, market]);

  // Dragging a line shows at once and is saved when it rests, as each save writes the whole journal
  const [moving, setMoving] = useState<{ trade: LiveTrade; levels: Levels } | null>(null);
  const pending = useRef<{ trade: LiveTrade; levels: Levels; change: ExitChange } | null>(null);
  const [orderProblem, setOrderProblem] = useState<string | null>(null);
  const broker = useRef(trading);
  broker.current = trading;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const saveLevelsRef = useRef(() => {});
  const saveLevels = useCallback(() => {
    clearTimeout(timer.current);
    const change = pending.current;
    if (change?.trade.broker?.live && broker.current?.isBusy) { // the broker is still working on the last change
      timer.current = setTimeout(() => saveLevelsRef.current(), SAVE_DRAG_MS);
      return;
    }
    pending.current = null;
    if (change?.trade.broker?.live) {
      setOrderProblem(null);
      broker.current?.setLevels(change.trade, change.change)
        .catch(e => setOrderProblem(messageOf(e)))
        .finally(() => { if (!pending.current) setMoving(null); });
      return;
    }
    setMoving(null);
    if (!change) return;
    const { stop, target } = change.levels;
    onUpdateLiveTrade({ ...change.trade, takeProfit: target ?? undefined, chart: { stop, ...keptMoves(change.levels), since: nowSeconds(), marketId: change.trade.chart?.marketId } });
  }, [onUpdateLiveTrade]);
  saveLevelsRef.current = saveLevels;
  useEffect(() => saveLevels, [saveLevels]);

  const base = selected ? progress.get(selected.id)?.position ?? toPosition(selected) : null;
  const position = base && moving?.trade.id === selected?.id ? { ...base, ...moving!.levels } : base;

  const moveLevels = (change: Partial<Levels>) => {
    if (!selected || !position) return;
    const levels = { ...position, ...change };
    pending.current = { trade: selected, levels: { stop: levels.stop, target: levels.target, trail: null, breakEvenR: null, ...movesOf(levels) }, change: { ...pending.current?.change, ...change } };
    setMoving(pending.current);
    clearTimeout(timer.current);
    timer.current = setTimeout(saveLevels, SAVE_DRAG_MS);
  };

  // --- Adding a trade ---
  const [draft, setDraft] = useState<Draft | null>(null);
  const [checkedRules, setCheckedRules] = useState<string[]>([]);
  // Each system has its own rules, and it can also be changed outside the chart
  useEffect(() => setCheckedRules([]), [newTradeSystem?.id]);
  const [notes, setNotes] = useState('');
  const [plans, setPlans] = useState(readExitPlans);
  const ticketSystem = selected ? systems.find(s => s.id === selected.systemId) : newTradeSystem;
  const plan = plans[ticketSystem?.id ?? ''] ?? DEFAULT_PLAN;
  const savePlan = (next: ExitPlan) => {
    if (!ticketSystem) return;
    const all = { ...readExitPlans(), [ticketSystem.id]: next };
    setPlans(all);
    saveExitPlans(all);
  };

  // --- Sending it to the broker ---
  const chosen = trading?.broker;
  const symbol = chosen?.symbols[market.id];
  const hasAccount = (account: TradeAccount) => Boolean(chosen && trading?.connected.has(connectionOf(chosen.id, account)));
  const isConnected = hasAccount('demo') || hasAccount('real');
  const target: TradeAccount | null = symbol && sendTo !== 'journal' && hasAccount(sendTo) ? sendTo : null;
  const goesToBroker = target !== null;
  const to: SendTo = target ?? 'journal';
  // The usual risk of the account and system, until the user types another one
  const [typedRisk, setRisk] = useState<string | null>(null);
  useEffect(() => setRisk(null), [newTradeSystem?.id, to, guards.active?.account.id]);
  const risk = typedRisk ?? String(guards.riskFor(newTradeSystem?.id, to));
  const orderPlan: OrderPlan | null = goesToBroker && draft && !selected ? {
    direction: draft.direction, stop: parseFloat(draft.stop), target: draft.target.trim() === '' ? null : parseFloat(draft.target), riskPercent: parseFloat(risk),
  } : null;
  const brokerOrder = useBrokerOrder(trading, connectionOf(chosen?.id ?? 'bybit', target ?? 'demo'), symbol, orderPlan);
  const wrong = guards.check({ systemId: newTradeSystem?.id, to, riskPercent: parseFloat(risk), equity: brokerOrder.quote?.equity, pair: market.pair });
  const lock = guards.lock ?? wrong;
  const { waiting } = closeOrders;
  const isDemo = target === 'demo';
  /** Real money needs a press on the button itself, so no stray key can send an order. */
  const isRealOrder = goesToBroker && !isDemo;
  const liveTrade = selected?.broker?.live;
  const isManaged = Boolean(liveTrade) && Boolean(trading?.connected.has(homeOf(liveTrade!)));

  // Every switch to real money first recommends demo. It can be passed, so it advises and does not block.
  const [isAskingReal, setIsAskingReal] = useState(false);
  const hasReal = hasAccount('real');
  useEffect(() => { // another broker, or a real account that was disconnected, starts on demo again
    setIsAskingReal(false);
    setSendTo(current => (current === 'real' ? 'demo' : current));
  }, [chosen?.id, hasReal]);
  const chooseAccount = (id: SendTo) => {
    setIsAskingReal(false);
    if (id === 'real' && target !== 'real') setIsAskingReal(true);
    else if (id === 'journal' || hasAccount(id)) setSendTo(id);
    else onOpenBrokers();
  };
  const goReal = () => {
    setIsAskingReal(false);
    if (hasReal) setSendTo('real');
    else onOpenBrokers();
  };
  const demoTrades = liveTrades.filter(t => t.status !== 'active' && t.broker?.live && homeOf(t.broker.live) === connectionOf(chosen?.id ?? 'bybit', 'demo')).length;

  /** The broker of the trade in the ticket, when the app cannot trail a stop there. */
  const ticketBroker = liveTrade ? brokerOf(liveTrade.broker ?? 'bybit') : goesToBroker ? chosen! : null;
  const fixedStopAt = ticketBroker && !ticketBroker.canTrail ? ticketBroker.name : undefined;

  /** A broker only knows a stop at a distance */
  const ticketPlan = ticketBroker ? { targetR: plan.targetR, trailR: fixedStopAt ? null : plan.trailR } : plan;

  const usualRisk = () => Math.max(averageRange(candles) * 1.5, 2 / 10 ** digits);
  const pick = (direction: Direction) => {
    const side = direction === 'long' ? 1 : -1;
    const risk = usualRisk();
    const newPlan = plans[newTradeSystem?.id ?? ''] ?? DEFAULT_PLAN;
    setOrderProblem(null);
    const { targetR } = newPlan;
    saveLevels();
    setPicked('new');
    setClosing(null);
    setClosed(null);
    setDraft({
      direction, entry: '', ...planMoves(newPlan, trailSeconds),
      stop: (price - side * risk).toFixed(digits),
      target: targetR === null ? '' : (price + side * risk * targetR).toFixed(digits),
    });
  };

  /** A long or short position drawn on the chart becomes the trade, at the entry that was drawn. */
  const takeDrawnTrade = ({ direction, entry, stop, target }: DrawnTrade) => {
    saveLevels();
    setPicked('new');
    setClosing(null);
    setClosed(null);
    // The broker fills at its own price of that moment
    setDraft({ direction, entry: goesToBroker || isAtClose ? '' : entry.toFixed(digits), stop: stop.toFixed(digits), target: target === null ? '' : target.toFixed(digits), ...(target === null ? planMoves(plan, trailSeconds) : NO_MOVES) });
    drawings.setTool(null);
  };

  /** Saves a drawn position to the journal in one tap. Nothing goes to a broker from here. */
  const [recorded, setRecorded] = useState<{ trade: LiveTrade; drawing: DrawnTrade['drawing'] } | null>(null);
  const recordDrawnTrade = ({ direction, entry, stop, target, drawing }: DrawnTrade) => {
    if (!newTradeSystem) return;
    const round = (value: number) => Number(value.toFixed(digits));
    const { openedAt: start, since } = drawnStart(candles, drawing.points[0].time as number, timeframe.seconds, nowSeconds());
    const at = new Date(start * 1000).toISOString();
    const rules = newTradeSystem.rules ?? [];
    const trade: LiveTrade = {
      id: `live-${Math.random().toString(36).slice(2, 11)}`,
      systemId: newTradeSystem.id,
      tradeNumber: nextTradeNumber(liveTrades, newTradeSystem.id),
      pair: market.pair, direction, entryPrice: round(entry), stopLoss: round(stop), takeProfit: target === null ? undefined : round(target),
      status: 'active', notes: notes.trim(), date: at.slice(0, 10), time: at.slice(11, 16), tags: [],
      // Rules nobody looked at are unknown, not broken
      ...(checkedRules.length > 0 ? { rulesFollowed: rules.filter(r => checkedRules.includes(r)), rulesBroken: rules.filter(r => !checkedRules.includes(r)) } : {}),
      chart: { stop: round(stop), ...(target === null ? keptMoves(planMoves(plan, trailSeconds)) : {}), since, marketId: market.id },
    };
    if (trade.stopLoss === trade.entryPrice) {
      setOrderProblem('The stop is at the entry. Make the drawing a little taller first.');
      return;
    }
    saveLevels();
    setOrderProblem(null);
    setClosing(null);
    setClosed(null);
    setDraft(null);
    setNotes('');
    setCheckedRules([]);
    drawings.remove([drawing.id]); // its lines are now those of the trade
    onAddLiveTrade(trade);
    alerts.askForTrades();
    setPicked(trade.id);
    setRecorded({ trade, drawing });
  };
  useEffect(() => {
    if (!recorded) return;
    const timer = setTimeout(() => setRecorded(null), 12_000);
    return () => clearTimeout(timer);
  }, [recorded]);

  const place = () => {
    if (!draft || !newTradeSystem) return;
    const now = new Date();
    const stop = parseFloat(draft.stop);
    const rules = newTradeSystem.rules ?? [];
    const trade: LiveTrade = {
      id: `live-${Math.random().toString(36).slice(2, 11)}`,
      systemId: newTradeSystem.id,
      tradeNumber: nextTradeNumber(liveTrades, newTradeSystem.id),
      pair: market.pair,
      direction: draft.direction,
      entryPrice: isAtClose ? price : entryOf(draft, price),
      stopLoss: stop,
      takeProfit: draft.target.trim() === '' ? undefined : parseFloat(draft.target),
      status: 'active',
      notes: notes.trim(),
      date: now.toISOString().slice(0, 10),
      time: now.toISOString().slice(11, 16),
      tags: [],
      ...(rules.length > 0 ? { rulesFollowed: rules.filter(r => checkedRules.includes(r)), rulesBroken: rules.filter(r => !checkedRules.includes(r)) } : {}),
      chart: { stop, ...(fixedStopAt ? {} : keptMoves(goesToBroker ? { trailR: draft.trailR } : draft)), since: nowSeconds(), marketId: market.id },
    };
    // Demo results are tagged, so they can be told apart from real ones
    const stamped = guards.stamp(isDemo && orderPlan ? { ...trade, tags: [`${chosen!.name} demo`] } : trade, parseFloat(risk));
    const finish = () => {
      setPicked(trade.id);
      setDraft(null);
      setNotes('');
      setCheckedRules([]);
    };
    if (isAtClose) {
      const closesAt = last && closeOf(last.time, timeframe.seconds);
      if (waiting || (orderPlan && (!brokerOrder.order || lock))) return;
      if (!closesAt) {
        setOrderProblem('This market is closed, so there is no candle to wait for.');
        return;
      }
      setOrderProblem(null);
      closeOrders.arm({
        trade: stamped, market, timeframe, closesAt,
        broker: orderPlan ? { connection: connectionOf(chosen!.id, target!), symbol: symbol!, plan: orderPlan } : undefined,
      });
      if (!orderPlan) alerts.askForTrades();
      finish();
      return;
    }
    if (orderPlan) {
      if (!brokerOrder.order || trading!.isBusy || lock) return;
      setOrderProblem(null);
      trading!.place(connectionOf(chosen!.id, target!), symbol!, orderPlan, stamped).then(finish, e => setOrderProblem(messageOf(e)));
      return;
    }
    onAddLiveTrade(stamped);
    alerts.askForTrades();
    finish();
  };

  // --- Closing a trade ---
  const [closing, setClosing] = useState<{ id: string; price: string } | null>(null);
  const [closed, setClosed] = useState<{ before: LiveTrade; after: LiveTrade } | null>(null);
  const isClosing = selected !== undefined && closing?.id === selected.id;
  const exitPrice = parseFloat(closing?.price ?? '');

  const closeAtBroker = () => {
    setOrderProblem(null);
    trading!.close(selected!).then(() => setClosing(null), e => setOrderProblem(messageOf(e)));
  };

  const closeTrade = () => {
    if (!selected || !(exitPrice > 0)) return;
    const { status, rMultiple: r } = computeOutcomeAndR(selected, exitPrice);
    const endedAt = nowSeconds();
    const after: LiveTrade = { ...selected, status, rMultiple: r, exitPrice, duration: Math.max(0, Math.round((endedAt - openedAt(selected)) / 60)) };
    onUpdateLiveTrade(after);
    setClosed({ before: selected, after });
    setClosing(null);
    setPicked(null);
  };

  // --- What the chart shows ---
  /** The lines of a trade that waits for the close. They stay as they were set. */
  const waitingHere = useMemo((): Level[] | null => {
    if (waiting?.market.id !== market.id) return null;
    const { direction, stopLoss, takeProfit, chart } = waiting.trade;
    const entry = waiting.reference ?? price;
    return draftLevels({ direction, stop: String(stopLoss), target: takeProfit === undefined ? '' : String(takeProfit), ...movesOf(chart ?? {}) }, entry).map(l => ({ ...l, isDraggable: false, canRemove: false }));
  }, [waiting, market.id, price]);
  const levels = useMemo((): Level[] => {
    if (!selected && !draft && waitingHere) return waitingHere;
    if (!selected) return draft ? draftLevels(draft, entryOf(draft, price)) : [];
    if (position) return positionLevels(position);
    return [{ name: 'entry', price: selected.entryPrice, label: selected.direction === 'long' ? 'Bought' : 'Sold', isDraggable: false }];
  }, [selected, position, draft, price, waitingHere]);

  const moveLevel = (name: LevelName, value: number) => {
    if (selected && position) {
      const next = { stop: position.stop, target: position.target, [name]: value };
      if (checkLevels(position.direction, price, next.stop, next.target) !== null) return;
      moveLevels({ [name]: value, ...(name === 'stop' ? movesAfterMove(position, price, value) : {}) });
    } else {
      setDraft(current => current && { ...current, [name]: value.toFixed(digits) });
    }
  };

  const removeLevel = (name: LevelName) => {
    if (name !== 'target') return;
    if (selected) moveLevels({ target: null, ...(fixedStopAt || !position ? {} : movesWithout(position, ticketPlan, trailSeconds)) });
    else setDraft(current => current && { ...current, target: '', ...movesWithout(current, ticketPlan, trailSeconds) });
  };

  /** Backtest trades of the chosen system, to see where they were on the live charts */
  const [showsTests, setShowsTests] = useState(false);
  const tests = newTradeSystem?.backtests;
  const markersOn = ({ market, timeframe, live }: LivePane): ChartMarker[] => {
    const firstTime = live.drawn[0]?.time ?? Infinity;
    const candleOf = (moment: number) => Math.floor(moment / timeframe.seconds) * timeframe.seconds;
    const ownTrades = liveTrades.filter(t => t.time && isPairOf(market!, t.pair)).flatMap((t): ChartMarker[] => {
      const opened = openedAt(t);
      if (opened < firstTime) return [];
      const entry = { time: candleOf(opened), direction: t.direction, text: '' };
      if (t.status === 'active' || t.duration === undefined) return [entry];
      return [entry, { time: candleOf(opened + t.duration * 60), direction: t.direction, text: t.rMultiple === undefined ? tr('Closed') : signedR(t.rMultiple), isExit: true }];
    });
    if (!showsTests) return ownTrades;
    return [...ownTrades, ...(tests ?? []).filter(t => t.date && t.time && t.direction && t.pair && isPairOf(market!, t.pair)).flatMap((t): ChartMarker[] => {
      const opened = openedAt({ date: t.date!, time: t.time! });
      if (opened < firstTime) return [];
      const entry = { time: candleOf(opened), direction: t.direction!, text: '' };
      const end = opened + Number(t.duration || 0) * 60;
      return [entry, { time: candleOf(end), direction: t.direction!, text: `Test ${signedR(Number(t.rMultiple))}`, isExit: true }];
    })];
  };
  const firstTimes = visible.map(slot => panes.get(slot)!.live.drawn[0]?.time).join();
  // The charts draw them again for a new list, so it stays the same between prices
  const markersOf = useMemo(() => new Map(visible.map(slot => [slot, markersOn(panes.get(slot)!)])), [liveTrades, shown, firstTimes, showsTests, tests]);
  const testsHere = showsTests ? (tests ?? []).filter(t => t.pair && isPairOf(market, t.pair)).length : 0;
  /** An open trade also shows on the other charts of its market. It is changed on the chart that was picked. */
  const levelsOn = (slot: Slot): Level[] => {
    if (slot === active) return levels;
    const trade = openTrades.find(t => isPairOf(shown[slot]!.market, t.pair));
    const open = trade && (progress.get(trade.id)?.position ?? toPosition(trade));
    return open ? positionLevels(open).map(l => ({ ...l, isDraggable: false, canRemove: false })) : NO_LEVELS;
  };

  const settle = () => { // what is being done on one chart ends when another is picked
    setRecorded(null);
    saveLevels();
    setOrderProblem(null);
    setPicked(null);
    setDraft(null);
    setClosing(null);
    setClosed(null);
  };
  const select = (slot: Slot) => {
    if (!isSplit || slot === active) return;
    const { tool } = drawings;
    if (tool) { drawings.setTool(null); panes.get(slot)!.drawings.setTool(tool); }
    settle();
    setPickedSlot(slot);
  };
  const addChart = () => {
    put(freeSlot(shown.slice(1)), { market, view: nextView(visible.map(s => shown[s]!.view), timeframesOf(market)) });
  };
  const closeChart = (slot: Slot) => {
    if (slot === active) { settle(); setPickedSlot(0); }
    put(slot, null);
  };

  // B, S and Enter, for the fastest way in
  const keys = useRef<(key: string) => boolean>(() => false);
  keys.current = key => {
    if (!last || !newTradeSystem || tools.isDialogOpen) return false;
    if (key === 'b' || key === 's') pick(key === 'b' ? 'long' : 'short');
    else if (key === 'enter' && draft && !selected && !isRealOrder && checkLevels(draft.direction, entryOf(draft, price), parseFloat(draft.stop), draft.target.trim() === '' ? null : parseFloat(draft.target)) === null) place();
    else return false;
    return true;
  };
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const { tagName } = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tagName) || (tagName === 'BUTTON' && key === 'enter' && !(e.target as HTMLElement).closest('.replay-level')) || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if ([...document.querySelectorAll('.fixed.inset-0')].some(w => !w.contains(frame.current))) return; // another window is open
      if (keys.current(key)) e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!isFocused || tools.isDialogOpen) return;
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape' && !drawings.isBusy && !document.querySelector('.replay-dialog')) full.leave(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFocused, tools.isDialogOpen, drawings.isBusy, full]);

  const show = (nextMarketId: string, tradeId: string | null = null) => {
    setRecorded(null);
    saveLevels();
    setOrderProblem(null);
    put(active, { ...shown[active]!, market: findMarket(nextMarketId) });
    setPicked(tradeId);
    setDraft(null);
    setClosing(null);
    setClosed(null);
  };

  const showRef = useRef(show);
  showRef.current = show;
  useEffect(() => onOpenMarket(id => showRef.current(id)), []);

  const dayAgo = last && candles.find(c => c.time >= last.time - 86400);
  const change = last && dayAgo && dayAgo !== last ? ((price - dayAgo.open) / dayAgo.open) * 100 : null;

  const systemPicker = newTradeSystem && (
    <label className="block text-xs text-zinc-500">
      <span className="block mb-1.5">System</span>
      <select value={newTradeSystem.id} onChange={e => onSystemChange(e.target.value)} className="live-field">
        {systems.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </label>
  );
  const newTradeFields = newTradeSystem && (
    <div className="space-y-3">
      {systemPicker}
      {(newTradeSystem.rules ?? []).length > 0 && <SetupChecklist
        systemName={newTradeSystem.name} rules={newTradeSystem.rules ?? []} checked={checkedRules} onCheckedChange={setCheckedRules}
        onRulesChange={rules => onUpdateSystemRules(newTradeSystem.id, rules)}
      />}
      <textarea aria-label="Notes" placeholder="Why this trade? (optional)" rows={2} value={notes} onChange={e => setNotes(e.target.value)} className="live-field h-auto py-2" />
    </div>
  );

  return (
    <div ref={frame} className={`live-chart ${isFocused ? 'is-focused' : ''} ${isPanelOpen ? 'has-panel' : ''} ${isSplit ? `is-split has-${visible.length} ${visible.length > 4 ? 'is-many' : ''}` : ''}`}>
      {shown.map((s, slot) => s && slot > 0 && <LivePaneKeeper key={slot} slot={slot} shown={s} main={mainTools} timezone={timezone} publish={keepPane} />)}
      <div className="live-body">
        <div className="live-main">
          <header className="replay-toolbar live-toolbar">
            {isSplit ? <b className="text-[15px] text-zinc-100">{market.pair}</b> : <MarketPicker market={market} onPick={show} />}
            <div className="live-price">
              {last && <strong className="tabular-nums">{price.toFixed(digits)}</strong>}
              <span className={`live-status ${isMoving && !error ? 'is-live' : ''}`}>
                {!last ? (error ? 'No prices' : 'Connecting…') : error ? 'Reconnecting…' : isMoving ? (market.source === 'binance' ? 'Live' : 'Every minute') : `Closed since ${asClock(last.time + timeframe.seconds)}`}
                {change !== null && isMoving && <span className={`tabular-nums ${change >= 0 ? 'text-emerald-400' : 'text-rose-400'}`} title="Change over 24 hours">{change >= 0 ? '+' : ''}{change.toFixed(2)}%</span>}
              </span>
            </div>
            {!isSplit && <div className="replay-segment is-compact live-timeframes" role="group" aria-label="Candle size">
              {timeframesOf(market).map(t => <button key={t.id} type="button" aria-pressed={timeframeId === t.id} onClick={() => setTimeframeId(t.id)}>{t.label}</button>)}
            </div>}
            <div className="live-tools">
              <button type="button" onClick={addChart} className="replay-icon" aria-label="Add a chart" title="Show one more chart. You can add as many as you like"><Columns2 className="w-4 h-4" /></button>
              <DrawButton drawings={drawings} />
              <AlertButton alerts={alerts} />
              <IndicatorButtons tools={tools} />
              <CompareButton market={market} compared={activePane.compared} onPick={activePane.compareWith} />
              {newTradeSystem && <button type="button" aria-pressed={showsTests} onClick={() => setShowsTests(!showsTests)} className="replay-icon" aria-label="Backtest trades" title={`Show the backtest trades of ${newTradeSystem.name} on the chart`}><History className="w-4 h-4" /></button>}
              {isFocused && <TradePanelButton isOpen={isPanelOpen} onToggle={() => setIsPanelOpen(!isPanelOpen)} />}
              <button type="button" onClick={full.toggle} className="replay-icon is-full" aria-label={isFocused ? 'Leave full screen' : 'Full screen'} title={isFocused ? 'Leave full screen (Esc)' : 'Full screen'}>
                {isFocused ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            </div>
          </header>
          <div className="replay-canvas">
            {drawn.length > 0 && drawings.prefs.isBarShown && <DrawingBar drawings={drawings} />}
            <div className="replay-panes">
              {visible.map((slot, i) => {
                const pane = panes.get(slot)!;
                const { market: own, timeframe: size, live } = pane;
                const isActive = slot === active;
                return (
                  <section
                    key={slot} aria-label={isSplit ? `Chart ${i + 1}, ${own!.pair} ${size.label}` : undefined} className={`replay-pane ${isSplit && isActive ? 'is-selected' : ''}`}
                    onPointerDownCapture={() => select(slot)} onFocusCapture={() => select(slot)}
                  >
                    {isSplit && (
                      <LivePaneHeader
                        pane={pane} number={i + 1} onTimeframe={id => setTimeframeId(id, slot)} onClose={slot === 0 ? undefined : () => closeChart(slot)}
                        onMarket={id => { if (isActive) show(id); else put(slot, { ...shown[slot]!, market: findMarket(id) }); }}
                      />
                    )}
                    {live.drawn.length > 0 ? (
                      <div className="replay-stage">
                        <ReplayChart onReady={pane.drawings.attach}
                          viewKey={live.key} candles={live.drawn} digits={own!.digits} seconds={size.seconds} pair={own!.pair} levels={levelsOn(slot)} markers={markersOf.get(slot) ?? NO_MARKERS}
                          indicators={pane.tools.shown} recipes={pane.tools.recipes} drawings={pane.drawings.chart?.drawings} isLight={isLight} winColor={winColor} lossColor={lossColor} news={newsOf.get(slot)} isLive={live.candles.length > 0}
                          onMoveLevel={moveLevel} onRemoveLevel={removeLevel} onIndicatorFailed={pane.tools.markFailed} link={link}
                          legend={which => <IndicatorChips tools={pane.tools} {...which} />} full={slot === 0 ? full : undefined} onNeedOlder={live.loadOlder}
                          compare={pane.compared ? { pair: pane.compared.pair, candles: pane.comparedCandles, onRemove: () => pane.compareWith(null) } : undefined}
                        />
                        <DrawingLayer drawings={pane.drawings} digits={own!.digits} onTrade={newTradeSystem && isActive ? takeDrawnTrade : undefined} onRecord={newTradeSystem && isActive ? recordDrawnTrade : undefined} alerts={isActive ? alerts : undefined} />
                      </div>
                    ) : <div className="replay-stage"><NoPrices live={live} /></div>}
                  </section>
                );
              })}
            </div>
          </div>
          {showsTests && <p role="status" className="px-3 py-2 text-xs text-zinc-400">{testsHere === 0 ? `${newTradeSystem?.name} has no backtest trades on ${market.pair}.` : `${testsHere} backtest ${testsHere === 1 ? 'trade' : 'trades'} of ${newTradeSystem?.name} on ${market.pair}. Scroll back to see older ones.`}</p>}
          {last && newTradeSystem && (recorded ? (
            <p role="status" className="live-draw">
              <span className="mr-auto">{sideName(recorded.trade.direction)} saved at <b className="tabular-nums">{recorded.trade.entryPrice.toFixed(digits)}</b>{goesToBroker && '. No order was sent'}</span>
              <button type="button" onClick={() => { onDeleteLiveTrade(recorded.trade.id); drawings.restore(recorded.drawing); setPicked(null); setRecorded(null); }}>Undo</button>
            </p>
          ) : (
            <div className="live-draw" role="group" aria-label="Draw a trade">
              <span className="mr-auto">Draw a trade</span>
              {(['short-position', 'long-position'] as const).map(kind => (
                <button key={kind} type="button" aria-pressed={drawings.tool === kind} onClick={() => drawings.setTool(drawings.tool === kind ? null : kind)} className={kind === 'long-position' ? 'is-buy' : 'is-sell'}>
                  {kind === 'long-position' ? <><ArrowUp className="w-3.5 h-3.5" /> Draw buy</> : <><ArrowDown className="w-3.5 h-3.5" /> Draw sell</>}
                </button>
              ))}
            </div>
          ))}
          {last && <ChartFooter drawings={drawings} pair={market.pair} />}
          {last && error && <p role="alert" className="px-3 py-2 text-xs text-rose-400">{error.message}</p>}
          {compareError && <p role="alert" className="px-3 py-2 text-xs text-rose-400">{compareError}</p>}
          {visible.map(slot => <PaneComparison key={slot} pane={panes.get(slot)!} />)}
        </div>

        <aside className="live-side" aria-label="Trade">
          {last && selected && newTradeSystem && (
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="New trade">
              <button type="button" onClick={() => pick('short')} className="replay-trade is-sell"><ArrowDown className="w-4 h-4" /> Sell</button>
              <button type="button" onClick={() => pick('long')} className="replay-trade is-buy"><ArrowUp className="w-4 h-4" /> Buy</button>
            </div>
          )}

          {closed && (
            <p role="status" className="live-note">
              <span>{closed.after.pair} closed{closed.after.rMultiple !== undefined && <> at <b className={toneOf(closed.after.rMultiple)}>{signedR(closed.after.rMultiple)}</b></>}.</span>
              <button type="button" onClick={() => { onUpdateLiveTrade(closed.before); setPicked(closed.before.id); setClosed(null); }}>Undo</button>
            </p>
          )}

          {last && newTradeSystem && <NewsWarning pair={market.pair} />}
          {last && newTradeSystem && !selected && <SimilarTradesCheck trades={liveTrades} pair={market.pair} direction={draft?.direction ?? null} />}

          {waiting && <WaitingTrade waiting={waiting} onCancel={closeOrders.cancel} />}

          {orderProblem && <p role="alert" className="p-3 rounded-lg border border-rose-500 text-xs leading-relaxed text-rose-400">{orderProblem}</p>}

          {!last ? <p className="text-xs text-zinc-500">You can add trades here once prices have loaded.</p> : selected && liveTrade && isManaged && isClosing ? (
            <div className="space-y-3">
              <h3 className="text-[13px] font-semibold text-zinc-100">Close {selected.pair} on {selected.broker!.name} now?</h3>
              <p className="text-xs text-zinc-400">This sends a market order for the whole trade. The journal then takes the price and fees from {selected.broker!.name}.</p>
              <button type="button" disabled={trading!.isBusy} onClick={closeAtBroker} className="replay-button is-strong w-full">{trading!.isBusy ? 'Closing…' : `Close on ${selected.broker!.name}`}</button>
              <button type="button" disabled={trading!.isBusy} onClick={() => setClosing(null)} className="replay-button w-full">Keep it open</button>
            </div>
          ) : selected && liveTrade && !isManaged && !isClosing ? (
            <div className="space-y-3">
              <h3 className="text-[13px] font-semibold text-zinc-100">{sideName(selected.direction)} trade open on {selected.broker!.name}</h3>
              <p className="text-xs text-zinc-400">{trading ? `Connect your ${selected.broker!.name} account to follow, change or close it here.` : 'Broker connections are off in System settings, so the app does not follow it.'} {selected.broker!.name} still holds its stop.</p>
              {trading && <button type="button" onClick={() => { trading.choose(liveTrade.broker ?? 'bybit'); onOpenBrokers(); }} className="replay-button is-strong w-full">Connect {selected.broker!.name}</button>}
              <button type="button" onClick={() => setClosing({ id: selected.id, price: price.toFixed(digits) })} className="replay-button w-full">Close in journal only</button>
            </div>
          ) : selected && isClosing ? (
            <form className="space-y-3" onSubmit={e => { e.preventDefault(); closeTrade(); }}>
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-semibold text-zinc-100">Close {selected.pair}</h3>
                <button type="button" onClick={() => setClosing(null)} aria-label="Keep it open" className="replay-icon"><X className="w-4 h-4" /></button>
              </div>
              <label className="block text-xs text-zinc-400">
                <span className="flex justify-between mb-1.5">Exit price {selected.stopLoss !== undefined && exitPrice > 0 && <b className={toneOf(computeOutcomeAndR(selected, exitPrice).rMultiple ?? 0)}>{signedR(computeOutcomeAndR(selected, exitPrice).rMultiple ?? 0)}</b>}</span>
                <input autoFocus type="number" inputMode="decimal" step={1 / 10 ** digits} value={closing!.price} onChange={e => setClosing({ id: selected.id, price: e.target.value })} className="live-field tabular-nums" />
              </label>
              <button type="submit" disabled={!(exitPrice > 0)} className="replay-button is-strong w-full">Save closed trade</button>
              <p className="text-xs text-zinc-500">This closes it in your journal. Close the real trade at your broker.</p>
            </form>
          ) : selected && !position ? (
            <div className="space-y-3">
              <h3 className="text-[13px] font-semibold text-zinc-100">{sideName(selected.direction)} trade open</h3>
              <p className="text-xs text-zinc-400">This trade has no stop, so its result cannot be measured in R. Add one, then drag it into place.</p>
              <button
                type="button" className="replay-button w-full"
                onClick={() => {
                  const stop = Number((Math[selected.direction === 'long' ? 'min' : 'max'](price, selected.entryPrice) + (selected.direction === 'long' ? -1 : 1) * usualRisk()).toFixed(digits));
                  onUpdateLiveTrade({ ...selected, stopLoss: stop, chart: { stop, since: nowSeconds(), marketId: market.id } });
                }}
              >
                Add a stop
              </button>
              <button type="button" onClick={() => setClosing({ id: selected.id, price: price.toFixed(digits) })} className="replay-button is-strong w-full">Close trade</button>
            </div>
          ) : (selected || newTradeSystem) ? (
            <>
              {!selected && isConnected && symbol && (
                <div className="space-y-2">
                  <div className="replay-segment live-send-to" role="group" aria-label="Where new trades go">
                    {SEND_TO.map(([id, label]) => (
                      <button
                        key={id} type="button" aria-pressed={(target ?? 'journal') === id} disabled={trading!.isBusy} data-account={id}
                        onClick={() => chooseAccount(id)}
                      >{label}</button>
                    ))}
                  </div>
                  {isAskingReal && (
                    <div role="alertdialog" aria-label="Test on demo first" className="live-real space-y-3">
                      <p className="leading-relaxed">
                        <b className="block text-[13px]">We recommend testing on demo first</b>
                        {demoTrades === 0 ? `You have not finished a demo trade on ${chosen!.name} yet.` : `You have finished ${demoTrades} demo ${demoTrades === 1 ? 'trade' : 'trades'} on ${chosen!.name}.`} Check there that the size, stop and fees are what you expect. With Real, you can lose your own money.
                      </p>
                      <button type="button" onClick={() => chooseAccount('demo')} className="replay-button is-strong w-full">Test on demo</button>
                      <button type="button" onClick={goReal} className="replay-button w-full">Continue with real money</button>
                    </div>
                  )}
                  {isRealOrder && <p role="status" className="live-real">Real money. Trades you place now use your own {chosen!.name} account.</p>}
                </div>
              )}
              {!selected && <TicketGuards guards={guards} trades={liveTrades} system={newTradeSystem} to={to} risk={risk} onRisk={setRisk} hasDraft={draft !== null} wrong={wrong} />}
              {!selected && last && canWait && <CloseSwitch isOn={isAtClose} onChange={setWantsClose} timeframe={timeframe} lastOpened={last.time} to={goesToBroker ? chosen!.name : null} />}
              <TradeTicket
                key={selected?.id ?? 'new'}
                price={price} digits={digits} draft={selected || !draft ? null : goesToBroker ? { ...draft, entry: '', trail: null, breakEvenR: null } : isAtClose ? { ...draft, entry: '' } : draft} position={selected ? position : null} plan={ticketPlan} seconds={trailSeconds} trailedBy={ticketBroker?.name} systemName={ticketSystem?.name} onSavePlan={savePlan}
                onDraft={next => { setDraft(next); if (!next) setPicked(null); }} onPick={pick} onPlace={place} onMoveLevels={levels => moveLevels(fixedStopAt ? { ...levels, trailR: null } : levels)}
                isAtClose={isAtClose} fixedStopAt={fixedStopAt} onClose={() => setClosing({ id: selected!.id, price: price.toFixed(digits) })}
                order={orderPlan ? {
                  label: lock ? lock.label : trading!.isBusy ? `Sending to ${chosen!.name}…` : isAtClose && waiting ? 'Another trade is waiting' : isAtClose ? `${sideName(orderPlan.direction)} at close ${isDemo ? `on ${chosen!.name} demo` : 'with real money'}` : `${sideName(orderPlan.direction)} ${isDemo ? `on ${chosen!.name} demo` : 'with real money'}${brokerOrder.order ? `, risk ${money(brokerOrder.order.loss, brokerOrder.quote?.currency)}` : ''}`,
                  isManual: isRealOrder,
                  isReady: brokerOrder.order !== null && !trading!.isBusy && !lock && !(isAtClose && waiting),
                  details: <BrokerOrderDetails broker={chosen!} state={brokerOrder} risk={risk} onRisk={setRisk} />,
                } : isAtClose && draft ? { label: waiting ? 'Another trade is waiting' : `Add ${sideName(draft.direction).toLowerCase()} trade at close`, isManual: false, isReady: !waiting, details: null } : undefined}
              >
                {newTradeFields}
              </TradeTicket>
              {!selected && !draft && systemPicker}
              {selected?.chart?.hit && <p className="live-real">You opened this trade again, so it no longer closes by itself. Move its stop or take profit to switch that back on.</p>}
              {selected && liveTrade && (
                <dl className="space-y-1.5 text-xs">
                  {([
                    ['Account', liveTrade.account === 'demo' ? `${selected.broker!.name} demo` : `${selected.broker!.name}, real money`], ['Size', String(selected.broker!.volume)],
                    ['Risk at first stop', money(liveTrade.risk, selected.broker!.currency)], ['Fee paid to enter', money(selected.broker!.fees ?? 0, selected.broker!.currency)],
                  ] as const).map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-3"><dt className="text-zinc-500">{label}</dt><dd className="tabular-nums text-zinc-200">{value}</dd></div>
                  ))}
                  {position?.trailR && <p className="text-zinc-500">{selected.broker!.name} moves the trailing stop itself. The line here is an estimate.</p>}
                </dl>
              )}
              {!selected && !goesToBroker && isConnected && !symbol && <p className="text-xs text-zinc-500">{chosen!.name} orders are not available for {market.pair}, so this only goes in your journal.</p>}
              {!selected && trading && !isConnected && <button type="button" onClick={onOpenBrokers} className="replay-button w-full">Place trades with your broker</button>}
              {!selected && <p className="text-xs text-zinc-500">{goesToBroker ? `This places the trade on ${chosen!.name}${isDemo ? ' with demo money' : ' with real money'} and adds it to your journal.` : 'This adds the trade to your journal, which closes it at your stop or take profit. Place the real order at your broker.'}<span className="live-keys"> Keys: B to buy, S to sell{isRealOrder ? '' : `, Enter to ${goesToBroker ? 'send' : 'add'}`}.</span></p>}
            </>
          ) : <p className="text-xs text-zinc-500">Create a trading system first, so your trades have somewhere to go.</p>}

          {openTrades.length > 0 && (
            <div>
              <h4 className="mb-1.5 text-xs text-zinc-500">Open trades</h4>
              <ul className="live-trades">
                {openTrades.map(t => {
                  const home = marketOf(t.pair);
                  const isHere = isPairOf(market, t.pair);
                  const where = isHere && last ? progress.get(t.id)?.position ?? toPosition(t) : null;
                  const r = where && rMultiple(where, price);
                  return (
                    <li key={t.id}>
                      <button
                        type="button" aria-pressed={selected?.id === t.id} disabled={!home}
                        title={home ? 'Show on the chart' : 'There are no live prices for this market'}
                        onClick={() => show(isHere ? market.id : home!.id, t.id)}
                      >
                        <span className={t.direction === 'long' ? 'text-emerald-400' : 'text-rose-400'}>{sideName(t.direction)}</span>
                        <span className="mr-auto truncate text-zinc-200">{t.pair}{t.broker?.live && <small className={t.broker.live.account === 'real' ? 'text-amber-400' : 'text-zinc-500'}> {t.broker.live.account === 'real' ? 'Real' : 'Demo'}</small>}</span>
                        {r !== null && <span className={`font-semibold tabular-nums ${toneOf(r)}`}>{signedR(r)}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <p className="replay-credit">
            Prices: {market.source === 'binance'
              ? <a href="https://data.binance.vision" target="_blank" rel="noreferrer">Binance (CC BY-NC-SA 4.0)</a>
              : <a href="https://twelvedata.com" target="_blank" rel="noreferrer">Data provided by Twelve Data</a>}. They can differ slightly from your broker. {market.note}
          </p>
        </aside>
      </div>

      {alerts.isOpen && <AlertsDialog alerts={alerts} recipes={tools.recipes} onMake={() => tools.openMaker(null)} />}
      {last && <IndicatorDialogs tools={tools} drawings={drawings.chart?.drawings} candles={candles} digits={digits} seconds={timeframe.seconds} pair={market.pair} isLight={isLight} winColor={winColor} lossColor={lossColor} />}
    </div>
  );
};
