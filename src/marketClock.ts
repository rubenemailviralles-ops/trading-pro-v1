export interface Market {
  city: string;
  timeZone: string;
  opens: number;
  closes: number;
}

// Usual forex desk hours in each city's own time, so daylight saving is handled
export const MARKETS: Market[] = [
  { city: 'Tokyo', timeZone: 'Asia/Tokyo', opens: 9, closes: 18 },
  { city: 'London', timeZone: 'Europe/London', opens: 8, closes: 17 },
  { city: 'New York', timeZone: 'America/New_York', opens: 8, closes: 17 },
];

const DAY = 24 * 60;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const isWeekend = (day: number) => day % 7 === 0 || day % 7 === 6;

const wallClock = (now: Date, timeZone?: string) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return {
    day: WEEKDAYS.indexOf(get('weekday')),
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
    text: `${get('hour')}:${get('minute')}`,
  };
};

/** The time of day in minutes and as text, on the viewer's own clock unless a time zone is given. */
export const viewerClock = (now: Date, timeZone?: string) => {
  const { minutes, text } = wallClock(now, timeZone);
  return { minutes, text };
};

export const marketStatus = (now: Date, { timeZone, opens, closes }: Market, viewerTimeZone?: string) => {
  const { day, minutes, text } = wallClock(now, timeZone);
  const isOpen = !isWeekend(day) && minutes >= opens * 60 && minutes < closes * 60;

  let minutesToChange = closes * 60 - minutes;
  if (!isOpen) {
    let ahead = opens * 60 > minutes ? 0 : 1;
    while (isWeekend(day + ahead)) ahead++;
    minutesToChange = opens * 60 - minutes + ahead * DAY;
  }

  const viewer = wallClock(now, viewerTimeZone);
  return {
    text,
    isOpen,
    minutesToChange,
    /** Opening time in minutes after midnight on the viewer's clock */
    startsAt: (((viewer.minutes + opens * 60 - minutes) % DAY) + DAY) % DAY,
  };
};

export const formatWait = (minutes: number) => {
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return `${Math.floor(hours / 24)}d ${hours % 24}h`;
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
};

/** One line on what the forex sessions do next. */
export const describeMarkets = (now: Date): string => {
  const markets = MARKETS.map(market => ({ city: market.city, ...marketStatus(now, market) }));
  const soonest = (list: typeof markets) => list.reduce((a, b) => (b.minutesToChange < a.minutesToChange ? b : a));
  const open = markets.filter(m => m.isOpen);
  if (open.length === 0) {
    const next = soonest(markets);
    return `${next.city} opens in ${formatWait(next.minutesToChange)}`;
  }
  const next = soonest(open);
  return `${next.city} closes in ${formatWait(next.minutesToChange)}`;
};
