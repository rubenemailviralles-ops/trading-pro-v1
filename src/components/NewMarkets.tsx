import React, { useState } from 'react';
import { openMarket } from '../alerts/openMarket';
import { useMarketFinder } from '../markets/finder';
import { CATEGORIES, Market } from '../replay/markets';
import { showToast } from '../toasts';
import { MarketDialog } from './replay/MarketPicker';

const NAMED = 4;

/** What was found, in a line: "FOO/USD, BAR/USD (meme coins), ACME (stocks) and 3 more". */
export const describeNew = (markets: Market[]): string => {
  const named = markets.slice(0, NAMED);
  const parts = CATEGORIES.map(c => ({ name: c.name.toLowerCase(), pairs: named.filter(m => m.category === c.id).map(m => m.pair) })).filter(p => p.pairs.length > 0)
    .map(p => `${p.pairs.join(', ')} (${p.name})`);
  return `${parts.join(', ')}${markets.length > NAMED ? ` and ${markets.length - NAMED} more` : ''}`;
};

/** Looks for new listings in the background and tells the user about each once. */
export const NewMarkets: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  useMarketFinder(markets => showToast({
    id: 'new-markets', title: markets.length === 1 ? 'A new market to chart' : `${markets.length} new markets to chart`, text: describeNew(markets), button: 'Show', onPress: () => setIsOpen(true),
  }));
  return isOpen ? <MarketDialog market={null} title="New markets" startsAt="new" onPick={openMarket} onClose={() => setIsOpen(false)} /> : null;
};
