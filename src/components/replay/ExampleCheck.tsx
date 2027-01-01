import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, Minus, Plus, X } from 'lucide-react';
import { loadIndicator } from 'lightweight-charts-indicators/loader';
import { applySuggestion, compareExamples, Comparison, Example, RuleCheck, Suggestion, withoutRule, withStopLine } from '../../replay/examples';
import { findMarket, findTimeframe } from '../../replay/markets';
import { loadBefore, PriceError } from '../../replay/prices';
import { drawnChart, readCharts } from '../../replay/savedCharts';
import { Recipe } from '../../replay/recipe';
import { StrategySetup } from '../../replay/strategy';

type Prices = Awaited<ReturnType<typeof loadBefore>>;
/** The prices of each example, as every change of a rule compares them again */
const loaded = new Map<string, Promise<Prices>>();
const pricesOf = async (example: Example) => {
  const timeframe = findTimeframe(example.timeframeId);
  let prices = loaded.get(example.id);
  if (!prices) {
    prices = loadBefore(findMarket(example.marketId), timeframe, Math.min(example.exit.time, example.position.openedAt + 300 * timeframe.seconds));
    loaded.set(example.id, prices);
    prices.catch(() => loaded.delete(example.id));
  }
  return { candles: await prices, seconds: timeframe.seconds };
};

interface ExampleCheckProps {
  examples: Example[];
  /** The tested indicator with its rules, and the user's own ones, which the chart can have had on */
  recipe: Recipe;
  recipes: Recipe[];
  setup: StrategySetup;
  onShowMore: () => void;
  onChange: (recipe: Recipe | null, change: Partial<StrategySetup>) => void;
}

const share = (part: number) => (part < 0.01 ? 'under 1%' : `${Math.round(part * 100)}%`);
const Mark: React.FC<{ tone: 'good' | 'mixed' | 'bad' }> = ({ tone }) => <i className={`check-mark is-${tone}`}>{tone === 'good' ? <Check className="w-3 h-3" /> : tone === 'bad' ? <X className="w-3 h-3" /> : <Minus className="w-3 h-3" />}</i>;

/** What the example trades did against what the rules say, with a button for each difference. */
export const ExampleCheck: React.FC<ExampleCheckProps> = ({ examples, recipe, recipes, setup, onShowMore, onChange }) => {
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let isStale = false;
    compareExamples(examples, recipe, setup, recipes, pricesOf, loadIndicator, id => drawnChart(readCharts(), id, setup.chartId)?.drawings ?? []).then(next => { if (!isStale) { setComparison(next); setError(''); } }).catch(e => {
      if (isStale) return;
      if (!(e instanceof PriceError)) console.error('The example trades could not be compared', e);
      setError(e instanceof PriceError ? e.message : 'Your trades could not be compared with these rules.');
    });
    return () => { isStale = true; };
  }, [examples, recipe, setup, recipes]);

  const takeOver = (suggestion: Suggestion, isExit: boolean) => {
    if (!comparison) return;
    const next = applySuggestion(comparison, recipe, setup.exits, suggestion, isExit);
    onChange(next.recipe, { exits: next.exits });
  };
  const takeAway = (check: RuleCheck) => onChange(null, { signals: withoutRule(recipe, check) });

  return (
    <section className="panel" aria-label="Your trades against your rules">
      <div className="example-check">
        <header className="flex flex-wrap items-center gap-3">
          <div className="mr-auto">
            <h3 className="text-base font-semibold text-zinc-100">Your trades against your rules</h3>
            <p className="text-xs text-zinc-500">From the {examples.length} trades you showed</p>
          </div>
          <button type="button" onClick={onShowMore} className="replay-button"><Plus className="w-4 h-4" /> Show more trades</button>
        </header>
        {error && <p role="alert" className="text-[13px] text-rose-400">{error}</p>}
        {!comparison && !error && <p className="text-[13px] text-zinc-500">Comparing…</p>}
        {comparison && comparison.count > 0 && (
          <>
            <p className={`check-verdict is-${comparison.taken === comparison.count ? 'good' : comparison.taken > 0 ? 'mixed' : 'bad'}`}>
              <strong>{comparison.taken === comparison.count ? 'The test would open every one of your trades.' : comparison.taken === 0 ? 'The test would open none of your trades.' : `The test would open ${comparison.taken} of your ${comparison.count} trades.`}</strong>
              {comparison.taken < comparison.count && ' What you do on the chart differs from what is written. The differences are below.'}
            </p>

            <div>
              <h4>Your written rules</h4>
              <ul>
                {comparison.rules.map(check => {
                  const isOnly = recipe.signals[check.side].length < 2;
                  return (
                    <li key={`${check.side}${check.index}`}>
                      <Mark tone={check.hits === check.of ? 'good' : check.hits === 0 ? 'bad' : 'mixed'} />
                      <span><b>{check.side === 'buy' ? 'Buy' : 'Sell'}:</b> {check.text}<small>True in {check.hits} of {check.of}</small></span>
                      {check.hits < check.of && !isOnly && <button type="button" onClick={() => takeAway(check)} className="replay-button">Remove</button>}
                    </li>
                  );
                })}
                {comparison.rules.length === 0 && <li><Mark tone="bad" /><span>There is no rule for the side you traded.</span></li>}
              </ul>
            </div>

            <Suggestions title="Also true each time you got in" list={comparison.entries} onAdd={s => takeOver(s, false)} />

            <div>
              <h4>Getting out</h4>
              <ul>
                {comparison.settings.map(s => (
                  <li key={s.name}>
                    <Mark tone={s.isSame ? 'good' : s.change ? 'mixed' : 'bad'} />
                    <span>
                      <b>{s.name}:</b> {s.isSame ? s.shown : <><span className="text-zinc-500">{s.written}</span> <ArrowRight className="inline w-3 h-3" aria-label="you did" /> {s.shown}</>}
                      <small>{s.isSame ? 'As written' : 'Written, then what you did'}{s.note ? `. ${s.note}` : ''}</small>
                    </span>
                    {s.change && <button type="button" onClick={() => onChange(s.change!.stopRef ? withStopLine(comparison, recipe, s.change!.stopRef) : null, s.change!)} className="replay-button">Use mine</button>}
                  </li>
                ))}
              </ul>
            </div>

            <Suggestions title="True each time you closed by hand" list={comparison.exits} onAdd={s => takeOver(s, true)} />
          </>
        )}
        {comparison?.notes.map(note => <p key={note} className="text-xs text-zinc-500">{note}</p>)}
        {comparison && comparison.count > 0 && comparison.count < 10 && <p className="text-xs text-zinc-500">{comparison.count} trades can agree by chance. Only add what you really look at.</p>}
      </div>
    </section>
  );
};

const Suggestions: React.FC<{ title: string; list: Suggestion[]; onAdd: (suggestion: Suggestion) => void }> = ({ title, list, onAdd }) => list.length > 0 && (
  <div>
    <h4>{title}</h4>
    <ul>
      {list.map(s => (
        <li key={s.text}>
          <span>{s.text}<small>{s.isUnused ? 'On your chart, but in no rule. ' : ''}True on {share(s.usual)} of all candles</small></span>
          <button type="button" onClick={() => onAdd(s)} className="replay-button"><Plus className="w-4 h-4" /> Add rule</button>
        </li>
      ))}
    </ul>
  </div>
);
