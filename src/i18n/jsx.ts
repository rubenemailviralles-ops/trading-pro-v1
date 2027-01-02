import { Fragment, type ElementType, type Key, type ReactNode } from 'react';
import { jsx } from 'react/jsx-runtime';
import { isKnown, isTranslated, PART, tr } from './translate';

/** Attributes that a person reads or hears. */
const SHOWN = ['title', 'placeholder', 'aria-label', 'alt', 'aria-valuetext', 'aria-description'];
const PARTS = /[\uE000-\uE0FF]/;

const isText = (child: ReactNode): child is string | number => typeof child === 'string' || typeof child === 'number';
const isNothing = (child: ReactNode) => child === null || child === undefined || typeof child === 'boolean';

/**
 * Translates a sentence as a whole, also when it is spread over several children with numbers or elements in between, as
 * those can belong in another place in another language.
 */
const translateList = (children: ReactNode[]): ReactNode[] => {
  if (!children.some(c => typeof c === 'string')) {
    return children.some(Array.isArray) ? children.map(c => (Array.isArray(c) ? translateNested(c) : c)) : children;
  }
  const parts: [ReactNode, number][] = [];
  let sentence = '';
  children.forEach((child, i) => {
    if (isText(child)) sentence += child;
    else if (Array.isArray(child) && child.every(isText)) sentence += child.join('');
    else if (!isNothing(child)) {
      sentence += String.fromCharCode(PART + parts.length);
      parts.push([Array.isArray(child) ? translateNested(child) : child, i]);
    }
  });
  if (parts.length === 0) return [tr(sentence)];
  // An icon at the start or the end is not part of the sentence
  const [, before, middle, after] = /^([\uE000-\uE0FF\s]*)([\s\S]*?)([\uE000-\uE0FF\s]*)$/.exec(sentence)!;
  let translated = isKnown(middle) ? before + tr(middle) + after : tr(sentence);
  if (translated === sentence) {
    const own = tr(middle);
    // Elements that stand between separate texts
    translated = before + (own === middle ? middle.split(/([\uE000-\uE0FF]+)/).map(t => tr(t)).join('') : own) + after;
  }
  return translated.split(/([\uE000-\uE0FF])/).filter(Boolean).map(piece => {
    if (!PARTS.test(piece)) return piece;
    const [child, i] = parts[piece.charCodeAt(0) - PART];
    // With a key, an input keeps its focus when the text around it changes
    return jsx(Fragment, { children: child }, `part-${i}`);
  });
};

/** A list keeps its length and order, as its items have keys. */
const translateNested = (list: ReactNode[]): ReactNode[] => (list.every(isText) ? [tr(list.join(''))] : list.map(c => (typeof c === 'string' ? tr(c) : c)));

type Props = Record<string, unknown> & { children?: ReactNode };

/** The props of an element in the chosen language. What the trader wrote is marked with translate="no" and stays as it is. */
export const translateProps = (type: ElementType, props: Props): Props => {
  if (!isTranslated() || props.translate === 'no' || type === 'style' || type === 'script') return props;
  const { children } = props;
  const next: Props = { ...props };
  if (typeof type !== 'function') {
    for (const name of SHOWN) if (typeof props[name] === 'string') next[name] = tr(props[name]);
  }
  if (typeof children === 'string') next.children = tr(children);
  else if (Array.isArray(children)) {
    const list = translateList(children);
    next.children = list.length === 1 && typeof list[0] === 'string' ? list[0] : list;
  }
  // An option without a value has its text as value, which the app reads back
  if (type === 'option' && props.value === undefined && children !== undefined) next.value = Array.isArray(children) ? children.join('') : children;
  return next;
};

export type { ElementType, Key, Props };
