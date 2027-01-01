import React, { startTransition, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CrashGuard } from './CrashGuard';

// Panels waiting to be drawn, in the order they should appear
const waiting: { rank: number; draw: () => void }[] = [];
let isScheduled = false;

const drawNext = () => {
  isScheduled = false;
  waiting.sort((a, b) => a.rank - b.rank);
  waiting.shift()?.draw();
  schedule();
};

/** Waits until the screen has been painted, so taps and scrolling get a turn between panels. */
const schedule = () => {
  if (isScheduled || waiting.length === 0) return;
  isScheduled = true;
  requestAnimationFrame(() => setTimeout(drawNext));
};

// How tall each panel was, so the page does not jump when a tab is opened again
const heights = new Map<string, number>();

interface StagedPanelProps {
  id: string;
  /** Position on the page. The first ones are drawn at once. */
  rank: number;
  children: React.ReactNode;
}

const DRAWN_AT_ONCE = 3;

/** Draws a panel's content after the ones above it, so that a tab opens as soon as it is tapped. */
export const StagedPanel: React.FC<StagedPanelProps> = ({ id, rank, children }) => {
  const [isDrawn, setIsDrawn] = useState(rank < DRAWN_AT_ONCE);
  const marker = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (isDrawn) return;
    const job = { rank, draw: () => startTransition(() => setIsDrawn(true)) };
    waiting.push(job);
    schedule();
    return () => {
      const index = waiting.indexOf(job);
      if (index !== -1) waiting.splice(index, 1);
    };
  }, [isDrawn, rank]);

  useLayoutEffect(() => {
    const panel = marker.current?.parentElement;
    return () => {
      // Only a drawn panel has a height worth keeping
      if (panel && !panel.querySelector('.panel-waiting')) heights.set(id, panel.offsetHeight);
    };
  }, [id]);

  const placeholder = <div className="panel-waiting" aria-hidden="true" style={{ height: heights.get(id) ?? 240 }} />;
  return (
    <>
      <span ref={marker} hidden />
      {isDrawn ? <CrashGuard name="This panel"><Suspense fallback={placeholder}>{children}</Suspense></CrashGuard> : placeholder}
    </>
  );
};
