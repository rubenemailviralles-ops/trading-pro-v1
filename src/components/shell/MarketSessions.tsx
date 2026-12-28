import React, { useEffect, useState } from 'react';

// Usual forex desk hours in each city's own time, so daylight saving is handled
const MARKETS = [
  { city: 'Tokyo', timeZone: 'Asia/Tokyo', opens: 9, closes: 18 },
  { city: 'London', timeZone: 'Europe/London', opens: 8, closes: 17 },
  { city: 'New York', timeZone: 'America/New_York', opens: 8, closes: 17 },
];

const localTime = (now: Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return { weekday: get('weekday'), hour: Number(get('hour')), text: `${get('hour')}:${get('minute')}` };
};

export const MarketSessions: React.FC = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <ul className="space-y-1.5" aria-label="Market sessions">
      {MARKETS.map(({ city, timeZone, opens, closes }) => {
        const { weekday, hour, text } = localTime(now, timeZone);
        const isOpen = weekday !== 'Sat' && weekday !== 'Sun' && hour >= opens && hour < closes;
        return (
          <li key={city} className="flex items-center gap-2 text-xs">
            <span className={`w-1.5 h-1.5 rounded-full ${isOpen ? 'bg-emerald-500' : 'bg-zinc-700'}`} />
            <span className={isOpen ? 'text-zinc-200' : 'text-zinc-500'}>{city}</span>
            <span className="ml-auto text-zinc-500 tabular-nums">{text}</span>
            <span className={`w-11 text-right ${isOpen ? 'text-emerald-400' : 'text-zinc-500'}`}>{isOpen ? 'Open' : 'Closed'}</span>
          </li>
        );
      })}
    </ul>
  );
};
