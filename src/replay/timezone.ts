import { defaultHorzScaleBehavior, TickMarkType, Time, UTCTimestamp } from 'lightweight-charts';
import { localeOr } from '../i18n';
import { zoneOf, zoneOffset } from './zone';

export { zoneOf, zoneOffset };

export const TIMEZONES: [string, string][] = [
  ['UTC', 'UTC'], ['local', 'My time'], ['America/Los_Angeles', 'Los Angeles'], ['America/Chicago', 'Chicago'], ['America/New_York', 'New York'],
  ['America/Toronto', 'Toronto'], ['America/Sao_Paulo', 'São Paulo'], ['Europe/London', 'London'], ['Africa/Lagos', 'Lagos'], ['Europe/Berlin', 'Berlin, Paris'],
  ['Africa/Johannesburg', 'Johannesburg'], ['Africa/Nairobi', 'Nairobi'], ['Europe/Moscow', 'Moscow'], ['Asia/Dubai', 'Dubai'], ['Asia/Karachi', 'Karachi'],
  ['Asia/Kolkata', 'Mumbai'], ['Asia/Singapore', 'Singapore'], ['Asia/Hong_Kong', 'Hong Kong'], ['Asia/Tokyo', 'Tokyo'], ['Australia/Sydney', 'Sydney'], ['Pacific/Auckland', 'Auckland'],
];

/** Such as "UTC+2". */
export const offsetText = (id: string, moment = Date.now() / 1000): string => {
  const minutes = zoneOffset(moment, id) / 60;
  if (minutes === 0) return 'UTC';
  const rest = Math.abs(minutes) % 60;
  return `UTC${minutes > 0 ? '+' : '−'}${Math.floor(Math.abs(minutes) / 60)}${rest ? `:${String(rest).padStart(2, '0')}` : ''}`;
};

const inZone = (moment: number, id: string, options: Intl.DateTimeFormatOptions) =>
  new Date((moment + zoneOffset(moment, id)) * 1000).toLocaleString(localeOr('en-GB'), { ...options, timeZone: 'UTC' });

/** A moment written in the chart's zone. */
export const zonedText = (moment: number, id: string, options: Intl.DateTimeFormatOptions) => inZone(moment, id, options);

/** The text of the time axis and the crosshair. Daily candles stand for a whole day, so they keep their date. */
export const zonedFormats = (id: string, isIntraday: () => boolean, isDateHidden = false, hasSeconds = false) => {
  const clock: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', ...(hasSeconds ? { second: '2-digit' } : {}) };
  /** Seconds only where the minute is not enough */
  const tick = (type: TickMarkType) => (type === TickMarkType.TimeWithSeconds ? clock : { hour: '2-digit', minute: '2-digit' } as const);
  const zone = () => (isIntraday() ? id : 'UTC');
  /** Weekdays and hours stay, as traders decide by them. Anything that tells which week it was goes. */
  const hidden = (time: Time, type?: TickMarkType) => (!isIntraday() ? '' : inZone(time as number, id,
    type === undefined ? { weekday: 'short', ...clock } : type <= TickMarkType.DayOfMonth ? { weekday: 'short' } : tick(type)));
  return {
    timeFormatter: (time: Time) => (isDateHidden ? hidden(time) : inZone(time as number, zone(), {
      weekday: 'short', day: 'numeric', month: 'short', year: '2-digit', ...(isIntraday() ? clock : {}),
    })),
    tickMarkFormatter: (time: Time, type: TickMarkType) => isDateHidden ? hidden(time, type) : inZone(time as number, zone(),
      type === TickMarkType.Year ? { year: 'numeric' }
        : type === TickMarkType.Month ? { month: 'short' }
          : type === TickMarkType.DayOfMonth ? { day: 'numeric' }
            : tick(type)),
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
