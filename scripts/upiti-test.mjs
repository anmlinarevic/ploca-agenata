// Upiti: uvoz iz Gmail skripte, stanje, podsjetnik, red za slanje, oznake i brisanje. Izmišljeni podaci.
// Bez wranglera: prave migracije na SQLite bazi. Upotreba: node scripts/upiti-test.mjs
import { d1, nova } from './d1-sqlite.mjs';
import mcp from '../apps/mcp/src/index.js';
import dashboard from '../apps/dashboard/src/index.js';
import { pregledUpita, podaciIzNiti, obrisiStare } from '../packages/poslovanje/upiti.js';

const ok = (c, m) => { if (!c) { console.error('PAO:', m); process.exitCode = 1; } else console.log('ok  ', m); };
const db = nova();
db.exec(`INSERT INTO users (id, tenant_id, email, uloga) VALUES ('u1', 't1', 'vlasnik@primjer.hr', 'vlasnik'), ('u2', 't2', 'drugi@primjer.hr', 'vlasnik')`);
const E = { DB: d1(db), UPITI_KLJUC: 'kljuc', UPITI_ZAKUPAC: 't1', DEV_USER: '*' };

const skripta = async (tijelo, kljuc = 'kljuc') => {
  const r = await mcp.fetch(new Request('https://mcp.test/upiti', { method: 'POST', headers: { authorization: `Bearer ${kljuc}`, 'content-type': 'application/json' }, body: JSON.stringify(tijelo) }), E);
  return { status: r.status, d: await r.json() };
};
const ploca = async (put, tijelo, tko = 'vlasnik@primjer.hr') => {
  const r = await dashboard.fetch(new Request(`https://ploca.test${put}`, {
    method: tijelo ? 'POST' : 'GET', headers: { 'x-dev-user': tko, 'content-type': 'application/json' }, body: tijelo ? JSON.stringify(tijelo) : undefined,
  }), E);
  return { status: r.status, d: await r.json().catch(() => ({})) };
};

const prije = (dana) => new Date(Date.now() - dana * 86400000).toISOString();
const za = (dana) => new Date(Date.now() + dana * 86400000).toISOString().slice(0, 10);
const obrazac = (id, dana, termin) => ({ id, od: 'obrazac', kad: prije(dana), posiljatelj: 'Upit <upit@piccoliniplay.hr>', prima: 'piccoliniplay@gmail.com', prilozi: [],
  tekst: `Termin: ${termin}, 16:00 – 20:00\nMjesto: Primjer\nKontakt: Pero Primjer · pero@primjer.hr · 0911234567\nNapomena: proba` });
const ponuda = (id, dana) => ({ id, od: 'mi', kad: prije(dana), posiljatelj: 'piccoliniplay@gmail.com', prima: 'pero@primjer.hr', tekst: 'Poštovana,\n\nPonuda je u prilogu.', prilozi: ['Ponuda_1_Pero.pdf'] });
const nit = (id, termin, poruke) => ({ id, predmet: `Upit za igraonicu — ${termin}`, poruke });

const stari = podaciIzNiti('Novi upit za šivanje', [{ od: 'obrazac', tekst: 'name:\nAna Primjer\n\nemail:\nAna@Primjer.hr\n\nphone:\n0920000000\n\nservice:\npo-mjeri' }]);
ok(stari.ime === 'Ana Primjer' && stari.email === 'ana@primjer.hr' && stari.telefon === '0920000000' && stari.usluga === 'sivanje', 'stari obrazac: ime, e-mail, telefon, usluga');

ok((await skripta({ niti: [] }, 'krivi')).status === 401, 'bez pravog ključa nema pristupa');
const t = za(20);
const niti = [
  nit('nit-ponuda', t, [obrazac('m-00001', 12, t), ponuda('m-00002', 11)]),
  nit('nit-ceka', t, [obrazac('m-00003', 2, t)]),
  nit('nit-svjeza', t, [obrazac('m-00004', 3, t), ponuda('m-00005', 2)]),
  nit('nit-proslo', za(-3), [obrazac('m-00006', 12, za(-3)), ponuda('m-00007', 11)]),
];
let r = await skripta({ niti });
ok(r.status === 200 && r.d.upisano === 4 && r.d.zaSlanje.length === 0, 'uvoz četiri niti');
await skripta({ niti });
ok(db.prepare('SELECT COUNT(*) AS n FROM upit_poruke').get().n === 7, 'ponovni uvoz ne udvostručuje poruke');

let p = (await ploca('/api/upiti')).d;
const u = (id) => p.upiti.find((x) => x.id === id);
ok(u('nit-ceka').stanje === 'ceka_odgovor' && p.upiti[0].id === 'nit-ceka', 'neodgovoreni upit je na vrhu');
ok(u('nit-ponuda').stanje === 'ponuda' && u('nit-ponuda').podsjetnik, 'ponuda starija od 3 dana nudi podsjetnik');
ok(!u('nit-svjeza').podsjetnik && u('nit-proslo').stanje === 'proslo', 'svježa ponuda i prošli termin bez podsjetnika');
ok(u('nit-ponuda').prijedlog.startsWith('Poštovana,\n') && /20 eura/.test(u('nit-ponuda').prijedlog) && u('nit-ponuda').telefon === '0911234567', 'prijedlog obraća kao ponuda');
ok((await ploca('/api/upiti', null, 'drugi@primjer.hr')).d.upiti.length === 0, 'drugi zakupac ne vidi upite');
ok((await ploca('/api/upiti', null, 'nitko@primjer.hr')).status === 403, 'tko nije korisnik ploče nema pristup');
ok((await ploca('/api/upiti/nit-ponuda/posalji', { vrsta: 'podsjetnik', tekst: u('nit-ponuda').prijedlog }, 'drugi@primjer.hr')).status === 400, 'drugi zakupac ne može slati');

r = await ploca('/api/upiti/nit-ponuda/posalji', { vrsta: 'podsjetnik', tekst: u('nit-ponuda').prijedlog });
ok(r.status === 200, 'podsjetnik zakazan');
ok(/već čeka/.test((await ploca('/api/upiti/nit-ponuda/posalji', { vrsta: 'odgovor', tekst: 'Još jedna poruka kupcu' })).d.greska), 'ne može dvije odjednom');
r = await skripta({ preuzmi: true });
const s = r.d.zaSlanje[0];
ok(r.d.zaSlanje.length === 1 && s.prima === 'pero@primjer.hr' && s.nit === 'nit-ponuda' && s.zadnjaPoruka === 'm-00002' && s.predmet.startsWith('Re: '), 'skripta preuzima poruku');
ok((await skripta({ preuzmi: true })).d.zaSlanje.length === 0, 'preuzeta poruka se ne izdaje drugi put');
await skripta({ poslano: [{ id: s.id, ok: true }] });
p = (await ploca('/api/upiti')).d;
ok(u('nit-ponuda').slanja[0].status === 'poslano' && !u('nit-ponuda').podsjetnik, 'poslan podsjetnik se ne nudi ponovno');
ok(!db.prepare(`SELECT 1 FROM audit_log WHERE poslije_json LIKE '%Poštovana%' OR poslije_json LIKE '%primjer.hr%'`).get(), 'audit nema tekst ni adresu kupca');

await ploca('/api/upiti/nit-ceka/oznaka', { oznaka: 'otpalo' });
p = (await ploca('/api/upiti')).d;
ok(u('nit-ceka').stanje === 'otpalo', 'ručna oznaka');
await new Promise((res) => setTimeout(res, 5));
await skripta({ niti: [nit('nit-ceka', t, [obrazac('m-00003', 2, t), { id: 'm-00008', od: 'kupac', kad: new Date().toISOString(), tekst: 'Ipak bismo.', posiljatelj: 'pero@primjer.hr', prima: 'piccoliniplay@gmail.com', prilozi: [] }])] });
p = (await ploca('/api/upiti')).d;
ok(u('nit-ceka').stanje === 'ceka_odgovor', 'nova poruka kupca vraća upit na čekanje');

await ploca('/api/upiti/nit-svjeza/obrisi', {});
await skripta({ niti });
p = (await ploca('/api/upiti')).d;
const red = db.prepare(`SELECT * FROM upiti WHERE id = 'nit-svjeza'`).get();
ok(!u('nit-svjeza') && red.email === null && red.ime === null && !db.prepare(`SELECT 1 FROM upit_poruke WHERE upit_id = 'nit-svjeza'`).get(), 'obrisan upit nema podataka i ne uvozi se ponovno');

await skripta({ niti: [nit('nit-davna', za(-800), [obrazac('m-00009', 800, za(-800))])] });
ok(!db.prepare(`SELECT 1 FROM upiti WHERE id = 'nit-davna'`).get(), 'starije od dvije godine se ne uvozi');
await obrisiStare(E, 't1', new Date(Date.now() + 735 * 86400000));
ok((await pregledUpita(E, 't1')).upiti.length === 0 && db.prepare('SELECT COUNT(*) AS n FROM upit_poruke').get().n === 0, 'nakon dvije godine sve se briše');
