// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { LANGUAGES, fileOf } from './languages';
import { setDictionary, tr } from './translate';

const read = (file: string): string[] => JSON.parse(readFileSync(`src/i18n/${file}.json`, 'utf8'));
const use = (words: Record<string, string>, code = 'de', rightToLeft = false) => setDictionary(Object.keys(words), Object.values(words), code, rightToLeft);

afterEach(() => { setDictionary(null); document.body.innerHTML = ''; });

describe('tr', () => {
  it('leaves everything alone in English', () => expect(tr('Close trade')).toBe('Close trade'));

  it('fills the holes of a sentence and translates what is in them', () => {
    use({ '{0} hit your {1}': '{0} hat dein {1} erreicht', 'stop loss': 'Stop-Loss' });
    expect(tr('BTC/USD hit your stop loss')).toBe('BTC/USD hat dein Stop-Loss erreicht');
  });
  it('can move a hole to another place', () => {
    use({ 'Trade {0} of {1}': '{1} Trades, Nummer {0}' });
    expect(tr('Trade 3 of 9')).toBe('9 Trades, Nummer 3');
  });
  it('keeps the spaces around a text', () => {
    use({ Entry: 'Einstieg' });
    expect(tr(' Entry ')).toBe(' Einstieg ');
  });
  it('finds other capitals, months with a year, and sentences in a row', () => {
    use({ 'Win rate': 'Trefferquote', June: 'Juni', 'It works.': 'Es geht.', 'Try again.': 'Nochmal.' });
    expect(tr('WIN RATE')).toBe('TREFFERQUOTE');
    expect(tr('June 2026')).toBe('Juni 2026');
    expect(tr('It works. Try again.')).toBe('Es geht. Nochmal.');
  });
  it('finds a sentence with a hole that starts with another capital', () => {
    use({ 'stop trails by {0}%': 'Stop folgt mit {0}%' });
    expect(tr('Stop trails by 2%')).toBe('Stop folgt mit 2%');
  });
  it('does not half translate a sentence it does not know', () => {
    use({ '{0} and {1}': '{0} und {1}' });
    const text = 'I waited for the candle to close first and then bought it back';
    expect(tr(text)).toBe(text);
  });
  it('keeps the sign before a number where text runs from right to left', () => {
    use({}, 'ar', true);
    expect(tr('+1.5R')).toBe('\u200E+1.5R');
  });
});

describe('screens', () => {
  it('translates texts, attributes and sentences with elements in them', () => {
    use({ 'Press {0} to go': 'Zum Start {0} tippen', Buy: 'Kaufen', Close: 'Schließen' });
    const { container } = render(<div title="Close">Press <b>Buy</b> to go</div>);
    expect(container.innerHTML).toBe('<div title="Schließen">Zum Start <b>Kaufen</b> tippen</div>');
  });
  it('leaves what the trader wrote', () => {
    use({ Buy: 'Kaufen' });
    render(<p translate="no">Buy</p>);
    expect(screen.getByText('Buy')).toBeTruthy();
  });
  it('gives the app the English value of an option', () => {
    use({ Buy: 'Kaufen' });
    const { container } = render(<select><option>Buy</option></select>);
    expect(container.querySelector('option')).toMatchObject({ value: 'Buy', text: 'Kaufen' });
  });
  it('keeps an input in place while the text around it changes', () => {
    use({ 'Risk {0} now': '{0} riskieren', 'Risk {0}': 'Risiko {0}' });
    const Form = () => { const [v, setV] = useState(''); return <label>Risk <input value={v} onChange={e => setV(e.target.value)} />{v && ' now'}</label>; };
    const { container } = render(<Form />);
    const input = container.querySelector('input')!;
    fireEvent.change(input, { target: { value: '2' } });
    expect(container.textContent).toBe(' riskieren');
    expect(container.querySelector('input')).toBe(input);
  });
});

describe('the languages', () => {
  const texts = read('texts');
  const holes = (text: string) => (text.match(/\{\d+\}/g) ?? []).sort().join();

  it('have a file each', () => {
    const files = readdirSync('src/i18n/langs').map(f => f.replace('.json', '')).sort();
    expect(files).toEqual([...new Set(LANGUAGES.filter(l => l.code !== 'en').map(l => fileOf(l.code)))].sort());
  });
  it('have a line for each text, with the same holes', () => {
    for (const file of readdirSync('src/i18n/langs')) {
      const list = read(`langs/${file.replace('.json', '')}`);
      expect(list.length, file).toBe(texts.length);
      expect(list.filter((t, i) => t && holes(t) !== holes(texts[i])), file).toEqual([]);
    }
  });
});
