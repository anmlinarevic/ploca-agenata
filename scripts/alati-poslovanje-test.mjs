// Alati za brojke (dohvati_mreze, dohvati_web, dohvati_prodaju, dohvati_financije), prava po tokenu i skripta prava-agenata.
// Bez wranglera: prave migracije na SQLite bazi, lažna Meta za mreže, ručni redovi za Search Console, prodaju i financije.
// Upotreba: node scripts/alati-poslovanje-test.mjs
import { createHash } from 'node:crypto';
import { d1, nova } from './d1-sqlite.mjs';
import { laznaMeta } from './lazna-meta.mjs';
import { sinkronizirajMetu } from '../packages/poslovanje/meta.js';
import { dodajRacun } from '../packages/poslovanje/racuni.js';
import { POSLOVANJE, MAX_ZNAKOVA } from '../apps/mcp/src/alati-poslovanje.js';
import mcp from '../apps/mcp/src/index.js';
import { PRESETI } from './preseti-alata.mjs';
import { provjeriPresete, sqlPrava } from './prava-agenata.mjs';

const ok = (c, m) => { if (!c) { console.error('PAO:', m); process.exitCode = 1; } else console.log('ok  ', m); };
const bacaAsync = async (f, re, m) => { try { await f(); ok(false, `${m} (nije bacilo grešku)`); } catch (e) { ok(re.test(e.message), `${m} (${e.message})`); } };
const alat = (ime) => POSLOVANJE.find((t) => t.name === ime);
const zovi = (ime, a = {}, tenantId = 't1') => alat(ime).run(a, { tenantId }, E);
const DAN = 86400000;
// Ploča računa datume po zagrebačkom vremenu (oko ponoći se razlikuju od UTC-a).
const iso = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zagreb' }).format(new Date(ms));
const danas = iso(Date.now());

const db = nova();
// Env kao na MCP-u: samo baza, bez ključeva Mete, Googlea i Parre. Fetch koji puca dokazuje da alati ništa ne zovu van.
const E = { DB: d1(db), TOKEN_PEPPER: 'papar' };
const praviFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new Error('alat je pokušao zvati van'); };

// ---------------- Mreže: podaci iz lažne Mete ----------------
const m = laznaMeta();
const s = await sinkronizirajMetu({ DB: E.DB, META_TOKEN: 't', META_ZAKUPAC: 't1', META_STRANICA: '555111' }, 't1', { fetchFn: m.fetchFn });
ok(s.ok, `lažna Meta sinkronizirana${s.ok ? '' : ` (${s.greska})`}`);
await dodajRacun(E.DB, 't1', { mreza: 'tiktok', naziv: '@piccolini.play', usluga: 'banneri' });

let r = await zovi('dohvati_mreze');
ok(r.racuni.length >= 2 && r.racuni.every((x) => ['facebook', 'instagram'].includes(x.mreza)), `svi Meta računi (${r.racuni.map((x) => x.naziv).join(', ')})`);
ok(r.razdoblje.dana === 28 && r.razdoblje.do === iso(Date.now() - DAN), `zadano 28 dana do jučer (${r.razdoblje.od} do ${r.razdoblje.do})`);
ok(r.bezBrojki?.some((x) => x.mreza === 'tiktok' && x.naziv === '@piccolini.play'), 'TikTok je naveden kao mreža bez brojki');
const ig = r.racuni.find((x) => x.mreza === 'instagram');
ok(ig.razdoblje.pregledi.vrijednost > 0 && ig.razdoblje.pregledi.dana > 0, `pregledi za razdoblje iz dnevnih brojki (${ig.razdoblje.pregledi.vrijednost})`);
ok(ig.pratitelji > 0 && Array.isArray(ig.uvidi) && typeof ig.kadObjaviti.uzorak === 'number', 'pratitelji, zaključci ploče i kad objaviti');
ok(ig.objave.length <= 8 && ig.objave.every((o) => 'lajkovi' in o && 'dijeljenja' in o && !('racun_id' in o)), `objave sa svim brojkama, najviše 8 (${ig.objave.length})`);
ok(!('niz' in ig) && r.savjet, 'bez odabranog računa nema dnevnog niza, ali je savjet kako ga dobiti');
ok(!('toplina' in ig) && !('kanali' in r) && !('graf' in ig), 'velike strukture ekrana (toplina, kanali, graf) ne idu agentu');

r = await zovi('dohvati_mreze', { racun: `@${ig.naziv.replace(/^@/, '').toUpperCase()}` });
ok(r.racuni.length === 1 && r.racuni[0].id === ig.id, 'jedan račun po nazivu (bez obzira na @ i velika slova)');
ok(r.racuni[0].niz.po === 'dan' && r.racuni[0].niz.redovi.length === 28, `dnevni niz za 28 dana (${r.racuni[0].niz.redovi.length})`);
r = await zovi('dohvati_mreze', { racun: ig.id, dana: 90 });
ok(r.racuni[0].niz.po === 'tjedan' && r.racuni[0].niz.redovi.length >= 13 && r.racuni[0].niz.redovi.length <= 14, `za 90 dana niz po tjednima (${r.racuni[0].niz.redovi.length})`);
const tj = r.racuni[0].niz.redovi;
ok(tj.reduce((x, t) => x + t.pregledi, 0) === r.racuni[0].razdoblje.pregledi.vrijednost, 'zbroj tjedana = pregledi razdoblja');
r = await zovi('dohvati_mreze', { mreza: 'facebook', objava: 0 });
ok(r.racuni.every((x) => x.mreza === 'facebook' && x.objave.length === 0), 'filter mreže i objava: 0');
r = await zovi('dohvati_mreze', { dana: 180, redoslijed: 'pregledi', objava: 50 });
const pr = r.racuni.find((x) => x.objave.length > 1)?.objave || [];
ok(pr.length > 1 && pr.every((o, i) => i === 0 || (pr[i - 1].pregledi ?? -1) >= (o.pregledi ?? -1)), 'redoslijed po pregledima');
await bacaAsync(() => zovi('dohvati_mreze', { racun: 'nepostojeci' }), /Nema računa.*Računi:/, 'nepoznat račun: popis postojećih');
await bacaAsync(() => zovi('dohvati_mreze', { od: danas, do: danas }), /najkasnije jučer/, 'razdoblje ne smije uključiti danas');
await bacaAsync(() => zovi('dohvati_mreze', { objava: 500 }), /objava/, 'previše objava');
await bacaAsync(() => zovi('dohvati_mreze', { redoslijed: 'lajkovi' }), /redoslijed/, 'nepoznat redoslijed');
r = await zovi('dohvati_mreze', {}, 't2');
ok(r.racuni.length === 0 && !r.bezBrojki, 'drugi zakupac ne vidi tuđe račune');

// Puno objava s dugim opisom: odgovor se skraćuje da stane agentu (izvršitelj reže na 20 000 znakova).
const ins = db.prepare(`INSERT INTO meta_objave (tenant_id, racun_id, kanal, id, vrsta, objavljeno, opis, poveznica, pregledi, doseg, lajkovi, komentari, spremanja, dijeljenja)
  VALUES ('t1', ?, ?, ?, 'reel', ?, ?, ?, ?, 10, 1, 1, 1, 1)`);
for (const x of (await zovi('dohvati_mreze')).racuni)
  for (let i = 0; i < 120; i++) ins.run(x.id, x.mreza, `${x.id}-v${i}`, new Date(Date.now() - (i + 1) * 2 * DAN).toISOString(), 'Opis objave s imenom djeteta i pričom o šivanju svakog slova posebno, dugačak do devedeset zn', `https://www.instagram.com/reel/${x.id}${i}/`, 100 + i);
r = await zovi('dohvati_mreze', { dana: 366, objava: 50 });
const duljina = JSON.stringify(r).length;
ok(duljina <= 20000 && r.skraceno, `veliki odgovor je skraćen (${duljina} znakova, granica ${MAX_ZNAKOVA})`);
ok(r.racuni.every((x) => x.objave.length >= 10 && x.objave.length < 50), `skraćuje se postupno, ne odmah na 3 (${r.racuni.map((x) => x.objave.length).join(', ')} objava po računu)`);

// ---------------- Web: Search Console redovi u bazi ----------------
const KRAJ = iso(Date.now() - 3 * DAN);
const dodaj = (d, k) => new Date(Date.parse(`${d}T12:00:00Z`) + k * DAN).toISOString().slice(0, 10);
for (let i = 0; i < 400; i++) db.prepare(`INSERT INTO gsc_dani (tenant_id, datum, klikovi, pojavljivanja, ctr, pozicija) VALUES ('t1', ?, ?, ?, 0.03, 9)`).run(dodaj(KRAJ, -i), 4, 120);
db.prepare(`INSERT INTO gsc_razdoblje (tenant_id, oznaka, od, do, klikovi, pojavljivanja, ctr, pozicija, azurirano) VALUES ('t1', 'zadnjih', ?, ?, 112, 3360, 0.033, 9.1, 'x'), ('t1', 'prethodnih', ?, ?, 90, 3000, 0.03, 10.2, 'x')`)
  .run(dodaj(KRAJ, -27), KRAJ, dodaj(KRAJ, -55), dodaj(KRAJ, -28));
const st = db.prepare(`INSERT INTO gsc_stavke (tenant_id, vrsta, kljuc, klikovi, pojavljivanja, ctr, pozicija, klikovi_prije, pojavljivanja_prije, pozicija_prije) VALUES ('t1', ?, ?, ?, ?, 0.03, ?, ?, 50, ?)`);
for (let i = 0; i < 30; i++) st.run('upit', `banner s imenom ${i}`, 30 - i, 300 - i, 4 + i / 2, 20 - i, 8 + i / 2);
for (let i = 0; i < 30; i++) st.run('stranica', `https://www.piccoliniplay.hr/stranica-${i}`, 30 - i, 300 - i, 5, null, null);
for (const z of ['hrv', 'svn', 'bih']) st.run('zemlja', z, 5, 100, 8, null, null);
db.prepare(`INSERT INTO gsc_url (tenant_id, url, presuda, pokrivenost, zadnje_puzanje) VALUES ('t1', 'https://www.piccoliniplay.hr/', 'PASS', 'Submitted and indexed', 'x'), ('t1', 'https://www.piccoliniplay.hr/cjenik', 'NEUTRAL', 'Crawled - currently not indexed', 'y')`).run();
db.prepare(`INSERT INTO gsc_sinkronizacija (tenant_id, svojstvo, do_datuma, zadnje, zadnje_uspjesno) VALUES ('t1', 'sc-domain:piccoliniplay.hr', ?, 'x', '2026-11-30T05:00:00Z')`).run(KRAJ);

let w = await zovi('dohvati_web');
ok(w.gsc.povezan === true && w.gsc.svojstvo === 'sc-domain:piccoliniplay.hr', 'Search Console je povezan iako MCP nema ključ (gleda se zadnja sinkronizacija)');
ok(w.zbroj.klikovi === 112 && w.promjene.klikovi === 24, `zbroj i promjena naspram prethodnih 28 dana (${w.promjene.klikovi} %)`);
ok(w.upiti.length === 20 && w.upiti[0].kljuc === 'banner s imenom 0' && w.upiti[0].pomak === 4, 'najviše 20 upita, najjači prvi, s pomakom pozicije');
ok(w.stranice.every((x) => x.kljuc.startsWith('/')), 'stranice bez domene');
ok(w.indeks.provjereno === 2 && w.indeks.nisuUIndeksu.length === 1 && w.indeks.nisuUIndeksu[0].url === '/cjenik', 'stranica izvan indeksa');
ok(w.niz.po === 'dan' && w.niz.redovi.length === 28 && !/zadnjih 28 dana, ne za/.test(w.napomena), 'zadano: dnevni niz za 28 dana, popisi točni');
w = await zovi('dohvati_web', { dana: 180, limit: 5 });
ok(w.razdoblje.dana === 180 && w.zbroj.klikovi === 720 && w.niz.po === 'tjedan', `180 dana: zbroj iz dnevnih brojki (${w.zbroj.klikovi}) i tjedni niz`);
ok(w.upiti.length === 5 && /zadnjih 28 dana, ne za traženo razdoblje/.test(w.napomena), 'za drugo razdoblje napomena da su popisi za 28 dana');
await bacaAsync(() => zovi('dohvati_web', { limit: 40 }), /limit/, 'prevelik limit');
w = await zovi('dohvati_web', {}, 't2');
ok(w.gsc.povezan === false && w.upiti.length === 0, 'drugi zakupac nema Search Console');

// ---------------- Prodaja i financije ----------------
for (const [od, b, i, izv] of [['2026-10-26', 5, 1, { instagram: 3, google: 2, preporuka: 1 }], ['2026-11-02', 6, 2, { instagram: 4, tiktok: 1, google: 3 }],
  ['2026-11-09', 7, 2, { instagram: 5, google: 4 }], ['2026-11-16', 10, 3, { instagram: 6, facebook: 2, google: 5 }]])
  db.prepare(`INSERT INTO tjedni (tenant_id, tjedan, od, upiti_banner, upiti_igraonica, izvori_json) VALUES ('t1', ?, ?, ?, ?, ?)`).run(`W${od}`, od, b, i, JSON.stringify(izv));
for (const [id, dp, stt, iznos, naziv, rac, pl, zp] of [[1, '2026-10-28', 'Accepted', 60, 'Banner s imenom', 1, 60, 60], [2, '2026-11-03', 'Accepted', 250, 'Soft play igraonica', 0, null, null],
  [3, '2026-11-12', 'Accepted', 80, 'Banner s imenom', 1, 40, 80], [4, '2026-11-18', 'Denied', 90, 'Banner s imenom', 0, null, null]])
  db.prepare(`INSERT INTO parra_ponude (tenant_id, id, broj, status, datum_ponude, isporuka_od, isporuka_do, iznos, valuta, stavke_json, racuni_json, placeno, za_platiti, sinkronizirano)
    VALUES ('t1', ?, ?, ?, ?, ?, ?, ?, 'EUR', ?, ?, ?, ?, '2026-11-25T00:00:00Z')`).run(id, `${id}-1-1`, stt, dp, dp, dp, iznos, JSON.stringify([{ naziv, kolicina: 1, jedinica: 'kom' }]), JSON.stringify(rac ? [{ id: 100 + id, broj: 'R', status: 'Issued' }] : []), pl, zp);

const p = await zovi('dohvati_prodaju', { od: '2026-10-26', do: '2026-11-22' });
ok(p.upiti.n === 36 && p.upiti.izvori.google === 14 && p.upiti.izvori.tiktok === 1, `upiti po izvoru (${p.upiti.n})`);
ok(p.ponude.poslane.n === 4 && p.razdoblje.tjedana === 4 && /Parra/.test(p.napomena), 'ponude iz Parre i napomena za agenta');
ok(!JSON.stringify(p).includes('kupac'), 'u prodaji nema podataka o kupcima');
await bacaAsync(() => zovi('dohvati_prodaju', { dana: 3 }), /7/, 'prodaja: najmanje 7 dana');

const f = await zovi('dohvati_financije', { od: '2026-10', do: '2026-11' });
ok(f.razdoblje.n === 2 && f.razdoblje.prihod === 60 + 250 + 80, `prihod po mjesecu isporuke (${f.razdoblje.prihod} €)`);
ok(f.troskovi.spojeno === false && /ne procjenjuj/.test(f.napomena), 'troškovi obrta nisu spojeni i agent to zna');
await bacaAsync(() => zovi('dohvati_financije', { mjeseci: 30 }), /mjeseci/, 'financije: najviše 24 mjeseca');

// ---------------- MCP: prava po tokenu ----------------
const hash = (t) => createHash('sha256').update('papar' + t).digest('hex');
const tokeni = { seo: PRESETI.seo, sadrzaj: PRESETI.sadrzaj, lokalno: PRESETI.lokalno, koordinator: '*' };
for (const [agent, alati] of Object.entries(tokeni))
  db.prepare(`INSERT INTO agent_tokeni (id, tenant_id, hash, agent, dopusteni_alati) VALUES (?, 't1', ?, ?, ?)`).run(`tok-${agent}`, hash(`pl_${agent}`), agent, alati);
const rpc = async (agent, method, params = {}) => (await (await mcp.fetch(new Request('https://mcp.test/mcp', {
  method: 'POST', headers: { authorization: `Bearer pl_${agent}`, 'content-type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
}), E)).json());
const imena = async (agent) => (await rpc(agent, 'tools/list')).result.tools.map((t) => t.name);
const NOVI = ['dohvati_mreze', 'dohvati_web', 'dohvati_prodaju', 'dohvati_financije'];
const ko = await imena('koordinator');
ok(NOVI.every((n) => ko.includes(n)), 'koordinator (*) vidi sva četiri nova alata');
const se = await imena('seo');
ok(se.includes('dohvati_web') && !se.includes('dohvati_mreze') && !se.includes('dohvati_financije'), 'SEO vidi Search Console, ne mreže ni financije');
const sa = await imena('sadrzaj');
ok(sa.includes('dohvati_mreze') && sa.includes('dohvati_web') && sa.includes('dohvati_objave') && !sa.includes('dohvati_financije'), 'Sadržaj vidi mreže, web i objave, ne financije');
const lo = await imena('lokalno');
ok(lo.includes('dohvati_prodaju') && lo.includes('dohvati_kalendar') && !lo.includes('dohvati_mreze'), 'Lokalno vidi prodaju i kalendar');
let o = await rpc('seo', 'tools/call', { name: 'dohvati_financije', arguments: {} });
ok(/Token ne dopušta alat/.test(o.error?.message || ''), 'SEO ne smije zvati financije');
o = await rpc('seo', 'tools/call', { name: 'dohvati_web', arguments: { limit: 3 } });
ok(!o.result.isError && JSON.parse(o.result.content[0].text).upiti.length === 3, 'SEO kroz MCP dobije Search Console');
o = await rpc('sadrzaj', 'tools/call', { name: 'dohvati_mreze', arguments: { racun: 'nema' } });
ok(o.result.isError && /Nema računa/.test(o.result.content[0].text), 'greška unosa vraća se agentu kao isError');

// ---------------- prava-agenata: postojeći tokeni dobivaju nove alate ----------------
ok(provjeriPresete().length === 0, 'svi alati iz preseta postoje na MCP-u');
ok(provjeriPresete({ x: 'dohvati_mreže' }).length === 1, 'tipfeler u presetu se otkrije');
const STARI = 'dohvati_registar,dohvati_izvjestaje,dodaj_aktivnost,spremi_izvjestaj';
db.prepare(`INSERT INTO agent_tokeni (id, tenant_id, hash, agent, dopusteni_alati) VALUES ('k1', 't1', 'h1', 'konkurencija', ?), ('k2', 't1', 'h2', 'konkurencija', ?), ('k3', 't1', 'h3', 'konkurencija', ?), ('k4', 't2', 'h4', 'konkurencija', ?)`)
  .run(STARI, STARI + ',dohvati_konkurente', STARI, STARI);
db.prepare(`UPDATE agent_tokeni SET opozvan = 1 WHERE id = 'k3'`).run();
db.exec(sqlPrava('t1'));
const alatiTokena = (id) => db.prepare(`SELECT dopusteni_alati AS a FROM agent_tokeni WHERE id = ?`).get(id).a;
ok(alatiTokena('k1') === PRESETI.konkurencija && alatiTokena('k2') === PRESETI.konkurencija, 'oba aktivna tokena konkurencije dobiju zadane alate');
ok(alatiTokena('k3') === STARI && alatiTokena('k4') === STARI, 'opozvan token i drugi zakupac se ne diraju');
ok(alatiTokena('tok-koordinator') === '*', 'koordinator s * ostaje *');
const audit = () => db.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE akcija = 'token_alati'`).get().n;
const n1 = audit();
ok(n1 === 2, `audit_log: jedan red po izmijenjenom tokenu (${n1})`);
db.exec(sqlPrava('t1'));
ok(audit() === n1, 'ponovno pokretanje ništa ne mijenja ni ne upisuje');

globalThis.fetch = praviFetch;
