// TikTok bez mreže: prijava (registracija, PKCE, jednokratno stanje), šifrirani tokeni, čitanje preko MCP-a (samo dva alata za čitanje),
// spremanje računa, dnevnih brojki i objava, čuvanje uvida koji nestanu, obnova tokena, ponovno spajanje, odspajanje i pregled Mreža.
// Prave migracije na SQLite bazi i lažni TikTok. Upotreba: node scripts/tiktok-test.mjs
import { d1, nova } from './d1-sqlite.mjs';
import { lazniTiktok, video, MCP } from './lazni-tiktok.mjs';
import { zapocniPrijavu, zavrsiPrijavu, sinkronizirajTiktok, odspojiTiktok, tiktokNaRedu, sifriraj, desifriraj, DOZVOLE_CITANJA } from '../packages/poslovanje/tiktok.js';
import { pregledMreza } from '../packages/poslovanje/meta.js';
import { dodajRacun, popisRacuna } from '../packages/poslovanje/racuni.js';

let pali = 0;
const ok = (c, m) => { if (!c) { console.error('PAO:', m); pali++; process.exitCode = 1; } else console.log('ok  ', m); };
const baca = async (f, re, m) => { try { await f(); ok(false, `${m} (nije bacilo grešku)`); } catch (e) { ok(re.test(e.message), `${m} (${e.message})`); } };

const sada = new Date('2026-12-07T10:00:00Z');
const db = nova(); const t = lazniTiktok();
const E = { DB: d1(db), TIKTOK_KLJUC: 'testni-kljuc-za-sifriranje', TIKTOK_MCP_URL: MCP };
const opcije = (s = sada) => ({ fetchFn: t.fetchFn, sada: () => s });
const POVRATAK = 'https://ploca.test/api/tiktok/povratak';
const veza = () => db.prepare(`SELECT * FROM tiktok_veze WHERE tenant_id = 't1'`).get();
const sek = (iso) => Math.floor(Date.parse(iso) / 1000);

// ---- šifriranje ----
const sif = await sifriraj(E, 'tajna-vrijednost');
ok(sif.startsWith('v1:') && !sif.includes('tajna') && (await desifriraj(E, sif)) === 'tajna-vrijednost', 'šifriranje i dešifriranje tokena');
await baca(() => desifriraj({ ...E, TIKTOK_KLJUC: 'drugi' }, sif), /dešifrirati/, 'drugi ključ ne može pročitati tokene');
await baca(() => zapocniPrijavu({ DB: E.DB, TIKTOK_MCP_URL: MCP }, 't1', { povratak: POVRATAK, akter: 'u1', ...opcije() }), /TIKTOK_KLJUC/, 'bez ključa nema spajanja');

// ---- početak prijave: registracija samo s dozvolama za čitanje ----
await dodajRacun(E.DB, 't1', { mreza: 'tiktok', naziv: '@piccolini.play', usluga: 'oboje' });   // ručno dodan prije spajanja
const p1 = await zapocniPrijavu(E, 't1', { povratak: POVRATAK, akter: 'u1', ...opcije() });
const u1 = new URL(p1.url);
ok(t.stanje.klijenti.length === 1 && t.stanje.registracija.token_endpoint_auth_method === 'none' && t.stanje.registracija.redirect_uris[0] === POVRATAK, 'ploča se registrirala kao javni klijent s adresom povratka');
const trazeno = u1.searchParams.get('scope').split(' ');
ok(trazeno.every((s) => DOZVOLE_CITANJA.includes(s)) && !trazeno.some((s) => /publish|upload|manage/.test(s)) && t.stanje.registracija.scope.split(' ').every((s) => DOZVOLE_CITANJA.includes(s)),
  `traže se samo dozvole za čitanje (${trazeno.length})`);
ok(u1.searchParams.get('code_challenge_method') === 'S256' && u1.searchParams.get('code_challenge')?.length >= 43 && u1.searchParams.get('resource') === MCP && u1.searchParams.get('state'), 'adresa prijave ima PKCE, stanje i resurs');
const prijavaRed = db.prepare(`SELECT * FROM tiktok_prijave WHERE stanje = ?`).get(u1.searchParams.get('state'));
ok(prijavaRed?.verifikator.startsWith('v1:') && prijavaRed.akter === 'u1', 'verifikator je spremljen šifriran, uz korisnika koji je pokrenuo prijavu');
await zapocniPrijavu(E, 't1', { povratak: POVRATAK, akter: 'u1', ...opcije() });
ok(t.stanje.klijenti.length === 1, 'drugi pokušaj koristi istog registriranog klijenta');

// ---- kraj prijave: stanje je jednokratno, vrijedi 15 minuta i samo za istog korisnika ----
const svi = (tenant) => tenant === 't1';
await baca(() => zavrsiPrijavu(E, { stanje: 'nepostojece', kod: 'x', akter: 'u1', smijeZakupca: svi, ...opcije() }), /istekla ili je već iskorištena/, 'nepoznato stanje');
let pr = t.prijava((await zapocniPrijavu(E, 't1', { povratak: POVRATAK, akter: 'u1', ...opcije() })).url);
await baca(() => zavrsiPrijavu(E, { stanje: pr.stanje, kod: pr.kod, akter: 'u2', smijeZakupca: svi, ...opcije() }), /drugi korisnik/, 'drugi korisnik ne može završiti tuđu prijavu');
await baca(() => zavrsiPrijavu(E, { stanje: pr.stanje, kod: pr.kod, akter: 'u1', smijeZakupca: svi, ...opcije() }), /već iskorištena/, 'stanje vrijedi samo jednom');
pr = t.prijava((await zapocniPrijavu(E, 't1', { povratak: POVRATAK, akter: 'u1', ...opcije() })).url);
await baca(() => zavrsiPrijavu(E, { stanje: pr.stanje, kod: pr.kod, akter: 'u1', smijeZakupca: svi, ...opcije(new Date(sada.getTime() + 16 * 60000)) }), /istekla/, 'prijava stara 16 minuta');
pr = t.prijava((await zapocniPrijavu(E, 't1', { povratak: POVRATAK, akter: 'u1', ...opcije() })).url);
await baca(() => zavrsiPrijavu(E, { stanje: pr.stanje, kod: null, greskaTiktoka: 'access_denied', akter: 'u1', smijeZakupca: svi, ...opcije() }), /nije dopustio/, 'vlasnik odbije pristup na TikToku');

pr = t.prijava((await zapocniPrijavu(E, 't1', { povratak: POVRATAK, akter: 'u1', ...opcije() })).url);
const kraj = await zavrsiPrijavu(E, { stanje: pr.stanje, kod: pr.kod, akter: 'u1', smijeZakupca: svi, ...opcije() });
let v = veza();
ok(kraj.tenant === 't1' && v.tokeni?.startsWith('v1:') && v.pristup_istjece === new Date(sada.getTime() + 86400000).toISOString(), 'prijava završena, tokeni spremljeni s istekom');
ok(!JSON.stringify(v).includes(t.stanje.pristup) && !JSON.stringify(v).includes(t.stanje.obnova), 'u bazi nema čitljivog tokena');
await zapocniPrijavu(E, 't1', { povratak: POVRATAK, akter: 'u1', ...opcije(new Date(sada.getTime() + 20 * 60000)) });
ok(db.prepare(`SELECT COUNT(*) AS n FROM tiktok_prijave WHERE kreirano < ?`).get(new Date(sada.getTime() + 5 * 60000).toISOString()).n === 0, 'stare prijave u tijeku se brišu pri idućem spajanju');

// ---- prvo čitanje: račun, 60 dana dnevnih brojki, objave s uvidima, samo alati za čitanje ----
const danas = sek('2026-12-07T08:00:00Z');
t.stanje.videi = [video(1001, danas - 2 * 86400, { pregledi: 168, doseg: 155 }), video(1002, danas - 10 * 3600, { pregledi: 189, uvidi: false })];
for (let i = 0; i < 23; i++) t.stanje.videi.push(video(2000 + i, danas - (5 + i) * 86400, { pregledi: 50 + i, doseg: 40 + i }));
ok(await tiktokNaRedu(E, sada) === 't1', 'spojen TikTok bez ijednog čitanja je na redu za cron');
let s = await sinkronizirajTiktok(E, 't1', opcije());
ok(s.ok, `prvo čitanje uspjelo${s.ok ? '' : ` (${s.greska})`}`);
ok(t.stanje.alati.length >= 2 && t.stanje.alati.every((a) => ['account_user_get', 'account_user_post_list_get'].includes(a)), `zovu se samo alati za čitanje (${[...new Set(t.stanje.alati)].join(', ')})`);
ok(t.stanje.alati.filter((a) => a === 'account_user_post_list_get').length === 2 && s.objava === 25, `objave po stranicama od 20 (${s.objava} objava)`);
const tiktokRacuni = (await popisRacuna(E.DB, 't1')).filter((r) => r.mreza === 'tiktok');
ok(tiktokRacuni.length === 1 && tiktokRacuni[0].vanjskiId === 'piccolini.play' && tiktokRacuni[0].status === 'spojeno', 'ručno dodani račun istog imena dobio je brojke (bez duplikata)');
const rid = tiktokRacuni[0].id;
const dani = db.prepare(`SELECT COUNT(*) AS n, MIN(datum) AS od, MAX(datum) AS do FROM brojke_dan WHERE racun_id = ? AND mjera = 'pregledi'`).get(rid);
ok(dani.n === 60 && dani.do === '2026-12-06' && dani.od === '2026-10-08', `dnevni pregledi za 60 dana unatrag (${dani.n}: ${dani.od} do ${dani.do})`);
ok(db.prepare(`SELECT vrijednost FROM brojke_dan WHERE racun_id = ? AND mjera = 'pratitelji' AND datum = '2026-12-07'`).get(rid)?.vrijednost === 3, 'današnji broj pratitelja');
const o1 = db.prepare(`SELECT * FROM tiktok_objave WHERE racun_id = ? AND id = '1001'`).get(rid);
ok(o1.pregledi === 168 && o1.doseg === 155 && o1.prosjek_gledanja === 3.52 && o1.do_kraja === 0.0284 && o1.uvidi_azurirani === sada.toISOString(), 'objava s dosegom, gledanjem i udjelom do kraja');
ok(JSON.parse(o1.izvori_json).length === 2 && JSON.parse(o1.izvori_json)[0].izvor === 'For You' && JSON.parse(o1.zadrzavanje_json).map((x) => x.s).join(',') === '0,1,2,3', 'izvori bez nula i krivulja zadržavanja po sekundama');
ok(JSON.parse(o1.zemlje_json)[0].zemlja === 'HR' && o1.opis === 'Video 1001 @… …', `zemlje po udjelu, opis bez @oznaka i e-maila (${o1.opis})`);
const o2 = db.prepare(`SELECT * FROM tiktok_objave WHERE racun_id = ? AND id = '1002'`).get(rid);
ok(o2.pregledi === 189 && o2.doseg === null && o2.prosjek_gledanja === null && o2.uvidi_azurirani === null, 'nova objava bez uvida: pregledi da, doseg i gledanje prazni (ne 0)');
ok(await tiktokNaRedu(E, new Date(sada.getTime() + 3600000)) === null && await tiktokNaRedu(E, new Date(sada.getTime() + 6 * 3600000 + 1)) === 't1', 'cron: idući krug tek nakon 6 sati');

// ---- uvidi koji nestanu ostaju; pregledi rastu ----
t.stanje.videi[0] = video(1001, danas - 2 * 86400, { pregledi: 200, uvidi: false });
t.stanje.alati = [];
s = await sinkronizirajTiktok(E, 't1', opcije(new Date(sada.getTime() + 6 * 3600000)));
const o1b = db.prepare(`SELECT * FROM tiktok_objave WHERE racun_id = ? AND id = '1001'`).get(rid);
ok(s.ok && o1b.pregledi === 200 && o1b.doseg === 155 && o1b.prosjek_gledanja === 3.52 && o1b.izvori_json === o1.izvori_json && o1b.uvidi_azurirani === sada.toISOString(),
  'TikTok više ne daje uvide: pregledi se osvježe, a doseg, gledanje i izvori ostaju zadnji poznati');

// ---- istekao pristupni token: obnova s rotacijom ----
const kasnije = new Date(sada.getTime() + 25 * 3600000), staraObnova = t.stanje.obnova;
s = await sinkronizirajTiktok(E, 't1', opcije(kasnije));
v = veza();
ok(s.ok && t.stanje.obnova_poziva === 1 && t.stanje.obnova !== staraObnova && v.pristup_istjece === new Date(kasnije.getTime() + 86400000).toISOString(), 'istekao token se obnovi, novi token za obnovu je spremljen');
ok(JSON.parse(await desifriraj(E, v.tokeni)).obnova === t.stanje.obnova, 'spremljen je zadnji token za obnovu (rotacija)');

// ---- poslužitelj odbije token prije isteka: jedna prisilna obnova ----
t.stanje.odbijPristup = true;
const pozivaPrije = t.stanje.obnova_poziva;
const fetchJednom = async (url, o) => { const r = await t.fetchFn(url, o); if (String(url).includes('/token')) t.stanje.odbijPristup = false; return r; };
s = await sinkronizirajTiktok(E, 't1', { fetchFn: fetchJednom, sada: () => kasnije });
ok(s.ok && t.stanje.obnova_poziva === pozivaPrije + 1, 'odbijen token: jedna obnova pa čitanje uspije');

// ---- opozvana prijava: greška na računu i poruka da treba ponovno spojiti ----
t.stanje.odbijObnovu = true; t.stanje.odbijPristup = true;
s = await sinkronizirajTiktok(E, 't1', opcije(new Date(kasnije.getTime() + 60000)));
const rg = (await popisRacuna(E.DB, 't1')).find((r) => r.id === rid);
ok(!s.ok && s.prijava && /Spoji TikTok/.test(s.greska) && rg.status === 'greska' && /istekla ili je opozvana/.test(rg.greska) && /istekla/.test(veza().greska), 'opozvana prijava: račun ima grešku, poruka kaže kako ponovno spojiti');
t.stanje.odbijObnovu = false; t.stanje.odbijPristup = false;

// ---- ponovno spajanje briše grešku ----
pr = t.prijava((await zapocniPrijavu(E, 't1', { povratak: POVRATAK, akter: 'u1', ...opcije(kasnije) })).url);
await zavrsiPrijavu(E, { stanje: pr.stanje, kod: pr.kod, akter: 'u1', smijeZakupca: svi, ...opcije(kasnije) });
s = await sinkronizirajTiktok(E, 't1', opcije(kasnije));
ok(s.ok && veza().greska === null && (await popisRacuna(E.DB, 't1')).find((r) => r.id === rid).status === 'spojeno', 'nakon ponovnog spajanja račun je opet spojen');

// ---- pregled Mreža: TikTok račun s brojkama, gledanjem i razdobljem ----
const p = await pregledMreza(E, 't1', new Date('2026-12-07T12:00:00Z'), { dana: '28' });
const pt = p.racuni.find((r) => r.id === rid);
ok(p.tiktok.spojeno && p.tiktok.korisnik === 'piccolini.play' && p.tiktok.kljuc && !JSON.stringify(p).includes(t.stanje.pristup), 'stanje veze na ekranu, bez tokena');
ok(pt && pt.podaci.pratitelji === 3 && pt.podaci.pregledi28 > 0 && pt.podaci.pregledi28 === pt.razdoblje.pregledi.vrijednost, `28 dana iz dnevnih pregleda (${pt?.podaci.pregledi28})`);
ok(pt.razdoblje.pregledi.promjena != null && pt.razdoblje.objaveBroj > 0 && pt.podaci.graf.length === 10, 'usporedba s prethodnim razdobljem, objave u razdoblju i graf zadnjih 10 objava');
const sUvidima = pt.tiktok.videi.find((x) => x.uvidiAzurirani), bezUvida = pt.tiktok.videi.find((x) => !x.uvidiAzurirani);
ok(pt.tiktok.uzorak === 9 && pt.tiktok.prosjekGledanja === 3.52 && pt.tiktok.izvori[0].izvor === 'For You' && sUvidima.zadrzano3s === 0.25 && bezUvida.zadrzano3s === null,
  `gledanje: prosjek i izvori iz objava s uvidima (${pt.tiktok.uzorak} od 10), zadržano nakon 3 s`);
ok(p.meta.greska === null, 'greška TikToka ne ulazi u Metino stanje');

// ---- odspajanje ----
const r = await odspojiTiktok(E, 't1', { fetchFn: t.fetchFn });
v = veza();
ok(r.opozvano && t.stanje.opozvano === 1 && v.tokeni === null && await tiktokNaRedu(E, new Date('2027-01-01')) === null, 'odspajanje opozove token i obriše ga');
ok(db.prepare(`SELECT COUNT(*) AS n FROM tiktok_objave WHERE racun_id = ?`).get(rid).n === 25, 'podaci ostaju nakon odspajanja');
s = await sinkronizirajTiktok(E, 't1', opcije());
ok(!s.ok && /nije spojen/.test(s.greska), 'bez veze čitanje kaže da TikTok nije spojen');

console.log(pali ? `\n${pali} provjera nije prošlo` : '\nSve provjere su prošle');
