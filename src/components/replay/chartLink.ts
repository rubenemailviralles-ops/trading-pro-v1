export interface LinkedPoint { time: number | null; price: number | null; pair: string }
type Show = (point: LinkedPoint) => void;

/** Passes the moment under the pointer of one chart on to the others. */
export interface ChartLink {
  join: (show: Show) => () => void;
  tell: (from: Show, point: LinkedPoint) => void;
}

export const createLink = (): ChartLink => {
  const charts = new Set<Show>();
  return {
    join: show => { charts.add(show); return () => { charts.delete(show); }; },
    tell: (from, point) => charts.forEach(show => { if (show !== from) show(point); }),
  };
};
