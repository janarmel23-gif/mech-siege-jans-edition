// ============================================================================
// Storage. All data is held in memory and written out in batches, either to a
// Google Sheet (when credentials are configured) or to ./data/db.json.
// Google Sheets is slow and rate-limited, so it is never used as a live DB.
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { JWT } from 'google-auth-library';

export type ColType = 's' | 'n' | 'j';
export interface TableDef { name: string; cols: [string, ColType][] }
export type Row = { id: string; [k: string]: any };

export class Table {
  def: TableDef;
  rows = new Map<string, Row>();
  dirty = new Set<string>();
  constructor(def: TableDef) { this.def = def; }
  get(id: string) { return this.rows.get(id); }
  set(row: Row) { this.rows.set(row.id, row); this.dirty.add(row.id); }
  touch(id: string) { if (this.rows.has(id)) this.dirty.add(id); }
  all() { return [...this.rows.values()]; }
}

export const TABLES: TableDef[] = [
  { name: 'Accounts', cols: [['id', 's'], ['username', 's'], ['hash', 's'], ['salt', 's'], ['tokens', 'j'], ['created', 'n'], ['email', 's'], ['emailOk', 'n']] },
  { name: 'Players', cols: [['id', 's'], ['username', 's'], ['core', 'n'], ['trophies', 'n'], ['xpLevel', 'n'], ['alliance', 's'], ['lastActive', 'n'], ['friends', 'j'], ['reqs', 'j'], ['state', 'j']] },
  { name: 'Battles', cols: [['id', 's'], ['time', 'n'], ['kind', 's'], ['attacker', 's'], ['attackerName', 's'], ['defender', 's'], ['defenderName', 's'], ['stars', 'n'], ['pct', 'n'], ['trophies', 'n'], ['loot', 'j'], ['replay', 'j']] },
  { name: 'Chat', cols: [['id', 's'], ['time', 'n'], ['channel', 's'], ['from', 's'], ['fromName', 's'], ['text', 's'], ['kind', 's'], ['payload', 'j']] },
  { name: 'Alliances', cols: [['id', 's'], ['name', 's'], ['data', 'j']] },
  { name: 'Payments', cols: [['id', 's'], ['user', 's'], ['username', 's'], ['pack', 's'], ['gems', 'n'], ['amount', 'n'], ['status', 's'], ['session', 's'], ['created', 'n'], ['paid', 'n'], ['payment', 's']] },
];

const CELL_LIMIT = 49000;

function encode(row: Row, def: TableDef): (string | number)[] {
  return def.cols.map(([c, t]) => {
    const v = row[c];
    if (v === undefined || v === null) return '';
    if (t === 'j') {
      let s = JSON.stringify(v);
      if (s.length > CELL_LIMIT) {
        if (def.name === 'Battles' && c === 'replay') s = '';
        else console.warn(`[store] ${def.name}.${c} for ${row.id} is ${s.length} chars, over the Google Sheets cell limit`);
      }
      return s;
    }
    if (t === 'n') return Number(v) || 0;
    return String(v);
  });
}
function decode(vals: any[], def: TableDef): Row {
  const r: any = {};
  def.cols.forEach(([c, t], i) => {
    const v = vals[i];
    if (t === 'j') { try { r[c] = v === '' || v === undefined ? null : JSON.parse(String(v)); } catch { r[c] = null; } }
    else if (t === 'n') r[c] = Number(v) || 0;
    else r[c] = v === undefined || v === null ? '' : String(v);
  });
  return r as Row;
}

export interface Backend { name: string; load(t: Table[]): Promise<void>; flush(t: Table[]): Promise<void>; interval: number }

export class FileBackend implements Backend {
  name = 'file';
  interval = 2000;
  file: string;
  constructor(file: string) { this.file = file; }
  async load(tables: Table[]) {
    if (!fs.existsSync(this.file)) return;
    const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    for (const t of tables) for (const r of data[t.def.name] ?? []) t.rows.set(r.id, r);
  }
  async flush(tables: Table[]) {
    if (!tables.some(t => t.dirty.size)) return;
    const out: Record<string, Row[]> = {};
    for (const t of tables) { out[t.def.name] = t.all(); t.dirty.clear(); }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(out));
    fs.renameSync(tmp, this.file);
  }
}

export class SheetsBackend implements Backend {
  name = 'google-sheets';
  interval = 8000;
  client: JWT;
  sheetId: string;
  rowIndex = new Map<string, Map<string, number>>();
  constructor(sheetId: string, email: string, key: string) {
    this.sheetId = sheetId;
    this.client = new JWT({ email, key: key.replace(/\\n/g, '\n'), scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  }
  url(p: string) { return `https://sheets.googleapis.com/v4/spreadsheets/${this.sheetId}${p}`; }
  async req(method: string, p: string, data?: any) {
    const res = await this.client.request({ url: this.url(p), method: method as any, data });
    return res.data as any;
  }
  colLetter(n: number) { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
  async load(tables: Table[]) {
    const meta = await this.req('GET', '?fields=sheets.properties.title');
    const have = new Set<string>((meta.sheets ?? []).map((s: any) => s.properties.title));
    const missing = tables.filter(t => !have.has(t.def.name));
    if (missing.length) {
      await this.req('POST', ':batchUpdate', { requests: missing.map(t => ({ addSheet: { properties: { title: t.def.name } } })) });
      for (const t of missing) {
        const last = this.colLetter(t.def.cols.length - 1);
        await this.req('PUT', `/values/${encodeURIComponent(`${t.def.name}!A1:${last}1`)}?valueInputOption=RAW`, { values: [t.def.cols.map(c => c[0])] });
      }
    }
    for (const t of tables) {
      const last = this.colLetter(t.def.cols.length - 1);
      const data = await this.req('GET', `/values/${encodeURIComponent(`${t.def.name}!A1:${last}`)}?valueRenderOption=UNFORMATTED_VALUE`);
      const [header = [], ...rows] = (data.values ?? []) as any[][];
      // columns added in a newer version get their titles written into the header row
      if (t.def.cols.some(([c], i) => header[i] !== c)) {
        await this.req('PUT', `/values/${encodeURIComponent(`${t.def.name}!A1:${last}1`)}?valueInputOption=RAW`, { values: [t.def.cols.map(c => c[0])] });
      }
      const idx = new Map<string, number>();
      rows.forEach((vals: any[], i: number) => {
        if (!vals[0]) return;
        const r = decode(vals, t.def);
        t.rows.set(r.id, r);
        idx.set(r.id, i + 2);
      });
      this.rowIndex.set(t.def.name, idx);
    }
  }
  async flush(tables: Table[]) {
    const updates: { range: string; values: any[][] }[] = [];
    const appends: { t: Table; ids: string[] }[] = [];
    for (const t of tables) {
      if (!t.dirty.size) continue;
      const idx = this.rowIndex.get(t.def.name)!;
      const last = this.colLetter(t.def.cols.length - 1);
      const newIds: string[] = [];
      for (const id of t.dirty) {
        const r = t.rows.get(id);
        if (!r) continue;
        const row = idx.get(id);
        if (row) updates.push({ range: `${t.def.name}!A${row}:${last}${row}`, values: [encode(r, t.def)] });
        else newIds.push(id);
      }
      t.dirty.clear();
      if (newIds.length) appends.push({ t, ids: newIds });
    }
    try {
      if (updates.length) await this.req('POST', '/values:batchUpdate', { valueInputOption: 'RAW', data: updates });
      for (const { t, ids } of appends) {
        const last = this.colLetter(t.def.cols.length - 1);
        const res = await this.req('POST', `/values/${encodeURIComponent(`${t.def.name}!A1:${last}1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
          { values: ids.map(id => encode(t.rows.get(id)!, t.def)) });
        const m = /![A-Z]+(\d+):/.exec(res?.updates?.updatedRange ?? '');
        if (m) { const start = Number(m[1]); const idx = this.rowIndex.get(t.def.name)!; ids.forEach((id, i) => idx.set(id, start + i)); }
      }
    } catch (e: any) {
      console.error('[store] Google Sheets write failed, will retry:', e?.message ?? e);
      for (const u of updates) { const [name] = u.range.split('!'); const t = tables.find(x => x.def.name === name); const id = String(u.values[0][0]); t?.dirty.add(id); }
      for (const { t, ids } of appends) for (const id of ids) if (!this.rowIndex.get(t.def.name)!.has(id)) t.dirty.add(id);
    }
  }
}

export class Store {
  tables: Record<string, Table> = {};
  backend: Backend;
  flushing = false;
  constructor(backend: Backend) {
    this.backend = backend;
    for (const d of TABLES) this.tables[d.name] = new Table(d);
  }
  get accounts() { return this.tables.Accounts; }
  get players() { return this.tables.Players; }
  get battles() { return this.tables.Battles; }
  get chat() { return this.tables.Chat; }
  get alliances() { return this.tables.Alliances; }
  get payments() { return this.tables.Payments; }
  async init() {
    await this.backend.load(Object.values(this.tables));
    setInterval(() => this.flush(), this.backend.interval).unref();
  }
  async flush() {
    if (this.flushing) return;
    this.flushing = true;
    try { await this.backend.flush(Object.values(this.tables)); } catch (e: any) { console.error('[store] flush failed', e?.message ?? e); }
    finally { this.flushing = false; }
  }
}

export function makeStore(): Store {
  const id = process.env.GOOGLE_SHEET_ID, email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL, key = process.env.GOOGLE_PRIVATE_KEY;
  if (id && email && key) return new Store(new SheetsBackend(id, email, key));
  if (process.env.RENDER) console.warn('[store] WARNING: saving to a local file on Render. Its disk is wiped on every restart, so accounts will be lost. Set GOOGLE_SHEET_ID, GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_PRIVATE_KEY (see README, "Google Sheets setup").');
  return new Store(new FileBackend(path.resolve('data', 'db.json')));
}
