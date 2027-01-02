/** Unix seconds of a wall clock time in a city, daylight saving included. */
export const momentIn = (timeZone: string, year: number, month: number, day: number, hour: number, minute: number): number => {
  const wanted = Date.UTC(year, month - 1, day, hour, minute);
  const format = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  let moment = wanted;
  for (let i = 0; i < 2; i++) { // the second round settles times next to a clock change
    const p = Object.fromEntries(format.formatToParts(moment).map(x => [x.type, Number(x.value)]));
    moment += wanted - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  }
  return moment / 1000;
};
