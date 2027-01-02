import React from 'react';
import { Check, X } from 'lucide-react';
import '../welcome.css';

export interface FirstStep { title: string; text: string; isDone: boolean; onPress: () => void }

/** A short list of things to try. Each ticks itself off once the user has really done it. */
export const FirstSteps: React.FC<{ steps: FirstStep[]; onClose: () => void }> = ({ steps, onClose }) => {
  const done = steps.filter(step => step.isDone).length;
  const next = steps.find(step => !step.isDone);

  return (
    <section className="first-steps" aria-label="First steps">
      {!next && <div className="first-steps-party" aria-hidden="true">{Array.from({ length: 18 }, (_, i) => <i key={i} style={{ left: `${3 + i * 5.5}%`, animationDelay: `${(i * 7) % 5 * 90}ms` }} />)}</div>}
      <header>
        <span className="first-steps-candles" aria-hidden="true">
          {steps.map((step, i) => <i key={step.title} className={i < done ? 'is-up' : ''} style={{ height: `${40 + i * 20}%` }} />)}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-zinc-100">{next ? 'Your first steps' : 'You did it. Your journal is ready.'}</h3>
          <p className="text-xs text-zinc-400" role="status">{next ? `${done} of ${steps.length} done` : 'Keep logging every trade, and the results will tell you what works.'}</p>
        </div>
        {next
          ? <button type="button" className="welcome-plain" aria-label="Hide first steps" title="Hide first steps" onClick={onClose}><X className="w-4 h-4" /></button>
          : <button type="button" className="sidebar-primary h-10 px-5 rounded-lg text-xs font-semibold cursor-pointer" onClick={onClose}>Done</button>}
      </header>
      {next && (
        <ol>
          {steps.map((step, i) => (
            <li key={step.title}>
              <button type="button" disabled={step.isDone} onClick={step.onPress} className={step === next ? 'is-next' : ''}>
                <span className={`first-steps-tick ${step.isDone ? 'is-done' : ''}`}>{step.isDone ? <Check className="w-3.5 h-3.5" /> : i + 1}</span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold text-zinc-100">{step.title}{step.isDone && <span className="sr-only"> (done)</span>}</span>
                  <span className="first-steps-text">{step.text}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};
