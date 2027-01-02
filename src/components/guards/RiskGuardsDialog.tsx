import React, { useMemo, useState } from 'react';
import { hurriedScore } from '../../guards/coolDown';
import { Level, LEVELS, saveGuard, startBreak, useGuardSettings } from '../../guards/settings';
import { RiskGuards } from '../../guards/useRiskGuards';
import { localeOr } from '../../i18n';
import { LiveTrade, TradingSystem } from '../../types';
import { ReplayDialog } from '../replay/IndicatorPicker';
import { NumberField, Toggle } from '../replay/IndicatorSettings';
import { signedR } from '../shell/Today';
import type { GuardTab } from './GuardSettings';

const TABS: [GuardTab, string][] = [['prop', 'Prop firm'], ['coolDown', 'Cool-down'], ['earned', 'Earned risk']];
const LEVEL_NAMES: Record<Level, string> = { demo: 'Demo', small: 'Small', full: 'Full' };

const Switch: React.FC<{ label: string; text: string; checked: boolean; onChange: (isOn: boolean) => void }> = ({ label, text, checked, onChange }) => (
  <div className="flex items-start justify-between gap-4">
    <span><b className="block text-[13px] font-semibold text-zinc-100">{label}</b><span className="block text-xs leading-relaxed text-zinc-500">{text}</span></span>
    <Toggle label={label} checked={checked} onChange={onChange} />
  </div>
);

const CoolDownSetup: React.FC<{ trades: LiveTrade[] }> = ({ trades }) => {
  const { coolDown: { isOn, minutes } } = useGuardSettings();
  const score = useMemo(() => hurriedScore(trades, minutes), [trades, minutes]);
  return (
    <div className="space-y-4">
      <Switch label="Suggest a break" text="When you are about to trade soon after a loss, or with more risk than usual." checked={isOn} onChange={next => saveGuard('coolDown', { isOn: next })} />
      {isOn && <>
        <label className="guard-line"><span>Your break<small>A trade this soon after a loss gets the suggestion.</small></span>
          <span className="guard-number"><NumberField label="Minutes of your break" className="maker-number" value={minutes} min={1} max={1440} isWhole onChange={next => saveGuard('coolDown', { minutes: next })} />minutes</span>
        </label>
        <p className="text-[13px] leading-relaxed text-zinc-300">{score
          ? <>Your {score.trades} trades opened within {minutes} minutes of a loss made <b className={score.totalR < 0 ? 'text-rose-400' : 'text-emerald-400'}>{signedR(score.totalR)}</b>, with {Math.round(score.winRate)}% won.</>
          : `Fewer than 5 of your trades were opened within ${minutes} minutes of a loss, so there is nothing to learn from them yet.`}</p>
        <p className="text-xs leading-relaxed text-zinc-500">The suggestion never stops a trade. Once you start a break, the app sends no new trades to your broker until it ends, and you can end it early.</p>
        <button type="button" onClick={() => startBreak(minutes)} className="replay-button">Start a break now</button>
      </>}
    </div>
  );
};

const EarnedSetup: React.FC<{ guards: RiskGuards; systems: TradingSystem[] }> = ({ guards, systems }) => {
  const { earned } = useGuardSettings();
  const setLevel = (id: string, level: Level) => saveGuard('earned', { starts: { ...earned.starts, [id]: { level, at: Date.now() } } });
  return (
    <div className="space-y-4">
      <Switch label="Let systems earn their size" text="A new system starts on demo, then trades small, then at full size. It goes down a level when its losses get worse than in its test." checked={earned.isOn} onChange={isOn => saveGuard('earned', { isOn })} />
      {earned.isOn && <>
        <div className="guard-lines">
          <label className="guard-line"><span>Trades to go up a level<small>Together they must make a profit.</small></span><NumberField label="Trades to go up a level" className="maker-number" value={earned.trades} min={5} max={500} isWhole onChange={trades => saveGuard('earned', { trades })} /></label>
          <label className="guard-line"><span>Small size<small>{guards.smallRisk}% is the most at small size now.</small></span>
            <span className="guard-number"><NumberField label="Small size as a share of your usual risk" className="maker-number" value={earned.smallShare} min={1} max={100} isWhole onChange={smallShare => saveGuard('earned', { smallShare })} />% of your risk</span></label>
        </div>
        <ul>
          {systems.map(system => {
            const level = guards.levelOf(system.id);
            return level && (
              <li key={system.id} className="guard-system">
                <div><b translate="no">{system.name}</b>
                  <select aria-label={`Level of ${system.name}`} value={level.level} onChange={e => setLevel(system.id, e.target.value as Level)} className="look-select">{LEVELS.map(l => <option key={l} value={l}>{LEVEL_NAMES[l]}</option>)}</select>
                </div>
                {level.level !== 'full' && <div className="guard-bar"><span style={{ width: `${Math.min(1, level.count / earned.trades) * 100}%` }} /></div>}
                <small>
                  <span>{level.level === 'full' ? `${level.count} trades at full size, ${signedR(level.totalR)}.` : `${level.count} of ${earned.trades} trades, ${signedR(level.totalR)}.`}</span>{' '}
                  {level.level !== 'full' && level.count >= earned.trades && <span>It goes up once they make a profit. </span>}
                  <span>{level.level === 'demo' ? `Worst fall ${level.dropR.toFixed(1)}R. It starts again past ${level.allowedDropR.toFixed(1)}R` : `Worst fall ${level.dropR.toFixed(1)}R. It goes down past ${level.allowedDropR.toFixed(1)}R`}</span>,{' '}
                  <span>{level.hasTest ? 'the worst in its test' : 'as it has no test of 20 trades yet'}</span>.
                  {level.droppedAt !== null && <span>{` It went down a level on ${new Date(level.droppedAt).toLocaleDateString(localeOr('en-GB'), { day: 'numeric', month: 'long' })}.`}</span>}
                </small>
              </li>
            );
          })}
        </ul>
        {systems.length === 0 && <p className="text-xs text-zinc-500">You have no systems yet.</p>}
        <p className="text-xs leading-relaxed text-zinc-500">On demo, the app sends no real orders for that system. At small size, it refuses a bigger risk. Changing a level by hand starts its count again. Trades you only log in the journal count too.</p>
      </>}
    </div>
  );
};

export const RiskGuardsDialog: React.FC<{
  tab: GuardTab; guards: RiskGuards; trades: LiveTrade[]; systems: TradingSystem[]; onOpenPage: () => void; onClose: () => void;
}> = ({ tab: first, guards, trades, systems, onOpenPage, onClose }) => {
  const [tab, setTab] = useState(first);
  const { prop } = useGuardSettings();
  return (
    <ReplayDialog title="Risk guards" onClose={onClose} className="sm:max-w-lg">
      <div className="px-5 pt-4"><div className="replay-segment" role="group" aria-label="Guard">
        {TABS.map(([id, name]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>{name}</button>)}
      </div></div>
      <div className="flex-1 overflow-y-auto overscroll-contain p-5 space-y-5">
        {tab === 'prop' && <>
          <Switch label="Prop firm mode" text="Keeps each account inside the rules of its firm, and shows what you can still lose." checked={prop.isOn} onChange={isOn => saveGuard('prop', { isOn })} />
          {prop.isOn && <>
            <p className="text-[13px] leading-relaxed text-zinc-400">{guards.accounts.length === 0 ? 'Add your account on the prop firm page. The rules of 15 challenges are ready to use.' : 'Your accounts, your chance to pass, and your fees and payouts are on the prop firm page.'}</p>
            <button type="button" onClick={onOpenPage} className="replay-button is-strong">Open the prop firm page</button>
          </>}
        </>}
        {tab === 'coolDown' && <CoolDownSetup trades={trades} />}
        {tab === 'earned' && <EarnedSetup guards={guards} systems={systems} />}
      </div>
    </ReplayDialog>
  );
};
