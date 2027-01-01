/** Reading trade logs from spreadsheets: cells, columns, dates and numbers. */

/** Splits CSV or copied cells into rows. A quoted cell can hold commas, line breaks and doubled quotes. */
export function parseSpreadsheetText(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const separator = findSeparator(clean);
  const rows: string[][] = [[]];
  let cell = '';
  let isQuoted = false;
  const endCell = () => { rows[rows.length - 1].push(cell.trim()); cell = ''; };
  for (let i = 0; i < clean.length; i++) {
    const char = clean[i];
    if (isQuoted) {
      if (char !== '"') cell += char;
      else if (clean[i + 1] === '"') { cell += '"'; i++; }
      else isQuoted = false;
    } else if (char === '"' && cell.trim() === '' && hasEndingQuote(clean, i, separator)) { cell = ''; isQuoted = true; }
    else if (char === separator) endCell();
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && clean[i + 1] === '\n') i++;
      endCell();
      rows.push([]);
    } else cell += char;
  }
  endCell();
  return rows.filter(row => row.some(value => value.length > 0));
}

/** A cell that only starts with a quote mark, such as an unfinished quote in a note, must not swallow the rows below it. */
const hasEndingQuote = (text: string, start: number, separator: string): boolean => {
  for (let i = text.indexOf('"', start + 1); i !== -1; i = text.indexOf('"', i + 1)) {
    if (text[i + 1] === '"') { i++; continue; }
    const next = text.slice(i + 1).match(/^ *([^ ]?)/)![1];
    return next === '' || next === separator || next === '\n' || next === '\r';
  }
  return false;
};

/** Spreadsheets in countries that write 1,5 for one and a half separate cells with a semicolon. */
const findSeparator = (text: string): string => {
  const firstLine = (text.split(/\r?\n|\r/).find(line => line.trim()) ?? '').replace(/"[^"]*"/g, '');
  const count = (char: string) => firstLine.split(char).length - 1;
  if (count('\t') > 0) return '\t';
  return count(';') > count(',') ? ';' : ',';
};

/** Reads 1,234.50 and 1.234,50 and $1 234.5 as numbers. */
export function parseNumber(value: string): number | '' {
  let clean = value.replace(/[\u2212\u2013]/g, '-').replace(/[^0-9.,-]/g, '');
  const comma = clean.lastIndexOf(',');
  const dot = clean.lastIndexOf('.');
  if (comma > dot) {
    // One comma is a decimal sign, unless it sets off thousands as in 65,000
    const isDecimal = dot !== -1 || (clean.indexOf(',') === comma && (!/^-?[1-9]\d{0,2},\d{3}$/.test(clean)));
    clean = isDecimal ? clean.replace(/\./g, '').replace(',', '.') : clean.replace(/,/g, '');
  } else {
    clean = clean.replace(/,/g, '');
    if (clean.indexOf('.') !== clean.lastIndexOf('.')) clean = clean.replace(/\./g, '');
  }
  const number = parseFloat(clean);
  return Number.isFinite(number) ? number : '';
}

const pad = (value: string | number) => String(value).padStart(2, '0');
const DATE = /^(\d{1,4})[-/._](\d{1,2})[-/._](\d{1,4})(?!\d)/;

/** Whether dates such as 05/06/2026 have the day first, judged by all dates of the file. */
export const isDayFirst = (values: string[]): boolean => values.some(value => {
  const parts = value.trim().match(DATE);
  return !!parts && parts[1].length < 3 && Number(parts[1]) > 12 && Number(parts[2]) <= 12;
  // Dots are only used where the day comes first
}) || (values.some(value => /^\d{1,2}\.\d{1,2}\.\d{2,4}/.test(value.trim())) && !values.some(value => Number(value.trim().match(DATE)?.[2]) > 12));

/** Any usual way of writing a date as YYYY-MM-DD, or nothing when it is not a date. */
export function parseDate(value: string, dayFirst = false): string {
  const clean = value.trim();
  const parts = clean.match(DATE);
  if (parts) {
    const [, first, second, third] = parts;
    const isYearFirst = first.length === 4;
    const year = isYearFirst ? first : third.length === 4 ? third : third.length === 2 ? `${Number(third) > 50 ? 19 : 20}${third}` : '';
    const isDay = dayFirst || Number(first) > 12;
    const [month, day] = isYearFirst ? [second, third] : isDay && Number(second) <= 12 ? [second, first] : [first, second];
    const date = `${year}-${pad(month)}-${pad(day)}`;
    const check = new Date(`${date}T00:00:00Z`);
    return !Number.isNaN(check.getTime()) && check.toISOString().startsWith(date) ? date : '';
  }
  // Only words such as "12 June 2026", because a lone number would also become some date
  const named = /[a-z]{3}/i.test(clean) && /\d{4}/.test(clean) ? new Date(clean) : null;
  return named && !Number.isNaN(named.getTime()) ? `${named.getFullYear()}-${pad(named.getMonth() + 1)}-${pad(named.getDate())}` : '';
}

/** A time anywhere in the text, as HH:MM on a 24 hour clock. */
export function parseTime(value: string): string {
  const match = value.match(/(?:^|[^\d])(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*([ap])?\.?m?/i) ?? value.trim().match(/^(\d{1,2})\.(\d{2})$/);
  if (!match) return '';
  const half = match[3]?.toLowerCase();
  const hour = half ? (Number(match[1]) % 12) + (half === 'p' ? 12 : 0) : Number(match[1]);
  return hour < 24 && Number(match[2]) < 60 ? `${pad(hour)}:${match[2]}` : '';
}

const COLUMNS: [field: string, names: RegExp[]][] = [
  ['rMultiple', [/^r$/, /\br[ -_]?(multiple|ratio|value)?s?$|\brmultiple/, /^(net|total|result) ?\(?r\)?\b/, /multiple|\brr\b|risk.?reward/]],
  ['direction', [/direction/, /\bside\b/, /\bl\/s\b|long|short/, /type|position/]],
  ['duration', [/duration|\bhold|\bheld\b|\bmins?\b|minutes/]],
  ['date', [/^date$/, /(entry|open|trade|start).*date|date.*(entry|open)/, /\bdate|\bday\b/, /timestamp|datetime|created|entered/]],
  ['time', [/^time$/, /(entry|open|trade|start).*time|time.*(entry|open)/, /\btime\b|\bhour/]],
  ['stopLoss', [/stop/, /\bs\/?l\b|invalid/]],
  ['entryPrice', [/entry/, /buy price|\bin price|open price|price.*open/]],
  ['exitPrice', [/exit/, /sell price|out price|clos(e|ing) price|price.*close/]],
  ['outcome', [/outcome/, /result|status|won|win|\bw\/l\b/]],
  ['pair', [/pair|symbol|ticker/, /asset|coin|currency|market|instrument/]],
  ['notes', [/note/, /comment|journal|desc|remark/]],
];

/** Guesses which column holds what, best name first. A column is used once, apart from a shared date and time. */
export function detectColumns(headers: string[]): Record<string, number> {
  const names = headers.map(header => header.trim().toLowerCase().replace(/_/g, ' '));
  const found: Record<string, number> = {};
  COLUMNS.forEach(([field, patterns]) => {
    for (const pattern of patterns) {
      const index = names.findIndex((name, i) => pattern.test(name) && !Object.values(found).includes(i)
        && !(/Price$|stopLoss/.test(field) && /\b(date|time)\b/.test(name)));
      if (index !== -1) { found[field] = index; break; }
    }
  });
  if (found.time === undefined && found.date !== undefined) found.time = found.date;
  return found;
}
