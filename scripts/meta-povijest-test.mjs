// Mreže po razdoblju: povlačenje dnevnih pregleda i dosega u komadima do godine dana, zbrojevi i usporedba, meki pad kad Meta metriku ne daje.
// Bez wranglera: prave migracije na SQLite bazi i lažna Meta. Upotreba: node scripts/meta-povijest-test.mjs
import { d1, nova } from './d1-sqlite.mjs';
import { laznaMeta, vrijednostDana } from './lazna-meta.mjs';
import { sinkronizirajMetu, pregledMreza, razdobljeMreza, danIzKrajaDana, savjetZaStranicu } from '../packages/poslovanje/meta.js';
import { dodajRacun, popisRacuna } from '../packages/poslovanje/racuni.js';

let pali = 0;
const ok = (c, m) => { if (!c) { console.error('PAO:', m); pali++; process.exitCode = 1; } else console.log('ok  ', m); };
const baca = (f, re, m) => { try { f(); ok(false, `${m} (nije bacilo grešku)`); } catch (e) { ok(re.test(e.message), `${m} (${e.message})`); } };

const sada = new Date('2026-11-25T10:00:00Z'), danas = '2026-11-25';
const dod = (iso, k) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
const dan = (iso) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86400000);
const raspon = (od, doD) => { const l = []; for (let d = od; d <= doD; d = dod(d, 1)) l.push(d); return l; };

ok(danIzKrajaDana('2026-11-26T08:00:00+0000') === '2026-11-25', 'end_time je kraj dana: 26. 11. u 08:00 znači 25. 11.');
let r = razdobljeMreza({}, danas); ok(r.dana === 28 && r.do === '2026-11-24', 'zadano 28 dana do jučer');
r = razdobljeMreza({ dana: '1' }, danas); ok(r.od === '2026-11-24' && r.do === '2026-11-24', '1 dan = jučer');
baca(() => razdobljeMreza({ od: '2026-11-01', do: '2026-11-25' }, danas), /najkasnije jučer/, 'kraj danas');
baca(() => razdobljeMreza({ dana: '400' }, danas), /1 do 366/, 'predugo');

const db = nova(); const m = laznaMeta();
const E = { DB: d1(db), META_TOKEN: 't', META_ZAKUPAC: 't1', META_STRANICA: '555111' };
const sync = () => sinkronizirajMetu(E, 't1', { fetchFn: m.fetchFn, sada: () => sada });

// ---- prvi krug: najnoviji prozor + dva starija (90 dana) ----
let s = await sync();
ok(s.ok, `prvi krug uspio${s.ok ? '' : ` (${s.greska})`}`);
let rac = await popisRacuna(E.DB, 't1');
const ig = rac.find((x) => x.mreza === 'instagram'), fb = rac.find((x) => x.mreza === 'facebook');
const brojDana = (id, mjera) => db.prepare(`SELECT COUNT(*) AS n, MIN(datum) AS od, MAX(datum) AS do FROM brojke_dan WHERE racun_id = ? AND mjera = ?`).get(id, mjera);
let c = brojDana(ig.id, 'doseg');
ok(c.n === 90 && c.do === '2026-11-24' && c.od === dod('2026-11-24', -89), `Instagram: 90 dana dosega iz dnevnog niza (${c.od} do ${c.do})`);
ok(brojDana(fb.id, 'pregledi').n === 90 && brojDana(fb.id, 'doseg').n === 90, 'Facebook: pregledi i doseg po 90 dana (zahtjevi dan po dan ne jedu povijest nizova)');
// Instagram pregledi: Meta ih daje samo kao zbroj razdoblja, pa dan po dan, od najnovijeg dana unatrag.
c = brojDana(ig.id, 'pregledi');
ok(c.n > 3 && c.do === '2026-11-24' && c.od === dod('2026-11-24', -(c.n - 1)), `Instagram pregledi: ${c.n} najnovijih dana bez rupa (${c.od} do ${c.do})`);
ok(m.stanje.poDanu === c.n, `jedan zahtjev po danu (${m.stanje.poDanu})`);
const tocan = db.prepare(`SELECT vrijednost FROM brojke_dan WHERE racun_id = ? AND mjera = 'pregledi' AND datum = '2026-11-20'`).get(ig.id).vrijednost;
ok(tocan === vrijednostDana('views', dan('2026-11-20'), 1), 'dan je pravilno pripisan (end_time minus dan), vrijednost točno za 20. 11.');
const red = db.prepare(`SELECT povijest_dnevno_od AS o, dnevno_greska AS g FROM racuni WHERE id = ?`).get(ig.id);
ok(red.o === '2026-08-27' && red.g === null, `kursor povijesti: ${red.o}`);

// ---- ostali krugovi dovlače povijest do godine dana ----
for (let i = 0; i < 5; i++) await sync();   // 90 dana u prvom krugu + po 60 u svakom idućem: za godinu treba šest krugova (oko 1,5 dana uz osvježavanje svakih 6 sati)
c = brojDana(ig.id, 'doseg');
ok(c.n === 365 && c.od === dod(danas, -365), `nakon nekoliko krugova: 365 dana dosega (${c.od} do ${c.do})`);
let krugova = 6;
while (brojDana(ig.id, 'pregledi').n < 365 && krugova < 80) { await sync(); krugova++; }
c = brojDana(ig.id, 'pregledi');
ok(c.n === 365 && c.od === dod(danas, -365) && krugova <= 40, `Instagram pregledi dan po dan: godina dana nakon ${krugova} krugova (uz jednu stranicu)`);
ok(db.prepare(`SELECT povijest_dnevno_od AS o FROM racuni WHERE id = ?`).get(ig.id).o === dod(danas, -365), 'kursor je na početku godine');
const prije = m.stanje.dnevnihZahtjeva;
await sync();
ok(m.stanje.dnevnihZahtjeva - prije === 3, `kad je povijest gotova, krug traži samo zadnjih 30 dana (${m.stanje.dnevnihZahtjeva - prije} zahtjeva: Instagram doseg, Facebook pregledi i doseg)`);
const poDanuPrije = m.stanje.poDanu;
await sync();
ok(m.stanje.poDanu - poDanuPrije === 3, `kad su pregledi popunjeni, krug osvježava samo zadnja 3 dana (${m.stanje.poDanu - poDanuPrije})`);
ok(brojDana(ig.id, 'pregledi').n === 365, 'ponovni krug ne duplicira dane');

// ---- pregled po razdoblju ----
const zbroj = (skala, metrika, od, doD) => raspon(od, doD).reduce((x, d) => x + vrijednostDana(metrika, dan(d), skala), 0);
let p = await pregledMreza(E, 't1', sada, { dana: '28' });
let pi = p.racuni.find((x) => x.id === ig.id).razdoblje;
const od28 = dod('2026-11-24', -27);
ok(pi.pregledi.vrijednost === zbroj(1, 'views', od28, '2026-11-24') && pi.pregledi.dana === 28 && pi.serija.length === 28, 'Instagram: pregledi za 28 dana iz dnevnih brojki');
ok(pi.doseg.vrijednost === zbroj(1, 'reach', od28, '2026-11-24'), 'doseg je zbroj dnevnog dosega');
const pret = zbroj(1, 'views', dod(od28, -28), dod(od28, -1));
ok(pi.pregledi.prethodno === pret && pi.pregledi.promjena === Math.round((pi.pregledi.vrijednost - pret) / pret * 100), 'usporedba s prethodnih 28 dana');
ok(p.razdoblje.od === od28 && p.razdoblje.do === '2026-11-24' && p.kanali.instagram.pratitelji === 1284, 'razdoblje u odgovoru, a stari oblik ostaje');
p = await pregledMreza(E, 't1', sada, { dana: '365' });
pi = p.racuni.find((x) => x.id === ig.id).razdoblje;
ok(pi.pregledi.dana === 365 && pi.serija.length === 365 && pi.pregledi.prethodno === null && pi.pregledi.promjena === null, 'godina dana: nema usporedbe jer prethodno razdoblje nije učitano');
p = await pregledMreza(E, 't1', sada, { dana: '1' });
pi = p.racuni.find((x) => x.id === ig.id).razdoblje;
ok(pi.pregledi.vrijednost === vrijednostDana('views', dan('2026-11-24'), 1) && pi.pregledi.prethodno === vrijednostDana('views', dan('2026-11-23'), 1), '1 dan = jučer, usporedba s prethodnim danom');
p = await pregledMreza(E, 't1', sada, { od: '2026-03-01', do: '2026-05-31' });
pi = p.racuni.find((x) => x.id === ig.id).razdoblje;
ok(pi.pregledi.vrijednost === zbroj(1, 'views', '2026-03-01', '2026-05-31') && pi.pregledi.dana === 92, 'prilagođeno od-do');
ok(pi.objaveBroj === 0 && pi.objaveDostupnoOd, 'objave u razdoblju se broje samo iz spremljenih, a ekran zna od kad ih ima');
p = await pregledMreza(E, 't1', sada);
ok(p.razdoblje === null && p.racuni[0].razdoblje === undefined, 'bez upita nema bloka razdoblja (stari ekran)');
await pregledMreza(E, 't1', sada, { dana: 'x' }).then(() => ok(false, 'neispravan upit'), (e) => ok(/1 do 366/.test(e.message), 'neispravan upit iz API-ja'));

// ---- Meta ne daje metriku kao dnevni niz: meki pad ----
const db2 = nova(); const m2 = laznaMeta(); m2.stanje.bezViewsDnevno = true;
const E2 = { DB: d1(db2), META_TOKEN: 't', META_ZAKUPAC: 't1', META_STRANICA: '555111' };
s = await sinkronizirajMetu(E2, 't1', { fetchFn: m2.fetchFn, sada: () => sada });
const ig2 = (await popisRacuna(E2.DB, 't1')).find((x) => x.mreza === 'instagram');
ok(s.ok && s.upozorenja.some((u) => /Dnevne brojke \(instagram\)/.test(u) && /views/.test(u)), 'krug uspijeva, upozorenje kaže da Meta ne daje dnevne preglede');
const red2 = db2.prepare(`SELECT dnevno_greska AS g FROM racuni WHERE id = ?`).get(ig2.id);
ok(/views/.test(red2.g), 'račun pamti zašto nema dnevnih pregleda');
ok(db2.prepare(`SELECT COUNT(*) AS n FROM brojke_dan WHERE racun_id = ? AND mjera = 'doseg'`).get(ig2.id).n === 90 && db2.prepare(`SELECT COUNT(*) AS n FROM brojke_dan WHERE racun_id = ? AND mjera = 'pregledi'`).get(ig2.id).n === 0, 'doseg se učitava (90 dana), a pregledi ne');
ok(m2.stanje.poDanu === 1, `nakon odbijenog dana ostali se ne traže uzalud (${m2.stanje.poDanu} zahtjev)`);
const p2 = await pregledMreza(E2, 't1', sada, { dana: '28' });
const pi2 = p2.racuni.find((x) => x.id === ig2.id).razdoblje;
ok(pi2.pregledi.vrijednost === null && pi2.doseg.vrijednost !== null && /views/.test(pi2.dnevnoGreska), 'ekran dobiva doseg, a za preglede razlog zašto ih nema');

// ---- dvije stranice u jednom krugu: pregledi dan po dan ne smiju ostaviti drugu stranicu bez zahtjeva ----
const db3 = nova(); const m3 = laznaMeta();
const E3 = { DB: d1(db3), META_TOKEN: 't', META_ZAKUPAC: 't1', META_STRANICA: '555111' };
await sinkronizirajMetu(E3, 't1', { fetchFn: m3.fetchFn, sada: () => sada });   // prijelaz sa stare postavke: prva stranica
await dodajRacun(E3.DB, 't1', { mreza: 'instagram', id_stranice: '556222', naziv: '@piccolini.sivanje', usluga: 'banneri' });
s = await sinkronizirajMetu(E3, 't1', { fetchFn: m3.fetchFn, sada: () => sada });
const igs = (await popisRacuna(E3.DB, 't1')).filter((x) => x.mreza === 'instagram');
const svjezi = (id) => db3.prepare(`SELECT COUNT(*) AS n FROM brojke_dan WHERE racun_id = ? AND mjera = 'pregledi' AND datum >= ?`).get(id, dod('2026-11-24', -2)).n;
ok(igs.length === 2 && igs.every((x) => svjezi(x.id) === 3), `oba Instagram računa dobiju svježa 3 dana pregleda u istom krugu (${igs.map((x) => `${x.naziv}: ${svjezi(x.id)}`).join(', ')})`);
ok(igs.every((x) => db3.prepare(`SELECT COUNT(*) AS n FROM brojke_dan WHERE racun_id = ? AND mjera = 'doseg'`).get(x.id).n >= 30), 'oba računa imaju i dnevni doseg');
const sv = igs.find((x) => x.naziv === '@piccolini.sivanje');
ok(db3.prepare(`SELECT vrijednost FROM brojke_dan WHERE racun_id = ? AND mjera = 'pregledi' AND datum = '2026-11-24'`).get(sv.id)?.vrijednost === vrijednostDana('views', dan('2026-11-24'), 2), 'vrijednost dana je samo taj dan (Meta uključuje oba kraja razdoblja)');

// ---- stranica bez dozvole (nije dodijeljena korisniku sustava): greška ostaje na njoj, ostale stranice se osvježavaju ----
m3.stanje.bezDozvole.add('556222');
const kasnije = new Date(sada.getTime() + 6 * 3600000);
db3.prepare(`UPDATE racuni SET zadnje = '2000-01-01T00:00:00Z' WHERE stranica_id = '556222'`).run();   // ta stranica ide prva u krugu
s = await sinkronizirajMetu(E3, 't1', { fetchFn: m3.fetchFn, sada: () => kasnije });
const posle = await popisRacuna(E3.DB, 't1');
const bez = posle.filter((x) => x.stranicaId === '556222'), sa = posle.filter((x) => x.stranicaId === '555111');
ok(bez.length === 2 && sa.length === 2, `obje stranice imaju Facebook i Instagram račun (${bez.length} + ${sa.length})`);
ok(!s.ok && /Meta \(#10\): \(#10\) Application does not have permission/.test(s.greska), `greška nosi Metin kod i poruku (${s.greska.slice(0, 80)}…)`);
ok(/vidi samo: Piccolini Play\. Ovu stranicu i njezin Instagram dodijeli/.test(s.greska) && /„Ploča čitanje”/.test(s.greska), `greška kaže koje stranice token vidi i što napraviti (${s.greska.slice(-160)})`);
ok(bez.every((x) => x.status === 'greska' && x.greska === s.greska), 'stranica bez dozvole i njezin Instagram imaju tu grešku');
ok(sa.every((x) => x.status === 'spojeno' && x.zadnje === kasnije.toISOString()), 'druga stranica se u istom krugu osvježila (greška dozvole ne prekida krug)');

// ---- obje stranice bez dozvole i tokenu fali dozvola: svaka stranica svoja greška, provjera tokena samo jednom po krugu ----
m3.stanje.bezDozvole.add('555111'); m3.stanje.odbijeneDozvole.add('instagram_manage_insights');
const jos = new Date(kasnije.getTime() + 6 * 3600000), zahtjevaPrije = m3.stanje.zahtjeva;
s = await sinkronizirajMetu(E3, 't1', { fetchFn: m3.fetchFn, sada: () => jos });
const obje = (await popisRacuna(E3.DB, 't1')).filter((x) => x.stranicaId);
ok(obje.every((x) => x.status === 'greska' && x.zadnje === jos.toISOString()), 'obje stranice obrađene u istom krugu, obje s greškom');
ok(obje.every((x) => /nedostaju dozvole: instagram_manage_insights/.test(x.greska) && /ne vidi nijednu stranicu/.test(x.greska)), `greška kaže koja dozvola fali i da token ne vidi stranice (${obje[0].greska.slice(-200)})`);
ok(m3.stanje.zahtjeva - zahtjevaPrije === 2 + 3, `po jedan zahtjev po stranici + 3 za provjeru tokena (${m3.stanje.zahtjeva - zahtjevaPrije})`);

// ---- savjet kad je stranica dodijeljena bez prava na uvide, i kad provjera tokena ne uspije ----
ok(/bez prava na uvide \(ima: CREATE_CONTENT\)/.test(savjetZaStranicu({ korisnik: 'X', nedostaje: [], stranice: [{ id: '1', ime: 'A', zadaci: ['CREATE_CONTENT'] }] }, '1')), 'stranica bez ANALYZE');
ok(savjetZaStranicu({ korisnik: 'X', nedostaje: [], stranice: [{ id: '1', ime: 'A', zadaci: null }] }, '1').startsWith('Stranica je dodijeljena'), 'bez popisa zadataka nema lažne tvrdnje o uvidima');
ok(/Provjera tokena nije uspjela: Meta ne prihvaća/.test(savjetZaStranicu({ greska: 'Meta ne prihvaća token' }, '1')), 'neuspjela provjera tokena');
m3.stanje.bezDozvole.clear(); m3.stanje.odbijeneDozvole.clear();
console.log(pali ? `\n${pali} provjera nije prošlo` : '\nSve provjere su prošle');
