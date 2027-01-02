import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ArrowLeft, Flag, Loader2, X } from 'lucide-react';
import { ModalPortal } from '../components/ModalPortal';
import { call, HubError } from './api';
import { Person, Report } from './types';

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => [...w][0]).join('').toUpperCase() || '?';

/** A monogram in the person's own colour. Communities are square, people are round. */
export const Badge: React.FC<{ name: string; hue: number; size?: number; isSquare?: boolean; isHere?: boolean }> = ({ name, hue, size = 36, isSquare, isHere }) => (
  <span className={`hub-badge ${isSquare ? 'is-square' : ''}`} style={{ '--hue': hue, width: size, height: size, fontSize: size * 0.38 } as React.CSSProperties} aria-hidden="true">
    {initials(name)}
    {isHere && <i />}
  </span>
);

export const StaffMark: React.FC<{ person: Pick<Person, 'is_staff'> }> = ({ person }) => (person.is_staff ? <span className="hub-tag">Staff</span> : null);

/** The colours that people can pick for their badge. */
export const HUES = [210, 262, 322, 4, 28, 48, 142, 178];
export const HuePicker: React.FC<{ value: number; onChange: (hue: number) => void }> = ({ value, onChange }) => (
  <div className="flex flex-wrap gap-2" role="group" aria-label="Color">
    {HUES.map((hue, i) => (
      <button key={hue} type="button" aria-label={`Color ${i + 1}`} aria-pressed={value === hue} onClick={() => onChange(hue)} className="hub-hue" style={{ '--hue': hue } as React.CSSProperties} />
    ))}
  </div>
);

/** Runs something that can be refused, and keeps the message to show. */
export const useTask = () => {
  const [isBusy, setIsBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const isShown = useRef(true);
  useEffect(() => { isShown.current = true; return () => { isShown.current = false; }; }, []);
  const run = useCallback(async (work: () => Promise<unknown>): Promise<boolean> => {
    setIsBusy(true);
    setProblem('');
    try {
      await work();
      return true;
    } catch (e) {
      if (!(e instanceof HubError)) console.error(e);
      if (isShown.current) setProblem(e instanceof HubError ? e.message : 'Something went wrong. Try again.');
      return false;
    } finally {
      if (isShown.current) setIsBusy(false);
    }
  }, []);
  return { isBusy, problem, run, clear: () => setProblem('') };
};

export const Problem: React.FC<{ text: string }> = ({ text }) => (text ? <p role="alert" className="hub-problem">{text}</p> : null);

/** Loads something for a page, and again when `key` changes. What was shown stays until the new answer is there. */
export function useLoad<T>(key: string, load: () => Promise<T>) {
  const [state, setState] = useState<{ key: string; data?: T; problem?: string }>({ key });
  const [round, setRound] = useState(0);
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    let isCurrent = true;
    latest.current().then(
      data => { if (isCurrent) setState({ key, data }); },
      e => {
        if (!(e instanceof HubError)) console.error(e);
        if (isCurrent) setState(old => ({ key, data: old.key === key ? old.data : undefined, problem: e instanceof HubError ? e.message : 'Could not load this. Try again.' }));
      },
    );
    return () => { isCurrent = false; };
  }, [key, round]);
  const isCurrent = state.key === key;
  return { data: isCurrent ? state.data : undefined, problem: isCurrent ? state.problem : undefined, reload: useCallback(() => setRound(n => n + 1), []) };
}

export const Loading: React.FC<{ problem?: string; onRetry?: () => void }> = ({ problem, onRetry }) => problem ? (
  <div className="hub-empty"><p role="alert">{problem}</p>{onRetry && <button type="button" className="hub-button" onClick={onRetry}>Try again</button>}</div>
) : <div className="hub-empty" role="status"><Loader2 className="w-5 h-5 animate-spin" aria-label="Loading" /></div>;

export const Empty: React.FC<{ title: string; text: string; children?: React.ReactNode }> = ({ title, text, children }) => (
  <div className="hub-empty"><h3>{title}</h3><p>{text}</p>{children}</div>
);

export const Dialog: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; isWide?: boolean }> = ({ title, onClose, children, isWide }) => {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const first = box.current?.querySelector<HTMLElement>('input:not([type="checkbox"]), textarea, select');
    (first ?? box.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); }
      if (e.key !== 'Tab' || !box.current) return;
      const stops = [...box.current.querySelectorAll<HTMLElement>('button:not(:disabled), input, textarea, select, a[href]')];
      const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
      if (document.activeElement === edge) { e.preventDefault(); (e.shiftKey ? stops[stops.length - 1] : stops[0])?.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); before?.focus?.(); };
  }, []);
  return (
    <ModalPortal>
      <div className="hub hub-veil fixed inset-0" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
        <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={id} className={`hub-dialog ${isWide ? 'is-wide' : ''}`}>
          <header><h2 id={id}>{title}</h2><button type="button" className="hub-icon" aria-label="Close" onClick={onClose}><X className="w-4 h-4" /></button></header>
          <div className="hub-dialog-body">{children}</div>
        </div>
      </div>
    </ModalPortal>
  );
};

export const Field: React.FC<{ label: string; hint?: string; children: (id: string) => React.ReactNode }> = ({ label, hint, children }) => {
  const id = useId();
  return <div className="hub-field"><label htmlFor={id}>{label}</label>{children(id)}{hint && <p>{hint}</p>}</div>;
};

export const Check: React.FC<{ label: string; hint?: string; isOn: boolean; onChange: (isOn: boolean) => void }> = ({ label, hint, isOn, onChange }) => (
  <label className="hub-check"><input type="checkbox" checked={isOn} onChange={e => onChange(e.target.checked)} /><span>{label}{hint && <small>{hint}</small>}</span></label>
);

export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return (
    <div className="hub-choice" role="group" aria-label={label}>
      {options.map(([id, name]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{name}</button>)}
    </div>
  );
}

export const Page: React.FC<{ title: React.ReactNode; note?: React.ReactNode; onBack?: () => void; actions?: React.ReactNode; children: React.ReactNode; isFlush?: boolean }> = ({ title, note, onBack, actions, children, isFlush }) => (
  <section className="hub-page">
    <header className="hub-head">
      {onBack && <button type="button" className="hub-icon hub-back" aria-label="Back" onClick={onBack}><ArrowLeft className="w-5 h-5" /></button>}
      <div className="min-w-0 flex-1"><h2>{title}</h2>{note && <p>{note}</p>}</div>
      {actions}
    </header>
    <div className={isFlush ? 'hub-flush' : 'hub-body'}>{children}</div>
  </section>
);

/** Asks once more before something that cannot be undone. */
export const Confirm: React.FC<{ title: string; text: string; action: string; onConfirm: () => Promise<unknown>; onClose: () => void }> = ({ title, text, action, onConfirm, onClose }) => {
  const task = useTask();
  return (
    <Dialog title={title} onClose={onClose}>
      <p className="hub-text">{text}</p>
      <Problem text={task.problem} />
      <footer>
        <button type="button" className="hub-button" onClick={onClose}>Cancel</button>
        <button type="button" className="hub-button is-danger" disabled={task.isBusy} onClick={async () => { if (await task.run(onConfirm)) onClose(); }}>{action}</button>
      </footer>
    </Dialog>
  );
};

export interface ReportTarget { kind: Report['kind']; id: string | number; name: string }
export const ReportDialog: React.FC<{ target: ReportTarget; onClose: () => void }> = ({ target, onClose }) => {
  const [reason, setReason] = useState('');
  const [isSent, setIsSent] = useState(false);
  const task = useTask();
  if (isSent) return (
    <Dialog title="Report sent" onClose={onClose}>
      <p className="hub-text">Thank you. The people who look after the hub will check it. You can also block a trader from their profile, so you do not see them anymore.</p>
      <footer><button type="button" className="hub-button is-main" onClick={onClose}>Done</button></footer>
    </Dialog>
  );
  return (
    <Dialog title={`Report ${target.name}`} onClose={onClose}>
      <form onSubmit={async e => { e.preventDefault(); if (await task.run(() => call('report', { kind: target.kind, target: String(target.id), reason }))) setIsSent(true); }}>
        <Field label="What is wrong?" hint="Such as a scam, insults, spam or asking for money. They are not told who reported it.">
          {id => <textarea id={id} required maxLength={500} rows={3} value={reason} onChange={e => setReason(e.target.value)} />}
        </Field>
        <Problem text={task.problem} />
        <footer><button type="submit" className="hub-button is-main" disabled={task.isBusy}><Flag className="w-4 h-4" />Send report</button></footer>
      </form>
    </Dialog>
  );
};

/** A small line of running totals, with the level of zero behind it. */
export const Curve: React.FC<{ points: number[]; others?: number[]; height?: number; label?: string }> = ({ points, others, height = 28, label }) => {
  const all = [0, ...points, ...(others ?? [])];
  const [low, high] = [Math.min(...all), Math.max(...all)];
  const y = (v: number) => 2 + (1 - (v - low) / (high - low || 1)) * (height - 4);
  const line = (list: number[]) => [0, ...list].map((v, i, whole) => `${i ? 'L' : 'M'}${((i / (whole.length - 1 || 1)) * 100).toFixed(2)} ${y(v).toFixed(2)}`).join('');
  const last = points[points.length - 1] ?? 0;
  return (
    <svg className="hub-curve" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" style={{ height }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <line x1="0" x2="100" y1={y(0)} y2={y(0)} className="zero" />
      {others && others.length > 0 && <path d={line(others)} className="other" />}
      {points.length > 0 && <path d={line(points)} className={others ? 'mine' : last >= 0 ? 'up' : 'down'} />}
    </svg>
  );
};

export const signed = (value: number, unit = 'R') => `${value > 0 ? '+' : value < 0 ? '−' : ''}${unit === '$' ? '$' : ''}${Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${unit === '$' ? '' : unit}`;
export const toneOf = (value: number) => (value > 0 ? 'is-up' : value < 0 ? 'is-down' : '');
export const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
export const clock = (at: string) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
export const dayAndTime = (at: string) => new Date(at).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
