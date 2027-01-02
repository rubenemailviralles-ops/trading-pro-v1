/** Corrects typing mistakes in what a trader writes, towards the words that the reader knows. */

// Ordinary words, so that they are never taken for a trading term with a mistake in it
export const isOrdinary = (word: string) => ORDINARY.has(word);
const ORDINARY = new Set(`a able about above account across act active add after again against ago all allow almost alone along already also always am amount an and another any anything are around as ask at away back bad balance be
because been before begin behind being below best better between big bit both bought bring but by call came can cant car card care case cash cause chance change check choose clean clear clearly close closed closer closes
closing cloud come comes coming common complete condition conditions confirm confirmation confirmed confirms consider could couple cover current currently cut daily date day days decide deep did different do does doesnt doing done dont
down drop drops during each early easy either else end ends enough enter entered enters entire entry even ever every everything exact exactly example except exit exits expect extra fail far fast few fill final find fine first
color colors colour colours feel feels feeling fix flat follow following follows for forget form found free friday from full further gain gains general get gets getting give gives go goes going gone good got great had half happen happens happy hard has have having he head
held help here high higher highest him his hit hits hold holding holds hope hour hours house how however i idea if im immediately important in inside instead into is isnt it its itself just keep keeps kept key kind know known
large larger last late later latest learn least leave leaves left less let lets level levels like line lines list little live long longer look looking looks lose loses losing loss losses lost lot lots love low lower lowest made main
make makes making many mark marked max maybe me mean means might min mine minimum minus minute minutes miss moment monday money month months moon more morning most mostly move moved moves moving much must my near nearest
need needs never new news next nice night no none nor normal normally not note nothing now number of off often ok old on once one ones only onto open opened opening opens or order orders other our out outside over own page pair part
past pay people per perfect person pick place placed plan play please plus point points position possible prefer pretty previous price prices probably profit profits proper put quick quickly quite rather reach reached reaches read
ready real really reason recent red rest result return right risk room rule rules run running runs said same saturday save saw say second see seen sell sells send set sets several she short should show shows side sides simple since
bullet single size slow broke broken together booked slowly small so some someone something soon sort stand start started starting starts state stay stays step still stop stops strategy strong such sunday sure system take taken takes taking talk target tell ten than
that thats the their them then there these they thing things think third this those though three through thursday tick tight till time times to today together told tomorrow too took top total touch towards trade traded trader trades trading
trend tried true try trying tuesday turn turned turns two type under until unless up upon us use used uses using usually value very wait waiting want wants was watch way we wednesday week weekend weekends weeks well went were what
whatever when whenever where whether which while who whole why wide will win wins wish with within without wont word words work works worth would write wrong year years yes yesterday yet you your zero rally range ranges ranging rate rates
five wave waves elliott elliot corrective correction impulse absorb absorbs absorbed absorption delta cvd cumulative buyers sellers bought sold footprint profile poc vah val bounce bounced psychological number numbers figure figures expand expands expanding widen widens widening shrinking narrowing growing flat steep steeply slope touch touched wyckoff regression quantity units unit contract contracts multiply multiplied lose losing loser losers winner winners winning normal reset resets lots scale scales scaling scaled third thirds quarter quarters part parts runner runners remaining remainder rest partial partials final equal martingale double doubled doubling halve halved reset risk row streak base based basic basis bank mind room sit size sweet chart charts app data idea ideas body bodies tail tails wick wicks quiet busy okay alright aim aiming sideways tight tightly consolidates consolidate consolidation consolidating congestion nothing draw drew lips teeth jaw reversion revert reverts reversal reversals mean positive negative stacked aligned stack lined upwards downwards upside downside smart concept concepts scalp scalping scalper swing basically literally actually personally management money method rules hello thanks please named called whether simply
swept straight stick patient patience discipline discount premium higher bigger smaller confluence confluences bias context check checks agree agrees agreed row twice double triple times half quarter partial remaining`.split(/\s+/));

const TERMS = `impulse impulses impulsive displacement move moves leg buy buys buying sell sells selling long longs short shorts when stop stops loss losses take profit profits target targets trailing trail break breaks breaking breakout breakdown even breakeven risk reward entry entries exit exits
close closes closed cross crosses crossed crossing crossover above below over under between rising falling rises falls turns turning green red bullish bearish bull bear candle candles candlestick candlesticks price volume average averages
moving exponential simple weighted smoothed hull relative strength index stochastic bollinger band bands upper lower middle macd signal histogram divergence supertrend parabolic keltner donchian channel channels ichimoku cloud alligator
momentum oscillator vwap oversold overbought support resistance structure liquidity sweep sweeps sweeping swept grab imbalance fair value gap engulfing hammer doji shooting star morning evening harami marubozu soldiers crows tweezer piercing
inverted hanging trend uptrend downtrend trendline higher highs lower lows highest lowest swing previous yesterday session sessions london york asian tokyo asia market markets timeframe timeframes minute minutes hour hours daily hourly weekly
bitcoin ethereum solana ripple dogecoin gold silver nasdaq euro pound dollar pullback pullbacks retest retests retrace bounce bounces rejection rejects reject touch touches opposite reverse vice versa confirmation confirmed percent pips points
account balance capital fibonacci retracement order block blocks supply demand zone zones spread period periods length zero crossunder golden death ribbon bandwidth directional movement money flow commodity williams percentage maximum minimum
monday tuesday wednesday thursday friday multiple times wait indicator strategy enter position ten fifteen twenty thirty forty fifty sixty seventy eighty ninety hundred within reaches level filter reading opens opening`.split(/\s+/);

/** Slips that are too short, or too close to another word, to find by counting letters */
const KNOWN: Record<string, string> = {
  ova: 'over', ovr: 'over', da: 'the', dat: 'that', overbort: 'overbought', overbot: 'overbought', overbrought: 'overbought', overbougth: 'overbought', oversoled: 'oversold', cell: 'sell', cel: 'sell', bui: 'buy', byu: 'buy', byy: 'buy', tak: 'take', tke: 'take', stopp: 'stop', proft: 'profit', pofit: 'profit', prfit: 'profit', bul: 'bull', ber: 'bear', gren: 'green', grn: 'green', cndl: 'candle', cndle: 'candle', supprt: 'support', wnen: 'when', befor: 'before', aftr: 'after',
  wen: 'when', whn: 'when', wehn: 'when', wenn: 'when', whem: 'when', brakes: 'breaks', braks: 'breaks', brake: 'break', braek: 'break', abv: 'above', abov: 'above', blw: 'below', belw: 'below', beloww: 'below',
  trale: 'trail', trial: 'trail', trialing: 'trailing', abuv: 'above', abve: 'above', bove: 'above', belo: 'below', crose: 'cross', cros: 'cross', croos: 'cross', prise: 'price', prce: 'price', prize: 'price', stp: 'stop', stpo: 'stop', srsi: 'stoch rsi', trned: 'trend', tred: 'trend', los: 'loss', loos: 'loss', loose: 'lose', sel: 'sell', seel: 'sell', sll: 'sell', buyy: 'buy', biy: 'buy', buuy: 'buy', eam: 'ema', emma: 'ema', emas: 'ema', smas: 'sma', ris: 'rsi', rsii: 'rsi',
  mcad: 'macd', madc: 'macd', macdd: 'macd', mcd: 'macd', vwpa: 'vwap', vawp: 'vwap', wvap: 'vwap', boll: 'bollinger', bolls: 'bollinger bands', candel: 'candle', candels: 'candles', candlle: 'candle', kandle: 'candle', hi: 'high', hihg: 'high', hgih: 'high',
  tp: 'take profit', sl: 'stop loss', stoploss: 'stop loss', takeprofit: 'take profit', stoplos: 'stop loss', takeproft: 'take profit', takeprofits: 'take profit', proffit: 'profit', profitt: 'profit', targit: 'target', taget: 'target', trget: 'target', 'u': 'you', ur: 'your',
  avg: 'average', vol: 'volume', prev: 'previous', res: 'resistance', supp: 'support', div: 'divergence', trendlines: 'trendline', btween: 'between', bearsh: 'bearish', bulish: 'bullish', oversould: 'oversold', overbougt: 'overbought',
  crosess: 'crosses', croses: 'crosses', crosing: 'crossing', x: 'crosses', xover: 'crossover', persent: 'percent', precent: 'percent', pct: 'percent', acount: 'account', opposit: 'opposite', oposite: 'opposite', wether: 'whether', nd: 'and', adn: 'and', anf: 'and', orr: 'or', teh: 'the', hte: 'the', th: 'the', thn: 'then', tehn: 'then',
};

/** Letters to add, drop, change or swap to get from one word to the other. Stops counting past `limit`. */
export const distance = (a: string, b: string, limit = 3): number => {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let [before, row] = [[] as number[], Array.from({ length: b.length + 1 }, (_, i) => i)];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    [before, row] = [row, next];
  }
  return row[b.length];
};

export interface Corrected { text: string; fixes: { from: string; to: string }[] }

/** `names` are the words of indicators and markets, which count as known too. */
export const correct = (text: string, names: Iterable<string>): Corrected => {
  const terms = [...new Set([...TERMS, ...names])];
  const known = new Set(terms);
  const fixes: Corrected['fixes'] = [];
  const fixed = text.replace(/(?<![\w@#])[a-z]+(?![\w@#])/g, word => {
    if (Object.hasOwn(KNOWN, word)) {
      const to = KNOWN[word];
      // Short forms are not mistakes
      if (to !== word && !/^(tp|sl|avg|vol|prev|res|supp|div|x|pct|u|ur|emas|smas|boll|bolls|stoploss|takeprofit)$/.test(word)) fixes.push({ from: word, to });
      return to;
    }
    const single = word.replace(/(.)\1+/g, '$1');
    if (single !== word && single.length === 3 && known.has(single) && !ORDINARY.has(word) && !known.has(word)) { fixes.push({ from: word, to: single }); return single; }
    if (word.length < 4 || known.has(word) || ORDINARY.has(word) || (word.endsWith('s') && (known.has(word.slice(0, -1)) || ORDINARY.has(word.slice(0, -1))))) return word;
    const limit = word.length < 6 ? 1 : word.length < 9 ? 2 : 3;
    let best: string | null = null;
    let least = limit + 1;
    for (const term of terms) {
      if (term.length < 4) continue;
      const steps = distance(word, term, limit) + (word[0] === term[0] ? 0 : 1);
      if (steps < least || (steps === least && best !== null && Math.abs(term.length - word.length) < Math.abs(best.length - word.length))) [best, least] = [term, steps];
    }
    if (least > 1) {
      // Two words without the space, such as "crossesabove"
      for (let i = 4; i <= word.length - 4; i++) if (known.has(word.slice(0, i)) && known.has(word.slice(i))) return `${word.slice(0, i)} ${word.slice(i)}`;
    }
    if (best === null || least > limit) {
      for (const plain of ORDINARY) if (plain.length > 3 && word[0] === plain[0] && distance(word, plain, 1) < 2) return plain;
      return word;
    }
    // A slip in an ordinary word, such as "becuase", is nobody's trading term
    for (const plain of ORDINARY) if (plain.length > 3 && distance(word, plain, least) + (word[0] === plain[0] ? 0 : 1) < least) return plain;
    fixes.push({ from: word, to: best });
    return best;
  });
  return { text: fixed, fixes: fixes.filter((f, i) => fixes.findIndex(o => o.from === f.from) === i) };
};
