// POST /izvod: ključ, čitanje preko lažnog Claude API-ja, razvrstavanje, provjera stanja i upis. Bez wranglera.
import http from 'node:http';
import { d1, nova } from './d1-sqlite.mjs';
import { primiIzvod } from '../apps/izvrsitelj/src/izvod.js';
import { pregledFinancija } from '../packages/poslovanje/financije.js';
import { urediStavku, pripremiStavke, pravilaZakupca, upisStavki } from '../packages/poslovanje/troskovi.js';

const ok = (c, m) => { if (!c) { console.error('PAO:', m); process.exitCode = 1; } else console.log('ok  ', m); };
let prijepis, zahtjevi = [];
const server = http.createServer((req, res) => {
  let t = '';
  req.on('data', (x) => { t += x; });
  req.on('end', () => {
    zahtjevi.push(JSON.parse(t));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(prijepis) }], usage: { input_tokens: 10000, output_tokens: 1000 } }));
  });
});
await new Promise((r) => server.listen(0, r));

const db = nova();
db.prepare('UPDATE tenants SET postavke_json = ? WHERE id = ?').run(JSON.stringify({ izvodi: { ziro: '1111', tekuci: '2222', od: '2026-03' } }), 't1');
const E = { DB: d1(db), IZVOD_KLJUC: 'tajna', IZVOD_ZAKUPAC: 't1', ANTHROPIC_API_KEY: 'x', ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}` };
const pomoc = { postavke: async () => ({ limitUsd: 20 }), potroseno: async () => 0 };
const salji = async (tijelo, kljuc = 'tajna') => {
  const r = await primiIzvod(new Request('https://x/izvod', { method: 'POST', headers: { authorization: `Bearer ${kljuc}` }, body: JSON.stringify({ pdf: 'JVBERi0x', ...tijelo }) }), E, pomoc);
  return { kod: r.status, ...(await r.json()) };
};
const t = (opis, isplata, uplata, stanje, iban = '') => ({ datum: '2026-04-10', dobavljac: opis.split('; ').pop(), opis, iban_druge_strane: iban, isplata, uplata, stanje });
const BANKA = 'HPB d.d.';
const travanj = () => ({ ima_ziro: true, mjesec: '2026-04', stanje_pocetak: 20, stanje_kraj: 100, transakcije: [
  t('Placanje ponude 1/3', 0, 500, 520),
  t('UPLATA U GENIUS; fond', 250, 0, 270, 'HR1524020061300002779'),
  t(`KTNUE-u korist rn; ${BANKA}`, 0.35, 0, 269.65, 'HR4623900011070000029'),
  t('1449 doh.obrt-pauš.; Porez na dohodak', 16.95, 0, 252.7),
  t('A; VLASNIK', 100, 0, 152.7, 'HR00 2390 0013 0000 0222 2'),
  t('Narudžba; MAT TEXTILE D.O.O.; HR00-2222', 52.7, 0, 100),
], osobni_prijedlozi: [{ datum: '2026-04-03', dobavljac: 'Tiskara Primjer d.o.o.', iznos: 30 }, { datum: '2026-04-04', dobavljac: 'Nepoznata trgovina', iznos: 12.5 }] });

ok((await salji({}, 'kriva')).kod === 401 && zahtjevi.length === 0, 'krivi ključ: 401, bez poziva API-ja');
ok((await salji({ pdf: 'bm90IGEgcGRm' })).kod === 400, 'nije PDF');
ok((await salji({ mjesec: '2026-02' })).status === 'preskoceno' && zahtjevi.length === 0, 'mjesec prije početka: bez troška');

prijepis = travanj();
let r = await salji({ proba: true });
ok(r.status === 'proba' && r.uplate === 500 && r.stednja === 250 && r.privatno === 100 && r.troskovi === 70, `proba vraća zbrojeve (${JSON.stringify(r)})`);
ok(r.kategorije.banka === 0.35 && r.kategorije.drzava === 16.95 && r.kategorije.materijal === 52.7, 'troškovi po skupinama');
ok(db.prepare('SELECT COUNT(*) AS n FROM izvodi_mjesecno').get().n === 0, 'proba ništa ne upisuje');
const z = zahtjevi[0];
ok(z.messages[0].content[0].type === 'document' && z.output_config.format.type === 'json_schema' && /1111/.test(z.messages[0].content[1].text), 'API dobiva PDF, shemu i koji račun čitati');

r = await salji({ mjesec: '2026-04' });
ok(r.status === 'upisan' && r.mjesec === '2026-04', 'upisan travanj');
const red = db.prepare('SELECT * FROM izvodi_mjesecno').get();
ok(red.stanje_kraj === 100 && red.troskovi === 70, 'zbrojevi u bazi');
ok(!JSON.stringify(db.prepare('SELECT * FROM izvodi_mjesecno').all().concat(db.prepare('SELECT * FROM audit_log').all(), db.prepare('SELECT * FROM pokretanja').all())).includes('VLASNIK'), 'opisi transakcija se ne spremaju');
ok(db.prepare(`SELECT COUNT(*) AS n FROM pokretanja WHERE vrsta = 'izvod' AND trosak_usd > 0`).get().n === 2, 'trošak čitanja se bilježi');
const prije = zahtjevi.length;
ok((await salji({ mjesec: '2026-04' })).status === 'vec_upisan' && zahtjevi.length === prije, 'već upisan mjesec: bez troška');

// ---- stavke troškova ----
let d = (await pregledFinancija(E, 't1', new Date('2026-12-08T10:00:00Z'), { od: '2026-03', do: '2026-12' })).detalji;
ok(d.stavke.length === 3 && d.ukupno === 70 && d.ziro === 70 && d.privatno === 0, `troškovi sa žiro računa kao stavke (${d.ukupno})`);
ok(d.prijedlozi.length === 2 && d.prijedlozi.some((x) => x.kategorija === 'marketing'), 'prijedlozi s osobnog računa čekaju potvrdu i ne zbrajaju se');
ok(!d.stavke.some((x) => /HRd{10}/.test(x.dobavljac)), 'dobavljač bez IBAN-a');
const uredi = async (a) => { const r2 = await urediStavku(E, 't1', a, '2026-12-08T10:00:00Z'); await E.DB.batch(r2.naredbe); return r2; };
const [tiskara, trgovina] = ['Tiskara Primjer d.o.o.', 'Nepoznata trgovina'].map((n) => d.prijedlozi.find((x) => x.dobavljac === n));
await uredi({ id: tiskara.id, status: 'potvrdjeno', usluga: 'igraonica', zapamti: true });
const odb = await uredi({ id: trgovina.id, status: 'odbijeno' });
ok(!JSON.stringify([odb.prije, odb.poslije]).includes('trgovina'), 'u dnevnik izmjena ne ide dobavljač');
const red2 = db.prepare('SELECT * FROM troskovi_stavke WHERE id = ?').get(trgovina.id);
ok(red2.dobavljac === null && red2.iznos === null && red2.datum === null, 'odbijena stavka gubi naziv, iznos i datum');
d = (await pregledFinancija(E, 't1', new Date('2026-12-08T10:00:00Z'), { od: '2026-03', do: '2026-12' })).detalji;
ok(d.ukupno === 100 && d.privatno === 30 && d.poUsluzi.igraonica.troskovi === 30 && d.prijedlozi.length === 0, 'potvrđeno ulazi u zbroj i po usluzi');
const ziro = d.stavke.find((x) => x.izvor === 'ziro');
await urediStavku(E, 't1', { id: ziro.id, status: 'odbijeno' }, 'x').then(() => ok(false, 'žiro stavka se ne odbija'), (e) => ok(/osobnog računa/.test(e.message), 'stavka sa žiro računa se ne može odbiti'));
await urediStavku(E, 't2', { id: ziro.id, usluga: 'sivanje' }, 'x').then(() => ok(false, 'drugi zakupac'), (e) => ok(/ne postoji/.test(e.message), 'drugi zakupac ne dira tuđe stavke'));
const novi = await pripremiStavke('2026-05', [{ izvor: 'privatno', datum: '2026-05-02', dobavljac: 'TISKARA PRIMJER', iznos: 9, kategorija: 'ostalo' }], await pravilaZakupca(E, 't1'));
ok(novi[0].usluga === 'igraonica' && novi[0].kategorija === 'marketing' && novi[0].status === 'predlozeno', 'pravilo dobavljača vrijedi za novu stavku, koja i dalje čeka potvrdu');
const dvije = await pripremiStavke('2026-05', [1, 2].map(() => ({ izvor: 'ziro', datum: '2026-05-02', dobavljac: 'HPB', iznos: 0.35, kategorija: 'banka' })));
await E.DB.batch(upisStavki(E, 't1', [...dvije, ...dvije], 'x'));
ok(db.prepare("SELECT COUNT(*) AS n FROM troskovi_stavke WHERE mjesec = '2026-05'").get().n === 2, 'dvije iste naknade ostaju dvije, a ponovni upis ih ne udvostručuje');

db.prepare(`INSERT INTO parra_ponude (tenant_id, id, broj, status, datum_ponude, isporuka_od, isporuka_do, iznos, valuta, stavke_json, racuni_json, placeno, za_platiti, sinkronizirano)
  VALUES ('t1', 1, '1-1-1', 'Accepted', '2026-04-01', '2026-04-20', '2026-04-20', 120, 'EUR', ?, ?, 120, 120, '2026-12-08T00:00:00Z')`)
  .run(JSON.stringify([{ naziv: 'Soft play igraonica', kolicina: 1, jedinica: 'kom' }]), JSON.stringify([{ id: 1, broj: 'R', status: 'Issued' }]));
d = (await pregledFinancija(E, 't1', new Date('2026-12-08T10:00:00Z'), { od: '2026-03', do: '2026-12' })).detalji;
ok(d.poUsluzi.igraonica.naplaceno === 120 && d.poUsluzi.igraonica.razlika === 90, `naplaćeno po usluzi i razlika (${JSON.stringify(d.poUsluzi.igraonica)})`);

const usko = (await pregledFinancija(E, 't1', new Date('2026-12-08T10:00:00Z'), { od: '2026-06', do: '2026-12' })).detalji;
ok(usko.ukupno === 0 && usko.stavke.length === 0 && usko.poUsluzi.igraonica.naplaceno === 0, 'razdoblje filtrira stavke i naplaćeno');

prijepis = { ...travanj(), mjesec: '2026-05', stanje_pocetak: 100, stanje_kraj: 600, transakcije: [t('uplata', 0, 500, 999)] };
r = await salji({ mjesec: '2026-05' });
ok(r.kod === 200 && r.status === 'nije_upisan' && /Stanje se ne slaže/.test(r.razlog), 'stanje koje se ne slaže se ne upisuje');
ok(db.prepare(`SELECT ceka_tebe FROM odluke WHERE agent = 'financije'`).all().length === 1, 'vlasnik dobiva stavku „Čeka tebe”');
prijepis = { ...travanj(), mjesec: '2026-05' };
ok(/ne nastavlja prethodni/.test((await salji({})).razlog), 'početno stanje mora nastaviti prethodni mjesec');
prijepis = { ima_ziro: false, mjesec: '2026-06', stanje_pocetak: 0, stanje_kraj: 0, transakcije: [] };
ok(/nije nađen račun/.test((await salji({})).razlog), 'PDF bez žiro računa');
server.close();
