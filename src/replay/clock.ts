const clocks = new Map<string, { format: Intl.DateTimeFormat; hours: Map<number, { day: number; minute: number }> }>();

/** The weekday (Sunday is 0) and the minute of the day somewhere. Clocks only change on whole quarters of an hour. */
export const clockIn = (zone: string, seconds: number): { day: number; minute: number } => {
  let clock = clocks.get(zone);
  if (!clock) clocks.set(zone, clock = { format: new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), hours: new Map() });
  const quarter = Math.floor(seconds / 900);
  let at = clock.hours.get(quarter);
  if (!at) {
    const parts = Object.fromEntries(clock.format.formatToParts(quarter * 900_000).map(p => [p.type, p.value]));
    at = { day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday), minute: Number(parts.hour) * 60 + Number(parts.minute) };
    clock.hours.set(quarter, at);
  }
  return { day: at.day, minute: at.minute + Math.floor((seconds % 900) / 60) };
};
