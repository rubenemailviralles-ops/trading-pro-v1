import { Fragment, jsxDEV as reactJsxDEV, type JSXSource } from 'react/jsx-dev-runtime';
import { type ElementType, type Key, type Props, translateProps } from './jsx';

export { Fragment };
export const jsxDEV = (type: ElementType, props: Props, key: Key | undefined, isStatic: boolean, source?: JSXSource, self?: unknown) => {
  const next = translateProps(type, props);
  return reactJsxDEV(type, next, key, isStatic && Array.isArray(next.children), source, self);
};
