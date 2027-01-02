// Lists every English text the app can show, as it is looked up by src/i18n: node scripts/extract-texts.mjs
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = path.resolve(import.meta.dirname, '..');
/** Attributes whose text a person reads or hears. */
const SHOWN = new Set(['title', 'placeholder', 'aria-label', 'alt', 'aria-valuetext', 'aria-description', 'label', 'text', 'name', 'hint', 'note']);
const MOST_VARIANTS = 12;

const files = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(f => {
  const full = path.join(dir, f.name);
  if (f.isDirectory()) return f.name === 'i18n' ? [] : files(full);
  return /\.tsx?$/.test(f.name) && !/\.test\.tsx?$|\.d\.ts$|^fake|^translations/.test(f.name) ? [full] : [];
});

/** Names that are the same in every language. */
const BRANDS = new Set(`Bitcoin|Ethereum|Solana|Dogecoin|Cardano|Tron|Chainlink|Litecoin|Bitcoin Cash|Avalanche|Polkadot|Sui|Near|Stellar|Hedera|Uniswap|Aave|Zcash|Hyperliquid|Bittensor|Cosmos|Arbitrum|Ethena|Ondo|Worldcoin|Pepe|Shiba Inu|Official Trump|Apple|Nvidia|Tesla|Microsoft|Amazon|Google|Meta|Netflix|Palantir|Coinbase|SpaceX|Broadcom|Intel|Oracle|Robinhood|Alibaba|Eli Lilly|GameStop|Nasdaq 100|Dow Jones 30|Binance|Bybit|OKX|Gate|OANDA|MetaTrader|MetaTrader 4|MetaTrader 5|Twelve Data|Binance (binance.com)|Gate (gate.com)|Bybit Global (bybit.com)|Bybit EU (bybit.eu)|OKX (okx.com)|Binance (CC BY-NC-SA 4.0)|Binance Vision (CC BY-NC-SA 4.0)|SessionSettlePnL|MovePosition|ForwardSplitSettle|ReverseSplitSettle|Bearer {0}|HTTP {0}|UTC|{0} UTC|{0} to {1} UTC|RSI|MACD|EMA|Gartley|Camarilla {0}|Heikin Ashi|Supertrend|powered by sassquatch|© 2026 Craft Trading Co.|PRO TRADING JOURNAL|English|{0}px|HH:MM|TZ:|TX #|{0}R|Alt T|Alt H|Alt J|Alt V|Alt C|Alt F|Alt R|HIGH VOL|https://www.tradingview.com/|Key Checklist for Trades|Interactive Brokers|Alpaca|Tradier|Trading 212|TopstepX|Bitget|KuCoin|MEXC|BloFin|Kraken|cTrader|NinjaTrader|Tradovate|TradingView|Charles Schwab|Fidelity|Webull|Zerodha|Coinbase`.split('|'));
/** Files that hold what the app reads (prices, sheets and sentences in English), not what it shows. */
const NOT_SHOWN = /(?:named|reviewWriter|questionWriter|describe|ideas|spelling)\.ts$/;
/** These are full of words of programming languages. Only their sentences are for a person. */
const READS_CODE = /^src[\\/]code[\\/]/;
const CSS = /(?:^|\s)(?:-?(?:[a-z@[\]>&*=-]+:)*(?:text|bg|border|rounded|flex|grid|w|h|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|font|shadow|hover|sm|md|lg|xl|is|z|top|left|right|bottom|min|max|items|justify|opacity|transition|animate|stroke|fill|col|row|space|inset|overflow|whitespace|tracking|leading|ring|size|shrink|cursor|divide)-[\w[(]|replay-|live-field|#[0-9a-f]{3,8}\b|\S*\d+(?:px|rem|ms)\b)/;
/** Whether a text in the code, rather than in a screen, looks like something written for a person. */
const isProse = text => !CSS.test(text) && !/^(?:https?:|wss?:|[./#@]|\{0\}?[/.&?=])|^[\w.-]+\/[\w.-]+$|[\\=<>]|^\w+(?:[_-]\w+)+$|^[a-z]+[A-Z]\w*$|[&?]\w+=|;$|sans-serif|^https?:|^ProTradingJournal_|^M\d/.test(text)
  && (/^\p{Lu}\p{Ll}/u.test(text) || /\p{L}{2,} |\s\p{L}{2,}/u.test(text));
const isLogic = node => {
  const p = node.parent;
  return ts.isBinaryExpression(p) && /^[=!]==?$/.test(p.operatorToken.getText()) || ts.isCaseClause(p) || (ts.isPropertyAssignment(p) || ts.isPropertySignature(p)) && p.name === node
    || ts.isElementAccessExpression(p) || ts.isCallExpression(p) && /^(?:console\.|import|localStorage|readData|readSetting|saveSetting|saveData|document\.|window\.(?!alert)|matchMedia|new )|\.(?:includes|startsWith|endsWith|indexOf|split|join|replace|has|get|getItem|setItem|test|append|getContext|addEventListener)$/.test(p.expression.getText());
};

const clean = text => text.replace(/\s+/g, ' ');
const hasWord = text => /\p{L}{2,}/u.test(text.replace(/\{\d+\}/g, ''));
const cross = (list, next) => list.flatMap(a => next.map(b => a + b)).slice(0, MOST_VARIANTS);

/** The texts an expression can give, with a hole where it isn't known. */
const variants = node => {
  while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) node = node.expression;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isTemplateExpression(node)) {
    return node.templateSpans.reduce((list, s) => cross(cross(list, variants(s.expression)), [s.literal.text]), [node.head.text]);
  }
  if (ts.isConditionalExpression(node)) return [...new Set([...variants(node.whenTrue), ...variants(node.whenFalse)])];
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.PlusToken) {
      const [l, r] = [variants(node.left), variants(node.right)];
      if ([...l, ...r].some(v => v !== '\0')) return cross(l, r);
    }
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) return ['', ...variants(node.right)];
    if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) return [...new Set(['\0', ...variants(node.right)])];
  }
  return ['\0'];
};
const number = text => { let n = 0; return text.replace(/\0+/g, () => `{${n++}}`); };

const jsxText = raw => {
  // The same rules as JSX: lines are trimmed and joined by a space
  const lines = raw.split(/\r?\n/);
  return lines.map((l, i) => (i ? l.replace(/^[ \t]+/, '') : l)).map((l, i) => (i < lines.length - 1 ? l.replace(/[ \t]+$/, '') : l)).filter(Boolean).join(' ');
};
const ENT = { '&apos;': "'", '&quot;': '"', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&ge;': '≥', '&le;': '≤', '&nbsp;': '\u00a0', '&middot;': '·', '&rsquo;': '’', '&bull;': '•', '&rarr;': '→', '&times;': '×' };
const decode = t => t.replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&\w+;/g, e => ENT[e] ?? e);

export const extract = () => {
  const found = new Map(); // text -> { file, kind }
  const add = (text, file, kind) => {
    // An icon at the start or the end is not part of the sentence
    text = number(clean(text).replace(/^[\s\x01]+|[\s\x01]+$/g, '').replace(/\x01/g, '\0')).trim();
    if (BRANDS.has(text) || /©/.test(text)) return;
    if (kind === 'code' && !isProse(text)) return;
    if (READS_CODE.test(file) && (!/\p{Ll} \p{L}/u.test(text) || text.length > 400)) return;
    if (READS_CODE.test(file) && !/(?:part|recipeOf)\.ts$/.test(file) && !/(?:[.!?]|expected)$/.test(text)) return;
    if (!hasWord(text) || found.has(text) && kind !== 'jsx') return;
    found.set(text, { file, kind });
  };
  for (const file of files(path.join(ROOT, 'src'))) {
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const name = path.relative(ROOT, file);
    const visit = node => {
      if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
        let run = [''];
        const end = () => { run.forEach(t => add(t, name, 'jsx')); run = ['']; };
        for (const child of node.children) {
          if (ts.isJsxText(child)) { const t = decode(jsxText(child.text)); if (t) run = cross(run, [t]); }
          else if (ts.isJsxExpression(child)) { if (child.expression) run = cross(run, variants(child.expression)); }
          else if (node.children.some(c => ts.isJsxText(c) && hasWord(c.text))) run = cross(run, [ts.isJsxElement(child) ? '\0' : '\x01']);
          else end();
        }
        end();
      }
      if (ts.isJsxAttribute(node) && node.initializer) {
        const value = ts.isStringLiteral(node.initializer) ? node.initializer : node.initializer.expression;
        if (SHOWN.has(node.name.getText()) && value) variants(value).forEach(t => add(t, name, 'attr'));
        else if (value && !/className|^(id|key|d|type|viewBox|style|href|htmlFor|role|fill|stroke|src)$/.test(node.name.getText())) variants(value).forEach(t => add(t, name, 'code'));
        if (ts.isStringLiteral(node.initializer) || /className|^(id|key|d|type|viewBox|style|href)$/.test(node.name.getText())) return;
      }
      if (ts.isImportDeclaration(node) || ts.isTypeNode(node) || ts.isExportDeclaration(node)) return;
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) {
        const p = node.parent;
        const isPart = ts.isTemplateSpan(p) && !ts.isConditionalExpression(p);
        if (!ts.isJsxAttribute(p) && !isPart && !isLogic(node) && !NOT_SHOWN.test(file)) variants(node).forEach(t => add(t, name, 'code'));
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']) for (const t of [`${day}s`, day.slice(0, 3)]) add(t, 'src/components/RMultipleHeatmap.tsx', 'jsx');
  return found;
};

if (process.argv[1] === import.meta.filename) {
  for (const [text, { file, kind }] of extract()) console.log([kind, file, JSON.stringify(text)].join('\t'));
}
