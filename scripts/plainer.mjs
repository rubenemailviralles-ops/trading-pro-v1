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
  // Prop firms, breaks and earned risk
  "Prop firm mode": "Funded accounts",
  "Prop firm": "Funded account",
  "My prop account": "My funded account",
  "No prop firm account": "No funded account",
  "Prop account": "Funded account",
  "Earned risk": "Risk that is earned",
  "Risk guards": "Protection against risk",
  "left today": "still available today",
  "left in total": "still available in total",
  "The best day rule": "The rule for the best day",
  "The balance": "The account balance",
  "Balance on that day": "Account balance on that day",
  "Enter a daily or a total loss limit, so there is something to stay within.": "Enter a daily loss limit or a total loss limit.",
  "Reaching a limit can end the account, so stop before it.": "The account can be closed when you reach a limit, so stop earlier.",
  "Stop new trades early": "Block new trades before the limit",
  "Already started, or paid out?": "Has the account already started, or was there a payout?",
  "Count trades closed from": "Count trades that were closed since",
  "Best day is a share of": "The best day is measured against",
  "Best day at most": "Maximum share of the best day",
  "Add all {0} trade that is in no account": "Add the {0} trade without an account",
  "Add all {0} trades that are in no account": "Add all {0} trades without an account",
  "{0} on {1} counts for {2}": "{0} of {1} is counted for {2}",
  "Open trades at their stops": "Open trades at their stop loss",
  "You met the target and every rule. Check it at your firm before you trade on.": "You reached the target and followed every rule. Check this with your company before you continue trading.",
  "The daily limit was reached on {0}. Most firms end an account for that.": "The daily limit was reached on {0}. Most companies close an account because of that.",
  "New trades count for this account. The app counts closed trades, and open ones as if they hit their stops. Your firm also counts swaps, commissions and the open result, so its own numbers decide.": "New trades are counted for this account. The app counts closed trades, and it counts open trades as if they reached their stop loss. Your company also counts swaps, commissions and the open result, so the numbers of your company decide.",
  "{0}The app counts closed trades, and open ones as if they hit their stops. Your firm also counts swaps, commissions and the open result, so its own numbers decide.": "{0}The app counts closed trades, and it counts open trades as if they reached their stop loss. Your company also counts swaps, commissions and the open result, so the numbers of your company decide.",
  "New trades count for this account.": "New trades are counted for this account.",
  "New trades do not count for this account. {0}.": "New trades are not counted for this account. {0}.",
  "Keep it": "Do not delete it",
  "Counts for": "Is counted for",
  "Your break{0}": "The length of your break{0}",
  "A trade this soon after a loss gets the suggestion.": "You see the suggestion if you trade within this time after a loss.",
  "Your {0} trades opened within {1} minutes of a loss made {2}, with {3}% won.": "You opened {0} trades within {1} minutes after a loss. Their result is {2}, and {3}% of them were winners.",
  "Fewer than 5 of your trades were opened within {0} minutes of a loss, so there is nothing to learn from them yet.": "You opened fewer than 5 trades within {0} minutes after a loss, so they do not tell you anything yet.",
  "Start a break now": "Begin a break now",
  "End the break now": "Finish the break now",
  "Break for {0} min": "Pause for {0} min",
  "Together they must make a profit.": "All of them together must make a profit.",
  "{0}% is the most at small size now.": "The maximum at small size is now {0}%.",
  "It goes up once they make a profit.": "The level rises when these trades make a profit.",
  "It starts again": "The count begins again",
  "It goes down": "The level decreases",
  "the worst in its test": "the worst result in its test",
  "On demo, the app sends no real orders for that system. At small size, it refuses a bigger risk. Changing a level by hand starts its count again. Trades you only log in the journal count too.": "On the demo level, the app sends no real orders for that system. At small size, it refuses a bigger risk. If you change a level yourself, the count begins again. Trades that you only record in the diary are counted too.",
  "You just had a loss": "You have just lost a trade",
  "{0} closed at a loss less than a minute ago.": "{0} was closed with a loss less than a minute ago.",
  "{0} closed at a loss {1} minute ago.": "{0} was closed with a loss {1} minute ago.",
  "{0} closed at a loss {1} minutes ago.": "{0} was closed with a loss {1} minutes ago.",
  "{0} closed at {1} less than a minute ago.": "{0} was closed with a result of {1} less than a minute ago.",
  "{0} closed at {1} {2} minute ago.": "{0} was closed with a result of {1}, {2} minute ago.",
  "{0} closed at {1} {2} minutes ago.": "{0} was closed with a result of {1}, {2} minutes ago.",
  "This trade risks {0}%, and you usually risk {1}%.": "The risk of this trade is {0}%, and your usual risk is {1}%.",
  "{0} is on demo. {1} of {2} trades done, {3}.": "{0} is on the demo level. Completed trades: {1} of {2}. Result: {3}.",
  "{0} is at small size, {1}% a trade. {2} of {3} trades done, {4}.": "{0} is at small size, {1}% per trade. Completed trades: {2} of {3}. Result: {4}.",
  "{0} of {1} trades, {2}.": "Trades: {0} of {1}. Result: {2}.",
  "{0} trades at full size, {1}.": "Trades at full size: {0}. Result: {1}.",
  "{0} of {1} trades, {2}. It goes up once they make a profit.": "Trades: {0} of {1}. Result: {2}. The level rises when these trades make a profit.",
  "{0} reached its total loss limit, so it takes no new trades.": "{0} has reached its total loss limit. New trades are not possible.",
  "{0} lost {1} today, and you chose to stop at {2}% of its {3} daily limit.": "The account {0} lost {1} today. You chose to stop at {2}% of its daily limit of {3}.",
  "{0} has {1} left before its total loss limit, and you chose to stop at {2}% of it.": "The account {0} can still lose {1} before its total loss limit. You chose to stop at {2}% of this limit.",
  "No new trades today": "New trades are not allowed today",
  "No new trades in this account": "New trades are not allowed in this account",
  "{0} New broker trades open again at {1}, when the firm's next day begins.": "{0} You can send new trades again at {1}, when the next day of the company begins.",
  "New broker trades open again at {0}, when the firm's next day begins.": "You can send new trades again at {0}, when the next day of the company begins.",
  "{0} Only log a trade here that you already made.": "{0} Only record trades here that you have already made.",
  "You are on a break until {0}.": "Your break lasts until {0}.",
  "On a break until {0}": "Break until {0}",
  "You are on a break until {0}. Only log a trade here that you already made.": "Your break lasts until {0}. Only record trades here that you have already made.",
  "{0} has not earned real money yet. It has {1} of {2} demo trades.": "{0} may not trade with real money yet. Demo trades so far: {1} of {2}.",
  "{0} is at small size, so it may risk up to {1}%.": "{0} is at small size. Its maximum risk is {1}%.",
  "Too big for now": "Too much risk for now",
  "Too big for the room left": "More risk than is still allowed",
  "This trade can lose {0}, and {1} has {2} left before you stop at {3}% of its limits, with your open trades counted at their stops.": "This trade can lose {0}. The account {1} can still lose {2} before you stop at {3}% of its limits. Your open trades are counted at their stop loss.",
  "This trade can lose {0}, and {1} has {2} left before you stop at {3}% of its limits.": "This trade can lose {0}. The account {1} can still lose {2} before you stop at {3}% of its limits.",
  "You opened {0} within {1} minutes of a loss. Take a {2}-minute break?": "You opened {0} within {1} minutes after a loss. Do you want to take a break of {2} minutes?",
  "That was quick after a loss": "You traded very soon after a loss",
  "{0} trades at full size, {1}. Worst fall {2}R. It starts again past {3}R, the worst in its test.": "Trades at full size: {0}. Result: {1}. Worst decline: {2}R. The count begins again after a decline of more than {3}R. That is the worst decline in its test.",
  "{0} trades at full size, {1}. Worst fall {2}R. It starts again past {3}R, the worst in its test. It went down a level on {4}.": "Trades at full size: {0}. Result: {1}. Worst decline: {2}R. The count begins again after a decline of more than {3}R. That is the worst decline in its test. The level was lowered on {4}.",
  "{0} trades at full size, {1}. Worst fall {2}R. It starts again past {3}R, as it has no test of 20 trades yet.": "Trades at full size: {0}. Result: {1}. Worst decline: {2}R. The count begins again after a decline of more than {3}R. It does not have a test of 20 trades yet.",
  "{0} trades at full size, {1}. Worst fall {2}R. It starts again past {3}R, as it has no test of 20 trades yet. It went down a level on {4}.": "Trades at full size: {0}. Result: {1}. Worst decline: {2}R. The count begins again after a decline of more than {3}R. It does not have a test of 20 trades yet. The level was lowered on {4}.",
  "{0} trades at full size, {1}. Worst fall {2}R. It goes down past {3}R, the worst in its test.": "Trades at full size: {0}. Result: {1}. Worst decline: {2}R. The level decreases after a decline of more than {3}R. That is the worst decline in its test.",
  "{0} trades at full size, {1}. Worst fall {2}R. It goes down past {3}R, the worst in its test. It went down a level on {4}.": "Trades at full size: {0}. Result: {1}. Worst decline: {2}R. The level decreases after a decline of more than {3}R. That is the worst decline in its test. The level was lowered on {4}.",
  "{0} trades at full size, {1}. Worst fall {2}R. It goes down past {3}R, as it has no test of 20 trades yet.": "Trades at full size: {0}. Result: {1}. Worst decline: {2}R. The level decreases after a decline of more than {3}R. It does not have a test of 20 trades yet.",
  "{0} trades at full size, {1}. Worst fall {2}R. It goes down past {3}R, as it has no test of 20 trades yet. It went down a level on {4}.": "Trades at full size: {0}. Result: {1}. Worst decline: {2}R. The level decreases after a decline of more than {3}R. It does not have a test of 20 trades yet. The level was lowered on {4}.",
  "{0} of {1} trades, {2}. It goes up once they make a profit. Worst fall {3}R. It starts again past {4}R, the worst in its test.": "Trades: {0} of {1}. Result: {2}. The level rises when these trades make a profit. Worst decline: {3}R. The count begins again after a decline of more than {4}R. That is the worst decline in its test.",
  "{0} of {1} trades, {2}. It goes up once they make a profit. Worst fall {3}R. It starts again past {4}R, the worst in its test. It went down a level on {5}.": "Trades: {0} of {1}. Result: {2}. The level rises when these trades make a profit. Worst decline: {3}R. The count begins again after a decline of more than {4}R. That is the worst decline in its test. The level was lowered on {5}.",
  "{0} of {1} trades, {2}. It goes up once they make a profit. Worst fall {3}R. It starts again past {4}R, as it has no test of 20 trades yet.": "Trades: {0} of {1}. Result: {2}. The level rises when these trades make a profit. Worst decline: {3}R. The count begins again after a decline of more than {4}R. It does not have a test of 20 trades yet.",
  "{0} of {1} trades, {2}. It goes up once they make a profit. Worst fall {3}R. It starts again past {4}R, as it has no test of 20 trades yet. It went down a level on {5}.": "Trades: {0} of {1}. Result: {2}. The level rises when these trades make a profit. Worst decline: {3}R. The count begins again after a decline of more than {4}R. It does not have a test of 20 trades yet. The level was lowered on {5}.",
  "It went down a level on {0}.": "The level was lowered on {0}.",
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
