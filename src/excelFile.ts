// Reads the cells of an Excel file (.xlsx), which is a zip of XML files.

async function unzip(buffer: ArrayBuffer): Promise<(name: string) => Promise<string | null>> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a zip file');
  const files = new Map<string, { method: number; size: number; at: number }>();
  for (let i = 0, at = view.getUint32(end + 16, true); i < view.getUint16(end + 10, true); i++) {
    const nameLength = view.getUint16(at + 28, true);
    files.set(new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)).replace(/\\/g, '/').replace(/^\//, ''), {
      method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), at: view.getUint32(at + 42, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return async name => {
    const file = files.get(name);
    if (!file) return null;
    const start = file.at + 30 + view.getUint16(file.at + 26, true) + view.getUint16(file.at + 28, true);
    const data = bytes.slice(start, start + file.size);
    if (file.method === 0) return new TextDecoder().decode(data);
    return new Response(new Response(data).body!.pipeThrough(new DecompressionStream('deflate-raw'))).text();
  };
}

const parseXml = (text: string) => new DOMParser().parseFromString(text, 'text/xml');
const all = (node: Document | Element, name: string) => [...node.getElementsByTagNameNS('*', name)];
/** "BC12" is column 54. */
const columnOf = (reference: string) => [...reference.replace(/\d/g, '')].reduce((sum, c) => sum * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** Excel counts days since 1900 and knows from the look of a cell that it is a date. */
function readDateStyles(styles: string | null): Set<number> {
  if (!styles) return new Set();
  const page = parseXml(styles);
  const own = new Map(all(page, 'numFmt').map(f => [Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') ?? '']));
  const isDate = (id: number) => (id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /[ymdhs]/i.test((own.get(id) ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''));
  const [formats] = all(page, 'cellXfs');
  return new Set(formats ? all(formats, 'xf').flatMap((xf, i) => (isDate(Number(xf.getAttribute('numFmtId'))) ? [i] : [])) : []);
}
const toDate = (serial: number): string => new Date(Math.round((serial - 25569) * 86_400) * 1000).toISOString().slice(0, 19).replace('T', ' ');

/** The rows of every sheet, one after another. */
export async function readSpreadsheet(buffer: ArrayBuffer): Promise<string[][]> {
  const read = await unzip(buffer);
  const shared = await read('xl/sharedStrings.xml');
  const texts = shared ? all(parseXml(shared), 'si').map(si => all(si, 't').map(t => t.textContent ?? '').join('')) : [];
  const dateStyles = readDateStyles(await read('xl/styles.xml'));
  const rows: string[][] = [];
  const links = await read('xl/_rels/workbook.xml.rels');
  const sheets = links
    ? all(parseXml(links), 'Relationship').filter(r => /\/worksheet$/.test(r.getAttribute('Type') ?? '')).map(r => r.getAttribute('Target')!.replace(/^\/?(xl\/)?/, 'xl/')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    : ['xl/worksheets/sheet1.xml'];
  for (const name of sheets) {
    const sheet = await read(name);
    if (!sheet) continue;
    all(parseXml(sheet), 'row').forEach(row => {
      const cells: string[] = [];
      all(row, 'c').forEach((cell, i) => {
        const type = cell.getAttribute('t');
        const value = all(cell, 'v')[0]?.textContent ?? '';
        const reference = cell.getAttribute('r');
        const text = type === 's' ? texts[Number(value)] ?? '' : type === 'inlineStr' ? all(cell, 't').map(t => t.textContent ?? '').join('')
          : value !== '' && !type && dateStyles.has(Number(cell.getAttribute('s') ?? 0)) ? toDate(Number(value)) : value;
        cells[reference ? columnOf(reference) : i] = text.trim();
      });
      const full = Array.from(cells, cell => cell ?? '');
      if (full.some(Boolean)) rows.push(full);
    });
  }
  return rows;
}
