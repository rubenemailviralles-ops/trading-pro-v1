// Apart from the charts, so that the first page does not have to load their library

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
