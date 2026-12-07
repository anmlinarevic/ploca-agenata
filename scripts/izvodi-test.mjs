// Izvodi žiro računa: upis preko MCP alata (provjera zbroja, tko smije) i zbroj na Financijama.
// Bez wranglera: prave migracije na SQLite bazi. Upotreba: node scripts/izvodi-test.mjs
import { createHash } from 'node:crypto';
import { d1, nova } from './d1-sqlite.mjs';
import mcp from '../apps/mcp/src/index.js';
import { pregledFinancija } from '../packages/poslovanje/financije.js';

const ok = (c, m) => { if (!c) { console.error('PAO:', m); process.exitCode = 1; } else console.log('ok  ', m); };
const db = nova();
const E = { DB: d1(db), TOKEN_PEPPER: 'papar' };
const sada = new Date('2026-12-07T10:00:00Z');
for (const [agent, t] of [['koordinator', 't1'], ['seo', 't1']])
  db.prepare('INSERT INTO agent_tokeni (id, tenant_id, hash, agent, dopusteni_alati) VALUES (?, ?, ?, ?, ?)')
    .run(`tok-${agent}`, t, createHash('sha256').update(`paparpl_${agent}`).digest('hex'), agent, '*');
const zovi = async (a, agent = 'koordinator') => {
  const o = await (await mcp.fetch(new Request('https://mcp.test/mcp', {
    method: 'POST', headers: { authorization: `Bearer pl_${agent}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'upisi_izvod', arguments: a } }),
  }), E)).json();
  return { greska: o.result.isError ? o.result.content[0].text : null, podaci: o.result.isError ? null : JSON.parse(o.result.content[0].text) };
};

let f = await pregledFinancija(E, 't1', sada);
ok(f.troskovi.spojeno === false && f.mjeseci.every((m) => m.izvod === null), 'bez upisa: izvodi nisu spojeni');

const travanj = { mjesec: '2026-04', stanjePocetak: 20, uplate: 260, troskovi: 1.41, stednja: 250, privatno: 0, stanjeKraj: 28.59, kategorije: { banka: 1.41 } };
const svibanj = { mjesec: '2026-05', stanjePocetak: 28.59, uplate: 240, troskovi: 18.36, stednja: 0, privatno: 100, stanjeKraj: 150.23, kategorije: { banka: 1.41, drzava: 16.95 } };
const srpanj = { mjesec: '2026-07', stanjePocetak: 247.62, uplate: 20, troskovi: 1.41, stednja: 200, privatno: 0, stanjeKraj: 66.21 };

ok(/Zbroj se ne slaže/.test((await zovi({ ...travanj, stanjeKraj: 29 })).greska), 'zbroj koji se ne slaže se odbija');
ok(/Kategorije daju/.test((await zovi({ ...travanj, kategorije: { banka: 1 } })).greska), 'kategorije moraju dati troškove');
ok(/Nepoznata kategorija/.test((await zovi({ ...travanj, kategorije: { hrana: 1.41 } })).greska), 'nepoznata kategorija');
ok(/budućnosti/.test((await zovi({ ...travanj, mjesec: '2099-01' })).greska), 'budući mjesec');
ok(/dvije decimale/.test((await zovi({ ...travanj, uplate: 260.001 })).greska), 'najviše dvije decimale');
ok(/samo koordinator/.test((await zovi(travanj, 'seo')).greska), 'drugi agent ne upisuje izvode');
ok(db.prepare('SELECT COUNT(*) AS n FROM izvodi_mjesecno').get().n === 0, 'odbijeni upisi ne ostavljaju trag u tablici');

for (const x of [travanj, svibanj, srpanj]) { const r = await zovi(x); ok(!r.greska && r.podaci.zamijenjen === false, `upisan ${x.mjesec}${r.greska ? ` (${r.greska})` : ''}`); }
ok((await zovi(travanj)).podaci.zamijenjen === true, 'ponovni upis zamjenjuje mjesec');
ok(db.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE akcija = 'upisi_izvod'`).get().n === 4, 'svaki upis ima red u audit_log');

f = await pregledFinancija(E, 't1', sada, { od: '2026-05', do: '2026-12' });
const t = f.troskovi;
ok(t.spojeno && t.uplate === 260 && t.troskovi === 19.77 && t.stednja === 200 && t.privatno === 100 && t.rezultat === 240.23, `zbroj razdoblja (${t.troskovi} €)`);
ok(t.kategorije.banka === 1.41 && t.kategorije.drzava === 16.95, 'zbroj po kategorijama');
ok(t.stednjaUkupno === 450 && t.stanje.mjesec === '2026-07' && t.stanje.iznos === 66.21, 'štednja ukupno broji i ranije mjesece, stanje je zadnje');
ok(t.nedostaju.join() === '2026-06,2026-08,2026-09,2026-10,2026-11' && t.zadnjiMjesec === '2026-07', `mjeseci bez izvoda (${t.nedostaju})`);
ok(f.ziro.od === '2026-04' && f.ziro.redovi.length === 3 && f.ziro.uplate === 520 && f.ziro.stednja === 450, 'žiro od prvog izvoda ne ovisi o razdoblju');
ok(f.mjeseci[0].izvod.privatno === 100 && f.mjeseci[1].izvod === null, 'izvod po mjesecu');
ok((await pregledFinancija(E, 't2', sada)).troskovi.spojeno === false, 'drugi zakupac ne vidi tuđe izvode');
