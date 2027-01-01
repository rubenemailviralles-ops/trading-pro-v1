import { defaultHorzScaleBehavior, TickMarkType, Time, UTCTimestamp } from 'lightweight-charts';

export const TIMEZONES: [string, string][] = [
  ['UTC', 'UTC'], ['local', 'My time'], ['America/Los_Angeles', 'Los Angeles'], ['America/Chicago', 'Chicago'], ['America/New_York', 'New York'],
  ['America/Toronto', 'Toronto'], ['America/Sao_Paulo', 'São Paulo'], ['Europe/London', 'London'], ['Africa/Lagos', 'Lagos'], ['Europe/Berlin', 'Berlin, Paris'],
  ['Africa/Johannesburg', 'Johannesburg'], ['Africa/Nairobi', 'Nairobi'], ['Europe/Moscow', 'Moscow'], ['Asia/Dubai', 'Dubai'], ['Asia/Karachi', 'Karachi'],
  ['Asia/Kolkata', 'Mumbai'], ['Asia/Singapore', 'Singapore'], ['Asia/Hong_Kong', 'Hong Kong'], ['Asia/Tokyo', 'Tokyo'], ['Australia/Sydney', 'Sydney'], ['Pacific/Auckland', 'Auckland'],
];

/** The name that the browser knows a zone by. */
export const zoneOf = (id: string): string => (id === 'local' ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' : id);

const formats = new Map<string, Intl.DateTimeFormat>();
const offsets = new Map<string, number>();

/** Seconds that a zone is ahead of UTC at a moment. Clocks change on the hour or half hour, so each is worked out once. */
export const zoneOffset = (moment: number, id: string): number => {
  const zone = zoneOf(id);
  if (zone === 'UTC') return 0;
  const bucket = Math.floor(moment / 1800) * 1800;
  const key = `${zone}${bucket}`;
  const known = offsets.get(key);
  if (known !== undefined) return known;
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
    formats.set(zone, format);
  }
  const part = Object.fromEntries(format.formatToParts(bucket * 1000).map(p => [p.type, Number(p.value)]));
  const offset = Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute) / 1000 - bucket;
  if (offsets.size > 20_000) offsets.clear();
  offsets.set(key, offset);
  return offset;
};

/** Such as "UTC+2". */
export const offsetText = (id: string, moment = Date.now() / 1000): string => {
  const minutes = zoneOffset(moment, id) / 60;
  if (minutes === 0) return 'UTC';
  const rest = Math.abs(minutes) % 60;
  return `UTC${minutes > 0 ? '+' : '−'}${Math.floor(Math.abs(minutes) / 60)}${rest ? `:${String(rest).padStart(2, '0')}` : ''}`;
};

const inZone = (moment: number, id: string, options: Intl.DateTimeFormatOptions) =>
  new Date((moment + zoneOffset(moment, id)) * 1000).toLocaleString('en-GB', { ...options, timeZone: 'UTC' });

/** A moment written in the chart's zone. */
export const zonedText = (moment: number, id: string, options: Intl.DateTimeFormatOptions) => inZone(moment, id, options);

/** The text of the time axis and the crosshair. Daily candles stand for a whole day, so they keep their date. */
export const zonedFormats = (id: string, isIntraday: () => boolean, isDateHidden = false) => {
  const zone = () => (isIntraday() ? id : 'UTC');
  /** Weekdays and hours stay, as traders decide by them. Anything that tells which week it was goes. */
  const hidden = (time: Time, type?: TickMarkType) => (!isIntraday() ? '' : inZone(time as number, id,
    type === undefined ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : type <= TickMarkType.DayOfMonth ? { weekday: 'short' } : { hour: '2-digit', minute: '2-digit' }));
  return {
    timeFormatter: (time: Time) => (isDateHidden ? hidden(time) : inZone(time as number, zone(), {
      weekday: 'short', day: 'numeric', month: 'short', year: '2-digit', ...(isIntraday() ? { hour: '2-digit', minute: '2-digit' } : {}),
    })),
    tickMarkFormatter: (time: Time, type: TickMarkType) => isDateHidden ? hidden(time, type) : inZone(time as number, zone(),
      type === TickMarkType.Year ? { year: 'numeric' }
        : type === TickMarkType.Month ? { month: 'short' }
          : type === TickMarkType.DayOfMonth ? { day: 'numeric' }
            : { hour: '2-digit', minute: '2-digit' }),
  };
};

/** The library's time scale, but with days, months and years that begin at midnight in the chosen zone. */
export const zonedScale = (id: string, isIntraday: () => boolean) => {
  const Base = defaultHorzScaleBehavior();
  return new (class extends Base {
    fillWeightsForPoints(points: Parameters<InstanceType<typeof Base>['fillWeightsForPoints']>[0], startIndex: number) {
      if (!isIntraday() || zoneOf(id) === 'UTC') {
        super.fillWeightsForPoints(points, startIndex);
        return;
      }
      const shifted = new Array(points.length) as typeof points[number][];
      for (let i = Math.max(0, startIndex - 1); i < points.length; i++) {
        const time = points[i].originalTime as number;
        shifted[i] = { ...points[i], time: this.convertHorzItemToInternal((time + zoneOffset(time, id)) as UTCTimestamp) };
      }
      super.fillWeightsForPoints(shifted, startIndex);
      for (let i = startIndex; i < points.length; i++) points[i].timeWeight = shifted[i].timeWeight;
    }
  })();
};
