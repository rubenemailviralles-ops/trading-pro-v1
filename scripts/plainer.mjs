/**
 * Says the same in words that a translator understands. "Trade" as a thing is the biggest trap: many languages turn it
 * into commerce. Each of them gets the word that it does translate well.
 */
export const TRADE_WORD = {
  ar: 'deal', ru: 'deal', be: 'deal', uk: 'deal', bg: 'deal', he: 'transaction',
  es: 'operation', pt: 'operation', it: 'operation', ca: 'operation', gl: 'operation', eu: 'operation', fr: 'trade',
  nl: 'trade', pl: 'transaction', tr: 'transaction', az: 'transaction', el: 'transaction', et: 'transaction', hu: 'transaction', lt: 'transaction', lv: 'transaction',
  sr: 'transaction', sl: 'transaction', hr: 'transaction', bs: 'transaction', sq: 'transaction', ro: 'transaction', id: 'transaction', vi: 'transaction', fa: 'transaction',
  af: 'transaction', is: 'transaction', sv: 'transaction', gu: 'trade', kn: 'trade', ml: 'trade', te: 'trade', mr: 'trade', ur: 'trade',
};

/** Texts that are hard to translate as they are. */
const INSTEAD = {
  'Sample': 'Example', "Give one way you trade a name, and its results add up.": 'Give your way of trading a name. Its results are then added together.', 'Take a practice trade': 'Make a trade for practice',
  'Initial Balance': 'Starting balance of the account', 'Starting balance': 'Starting balance of the account', 'How your balance would have grown with these settings.': 'How your account would have grown with these settings.', 'Balance and risk': 'Account balance and risk', 'Balance and risk: {0}': 'Account balance and risk: {0}',
  'Loading prices…': 'The prices are being loaded…', 'Click to collapse.': 'Click to hide this.', 'Your finished live trades. Click to collapse.': 'Your finished live trades. Click to hide this.', 'Choose which trades to count, or save them to a file. Click to collapse.': 'Choose which trades to count, or save them to a file. Click to hide this.',
  'Warn me at a loss of (%)': 'Show a warning at a loss of (%)', 'Stop me at a loss of (%)': 'Block trading at a loss of (%)', 'Net R': 'Net result in R', 'Monthly Return': 'Profit per month', '{0} mapped': '{0} assigned', 'Drop from the highest point so far': 'Decline from the highest point so far',
  'Trade R/t': 'R per trade', 'Journal R/d': 'R per day', 'Expose Friction Equity': 'Show the details', 'Expose Window Equity': 'Show the details',
  '{0} on {1} demo': '{0} on the demo account of {1}', 'Pointer (Esc)': 'Mouse pointer (Esc)',
  'sassy,s trading journal': 'The trading journal of Sassy', 'Asian': 'Asia', 'Crypto': 'Cryptocurrencies', 'Forex': 'Foreign exchange market', 'Commodities': 'Raw materials', 'Indices': 'Stock market indices', 'Shapes': 'Geometric shapes',
  'Dashed': 'Dashed line', 'Dotted': 'Dotted line', 'Solid': 'Solid line', 'Hollow': 'Hollow candles', 'Bars': 'Price bars', 'Waiting': 'Please wait', 'Trying': 'Trying again', 'Discipline': 'Self-discipline', 'Build': 'Create', 'UNSELECTED': 'NOTHING SELECTED',
  'Green Dot: Day has a written and saved journal log': 'Green dot: the day has a written and saved diary note', 'Trades on this one': 'Number of trades here', 'Trade from': 'Start trading at', 'Trade until': 'Stop trading at', 'Which signals to trade': 'Signals that are used',
  'When to trade': 'Times at which trading is allowed', 'Days to trade': 'Days on which trading is allowed', 'Logged with Notes': 'Trades that have a note', 'This strategy trades on your drawings on {0}.': 'This strategy uses your drawings on {0}.',
  'Only trades with notes': 'Only trades that have a note', 'Close trade': 'Close the trade', 'Needs wins and losses': 'Winning and losing trades are needed', 'Breaks even at {0}%': 'Break-even point: {0}%',
  'Max drawdown': 'Largest loss from the peak', 'Above 1 makes money': 'A value above 1 means profit', 'What makes and loses money': 'What earns money and what costs money', 'Which hours make and lose money.': 'The hours in which you earn or lose money.',
  'How many minutes your wins and losses stayed open.': 'How many minutes your winning and losing trades were open.', 'Showing the last {0} trades': 'These are the last {0} trades', 'Setup Chart Link': 'Link to the chart',
  'Buy when': 'Buy if', 'Sell when': 'Sell if', 'Close buys when': 'Close purchases if', 'Close sells when': 'Close sales if',
  'Clear Filters': 'Remove the filters', 'Clear all': 'Remove all', 'Clear All': 'Remove all', 'Clear live trades': 'Delete the live trades', 'Confirm Clear?': 'Do you want to delete everything?', 'Clear Image': 'Remove the image',
  'Up colour': 'Colour for rising', 'Down colour': 'Colour for falling', 'Up border': 'Border for rising', 'Down border': 'Border for falling', 'Up wick': 'Wick for rising', 'Down wick': 'Wick for falling',
  'Body, up and down': 'Body, rising and falling', 'Bars, up and down': 'Bars, rising and falling', 'Up arrow': 'Arrow pointing up', 'Down arrow': 'Arrow pointing down', 'Arrow up': 'Arrow pointing up', 'Arrow down': 'Arrow pointing down',
  'Open, high, low and close': 'Opening price, highest price, lowest price and closing price', '{0}. Snaps to the open, high, low and close.': '{0}. It attaches itself to the prices of the candle.',
  'Fees ate the profit': 'The fees were higher than the profit', 'It lost money': 'The strategy lost money', 'Profitable, but a rough ride': 'Profitable, but with large fluctuations',
  'Level numbers': 'Numbers of the levels', 'Level grid lines': 'Horizontal grid lines', 'Upright grid lines': 'Vertical grid lines', 'Trade #': 'Trade number', 'Trade #{0}': 'Trade number {0}', 'Live Chart': 'Real-time chart', 'Live Journal': 'Trade journal',
  'Avg Win Dur': 'Average duration of wins', 'Avg Loss Dur': 'Average duration of losses', 'Avg R': 'Average R', 'Avg win / loss': 'Average win / loss', 'Avg Discipline': 'Average discipline',
  'End Of Day Insight': 'Lesson of the day', 'Market Proof': 'Evidence from the market', 'you did': 'what you did', 'Does it hold up?': 'Is the result reliable?', 'Getting out': 'Closing the trade', 'Getting in and out': 'Opening and closing trades',
  'Won for each $1 lost': 'Profit for each $1 lost', 'Biggest drop': 'Biggest decline', 'Most losses in a row': 'Longest series of losses', 'Random day': 'Any random day', 'Pick a day': 'Choose a day', 'Sure?': 'Are you sure?', 'Still open': 'Still not closed',
  'Price hit the stop, which had moved {0} time': 'The price reached the stop loss, which had been moved once ({0})', 'Price hit the stop, which had moved {0} times': 'The price reached the stop loss, which had been moved {0} times',
  'Stop to entry': 'Move the stop loss to the entry price', 'Follow the best price by': 'Distance to the best price', 'Use for trade': 'Use for a new trade', 'Keep it open': 'Do not close it', 'Close now': 'Close immediately',
  'To front': 'Bring to the front', 'To back': 'Send to the back', 'Kept for new ones': 'Saved for new drawings', 'Use for new ones': 'Use for new drawings', 'Point of control': 'Price with the most volume', 'Chart name': 'Name of the chart',
  'New York session': 'Trading session in New York', 'London session': 'Trading session in London', 'Asian session': 'Trading session in Asia', 'Equity curve': 'Account growth curve', 'Equity Curve': 'Account growth curve', 'Live equity curve': 'Account growth curve of real trades',
  'Open trades ({0})': 'Trades that are not closed yet ({0})', 'Good to know': 'Useful information', 'Main column': 'Middle column', 'On a line': 'On a drawn line', 'Any time': 'At any time', 'Test again': 'Repeat the test', 'Pick one to see it on the chart': 'Choose a trade to see it on the chart',
  'Save buy': 'Save a purchase', 'Save sell': 'Save a sale', 'Draw buy': 'Draw a purchase', 'Draw sell': 'Draw a sale', 'A buy': 'A purchase', 'A sell': 'A sale', 'Buys only': 'Only purchases', 'Sells only': 'Only sales', 'Buys and sells': 'Purchases and sales',
  'Place buy trade': 'Send the buy order', 'Place sell trade': 'Send the sell order', 'Add buy trade': 'Add a purchase', 'Add sell trade': 'Add a sale', 'Watch again': 'Watch it again', 'Best R first': 'Highest R first', 'Worst R first': 'Lowest R first',
};
export const hasOwnSentence = text => text in INSTEAD;
/** Words that mean something else outside trading, and short forms. */
const WORDS = [
  // Not a husband or wife
  [/(?<!currency )(?<!trading )\bpair(s?)\b/g, 'currency pair$1'], [/^Pair(s?)\b/, 'Currency pair$1'],
  // Some languages know only the execution of a person
  [/\bexecution\b/g, 'implementation'], [/\bExecution\b/g, 'Implementation'], [/\bexecutions\b/g, 'orders'], [/\bexecuted\b/g, 'carried out'], [/\bexecutable\b/g, 'possible'], [/\b[Ss]ample trades\b/g, 'example trades'], [/\bsamples\b/g, 'examples'], [/\bsample\b/g, 'example'],
  [/\bJournal\b/g, 'Diary'], [/\bjournal(?=\b(?!ing))/g, 'diary'], [/\bMost traders don't\b/, 'The majority of traders do not'], [/\bbigger wins\b/, 'bigger profits'],
  [/\b(Log|log) (?=a |an |your |it\b|trade)/g, (found, word) => (word === 'Log' ? 'Record ' : 'record ')], [/\blogged\b/g, 'recorded'], [/\blogging\b/g, 'recording'], [/\bwins and losses\b/g, 'winning and losing trades'],
  // Two words could be a thing as well as a command
  [/^(Import|Export|Show|Add|Close|Delete|Select|Choose|Edit|Search|Save|Filter|Sort|Test|Draw|Remove|Rename|Copy|Hide|Compare|Watch|Review|Change|Move|Undo|Lock|Unlock) (?!now|again|less|more|empty|buy|sell|all|past|only|each|every|the\b|a\b|an\b|your\b|my\b|this\b|by\b|in\b|to\b|on\b|from\b|with\b|what\b|up\b)(?=[a-z]+(?: [a-z]+)?$)/, '$1 the '],
  [/\bnecklines?\b/gi, 'base line'], [/^Keys: /, 'Keyboard: '], [/\bbreaks (?:up )?out of\b/g, 'rises out of'], [/\bbreaks down out of\b/g, 'falls out of'], [/\bbreaks out up\b/g, 'rises strongly'], [/\bbreaks out down\b/g, 'falls strongly'],
  [/\b[Hh]it your\b/g, 'reached your'], [/\bPrice (?=\w+s\b|hit|came|reached|never)/g, 'The price '], [/\bprice hit the stop\b/gi, 'price reached the stop loss'],
  [/\bBuy signal\b/g, 'Signal to buy'], [/\bSell signal\b/g, 'Signal to sell'], [/\bbuy trade\b/g, 'purchase'], [/\bsell trade\b/g, 'sale'],
  [/\b(the|your|a|its|no|closer|wider|trailing|fixed|first|own|Trailing|Your|The|No) stop\b(?! (?:loss|counts while))/g, '$1 stop loss'], [/\bstops\b(?! loss)(?= (?:were|are|on|,))/g, 'stop losses'], [/\bat (the|your) entry\b/g, 'at $1 entry price'], [/\bto (the|your) entry\b/g, 'to $1 entry price'],
  [/\bon demo\b/g, 'on the demo account'], [/\blive chart\b/g, 'real-time chart'], [/\bcould fill\b/g, 'could be carried out'], [/\bbe filled\b/g, 'be carried out'], [/\bif it was filled\b/g, 'if it was carried out'],
  [/\bAvg\.?(?= )/g, 'Average'], [/\bavg\b/g, 'average'], [/\bDur\b/g, 'duration'], [/^(?:Minimize|Collapse) (.+)/, 'Close the section: $1'], [/^Expand (.+)/, 'Open the section: $1'], [/Data Collapsed • Click parent to expand/, 'is hidden. Click to show it'], [/Collapsed •/, 'is hidden •'],
  [/^Pick\b/, 'Choose'], [/\bPick (?=a |an |one )/g, 'Choose '], [/\bbreak even\b/gi, 'break-even'], [/\bR-Multiples?\b/gi, 'R multiple'], [/\bPF:/, 'Profit factor:'], [/^WR\b/, 'Win rate'], [/\bWR\b/, 'win rate'],
];

const isVerb = /(?:^|\b(?:to|can|and|or|cannot|then|also|apps can|may|you|not|will|test can|see|before you|it)\s)$/i;

export const plainer = (text, code) => {
  let t = INSTEAD[text] ?? text;
  for (const [from, to] of WORDS) t = t.replace(from, to);
  const word = TRADE_WORD[code];
  if (word && word !== 'trade') {
    // After "the" or "these" it is always a thing, whatever follows
    t = t.replace(/\b((?:the|this|these|those|your|a|an|no|real|one|each|every|any|open|closed|new) )trade(s?)\b/gi, (_, before, s) => before + word + s);
    t = t.replace(/\b(t)rade(s?)\b(?! (?:with|on|it|as|until|from|at|your|through|them)\b)/gi, (found, first, s, at) => {
      const before = t.slice(0, at);
      if (isVerb.test(before) && !s && before) return found;
      return (first === 'T' ? word[0].toUpperCase() : word[0]) + word.slice(1) + s;
    });
  }
  return t.replace(/\b([Aa]) (?=operation)/g, '$1n ');
};

/** In these languages traders say "trading", while the translator speaks of commerce. */
const COMMERCE = {
  es: /\b(?:comercio|negociación)\b/giu, pt: /\b(?:comércio|negociação)(?!\p{L})/giu, it: /\b(?:commercio|negoziazione)\b/giu, fr: /\b(?:commerce|négociation)\b/giu, ca: /\b(?:comerç|negociació)(?!\p{L})/giu, gl: /\b(?:comercio|negociación)\b/giu,
};
const SWAPS = { ja: ['貿易', '取引'], zh: ['贸易', '交易'], 'zh-Hant': ['貿易', '交易'], ko: ['무역', '거래'] };
export const inTradersWords = (translated, code, text) => {
  if (SWAPS[code]) return translated.replaceAll(...SWAPS[code]);
  // A trade is not all of trading
  if (code === 'de' && /\btrades?\b/i.test(text) && !/\btrading\b/i.test(text)) return translated.replace(/\bHandel\b/g, 'Trade').replace(/\bHandels\b/g, 'Trades');
  if (!COMMERCE[code]) return translated;
  return translated.replace(COMMERCE[code], found => (/^\p{Lu}{2}/u.test(found) ? 'TRADING' : /^\p{Lu}/u.test(found) ? 'Trading' : 'trading'))
    .replace(/\bde la trading\b/gi, 'del trading').replace(/\b(da|na) trading\b/gi, (_, w) => `${w[0]}o trading`).replace(/\bla trading\b/gi, code === 'fr' ? 'le trading' : code === 'it' ? 'il trading' : 'el trading').replace(/\ba trading\b/gi, code === 'pt' ? 'o trading' : 'a trading');
};
