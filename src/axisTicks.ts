const MOST = 60;

/**
 * The places that can get a label under a long chart. Left to itself the chart measures a label for every point, which
 * takes seconds with thousands of trades. Short charts need no help.
 */
export const axisTicks = <K extends string, V extends string | number>(data: readonly (Record<K, V>)[], key: K): V[] | undefined => {
  if (data.length <= MOST * 2) return undefined;
  const step = Math.ceil(data.length / MOST);
  return data.filter((_, i) => i % step === 0 || i === data.length - 1).map(point => point[key]);
};
