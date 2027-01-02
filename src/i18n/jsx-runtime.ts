import { Fragment, jsx as reactJsx, jsxs as reactJsxs } from 'react/jsx-runtime';
import { type ElementType, type Key, type Props, translateProps } from './jsx';

/** React's own functions, with the texts translated first. Vite uses these for every element (see vite.config.ts). */
export { Fragment };
export const jsx = (type: ElementType, props: Props, key?: Key) => reactJsx(type, translateProps(type, props), key);
export const jsxs = (type: ElementType, props: Props, key?: Key) => {
  const next = translateProps(type, props);
  return (Array.isArray(next.children) ? reactJsxs : reactJsx)(type, next, key);
};
