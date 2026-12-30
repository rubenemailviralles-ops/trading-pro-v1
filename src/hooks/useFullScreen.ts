import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface FullScreen {
  isFull: boolean;
  toggle: () => void;
  leave: () => void;
}

const isTouch = () => window.matchMedia?.('(pointer: coarse)').matches ?? false;
/** By how the device is held. The width and height of the page also change when the keyboard opens. */
const isSideways = () => (screen.orientation?.type ? screen.orientation.type.startsWith('landscape') : Math.abs((window as { orientation?: number }).orientation ?? 0) === 90);

/**
 * Full screen for a chart. On phones and tablets it also hides the bars of the browser where that is allowed, and
 * turning the device sideways with the chart in view opens it. Turning back closes what the turn opened.
 */
export const useFullScreen = (frame: RefObject<HTMLElement | null>, isReady = true): FullScreen => {
  const [isFull, setIsFull] = useState(false);
  const now = useRef({ isFull, isTurned: false, isSeen: false, hidesBars: false });
  now.current.isFull = isFull;

  const enter = useCallback((isTurned: boolean) => {
    Object.assign(now.current, { isTurned, isFull: true });
    setIsFull(true);
    if (!isTouch() || document.fullscreenElement) return;
    // The whole page, as windows opened from the chart lie beside it and not inside it
    void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(
      () => { if (now.current.isFull) now.current.hidesBars = true; else void document.exitFullscreen().catch(() => {}); },
      () => {}, // the chart still fills the page
    );
  }, []);
  const leave = useCallback(() => {
    const { hidesBars } = now.current;
    Object.assign(now.current, { isTurned: false, hidesBars: false, isFull: false });
    setIsFull(false);
    if (hidesBars && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }, []);

  useEffect(() => {
    const element = frame.current?.querySelector('.replay-canvas, .test-stage');
    if (!element || typeof IntersectionObserver === 'undefined') return;
    // Noted before a turn, as the page has moved by the time that the turn is reported
    const observer = new IntersectionObserver(([entry]) => { now.current.isSeen = entry.intersectionRatio >= 0.4; }, { threshold: [0, 0.4] });
    observer.observe(element);
    return () => { observer.disconnect(); now.current.isSeen = false; };
  }, [frame, isReady]);

  useEffect(() => {
    const onTurn = () => {
      if (!isTouch()) return;
      if (!isSideways()) {
        if (now.current.isFull && now.current.isTurned) leave();
        return;
      }
      if (now.current.isFull || !now.current.isSeen || !frame.current?.isConnected) return;
      // Something else is open over the chart, or its text is being typed
      if ([...document.querySelectorAll('.fixed.inset-0')].some(w => !w.contains(frame.current))) return;
      if (document.activeElement?.matches('input, textarea, select')) return;
      enter(true);
    };
    const onBars = () => { if (!document.fullscreenElement && now.current.hidesBars) leave(); }; // the back button
    const turns: EventTarget = screen.orientation?.addEventListener ? screen.orientation : window;
    const name = turns === window ? 'orientationchange' : 'change';
    turns.addEventListener(name, onTurn);
    document.addEventListener('fullscreenchange', onBars);
    return () => {
      turns.removeEventListener(name, onTurn);
      document.removeEventListener('fullscreenchange', onBars);
      if (now.current.hidesBars && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, [enter, leave, frame]);

  useEffect(() => {
    if (!isFull) return;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, [isFull]);

  return useMemo(() => ({ isFull, leave, toggle: () => (now.current.isFull ? leave() : enter(false)) }), [isFull, leave, enter]);
};
