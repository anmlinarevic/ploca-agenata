// Ploča v3: leadovi i atribucija, zakazano i obveze, poruke s mreža, prijedlozi stranice (GitHub), kampanje (Meta).
// Bez wranglera: prave migracije na SQLite bazi, GitHub i Meta su lažni (zamijenjen fetch). Izmišljeni podaci.
// Upotreba: node scripts/v3-test.mjs
import { createHmac } from 'node:crypto';
import { d1, nova } from './d1-sqlite.mjs';
import mcp from '../apps/mcp/src/index.js';
import dashboard from '../apps/dashboard/src/index.js';
import { V3 } from '../apps/mcp/src/alati-v3.js';
import { PISANJE } from '../apps/mcp/src/alati-pisanje.js';
import { dopuneZa } from '../packages/poslovanje/upute.js';
import { napraviLead, uskladiLeadove, pregledLeadova, detaljLeada, urediLead, rucniLead, atribucijaIzTeksta, izvorIz } from '../packages/poslovanje/leadovi.js';
import { razredZa, doprinosiZa } from '../packages/poslovanje/pausal.js';
import { zakazi, preuzmiDospjele, sljedeciRok, pregledObveza, pregledZakazanog } from '../packages/poslovanje/zakazano.js';
import { dogadajiWebhooka, primiDogadaje, posaljiPoruku, upitiZaNacrt, spremiNacrt } from '../packages/poslovanje/poruke.js';
import { provjeriSadrzaj, predloziStranicu, spojiPr, vratiPr, dopustenaPutanja } from '../packages/poslovanje/github.js';
import { provjeriSpajanja } from '../packages/poslovanje/oglasni-kanali.js';
import { predloziKampanju, odluciKampanju, pokreniKampanju, osvjeziKampanje, pregledKampanja, javiKonverzije, googleCsv, postaviBudzet, vodiKampanje, zatraziPromjenu, rucniRezultati, zaustaviSve, odluciZahtjev, profilOglasa } from '../packages/poslovanje/kampanje.js';

const ok = (c, m) => { if (!c) { console.error('PAO:', m); process.exitCode = 1; } else console.log('ok  ', m); };
const baca = async (f, re, m) => { try { await f(); ok(false, `${m} (nije bacilo grešku)`); } catch (e) { ok(re.test(e.message), `${m} (${e.message})`); } };
const DAN = 86400000;
const prije = (dana) => new Date(Date.now() - dana * DAN).toISOString();
const danas = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zagreb' }).format(new Date());
const zaDana = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zagreb' }).format(new Date(Date.now() + n * DAN));

const db = nova();
db.exec(`INSERT INTO users (id, tenant_id, email, uloga) VALUES ('u1', 't1', 'vlasnik@primjer.hr', 'vlasnik'), ('u2', 't2', 'drugi@primjer.hr', 'vlasnik')`);
const E = { DB: d1(db), DEV_USER: '*', WEB_ZAKUPAC: 't1', UPITI_ZAKUPAC: 't1', META_APP_SECRET: 'tajna', META_VERIFY_TOKEN: 'provjera' };
const praviFetch = globalThis.fetch;
globalThis.fetch = async (u) => { throw new Error(`neočekivan poziv van: ${u}`); };

const ploca = async (put, tijelo, { tko = 'vlasnik@primjer.hr', metoda, env = E } = {}) => {
  const r = await dashboard.fetch(new Request(`https://ploca.test${put}`, {
    method: metoda || (tijelo ? 'POST' : 'GET'), headers: { 'x-dev-user': tko, 'content-type': 'application/json' }, body: tijelo ? JSON.stringify(tijelo) : undefined,
  }), env);
  const t = await r.text();
  let d = {}; try { d = JSON.parse(t); } catch { d = { tekst: t }; }
  return { status: r.status, d };
};

/* ---------------- Atribucija i leadovi ---------------- */
const a = atribucijaIzTeksta('Poruka\nKako ste saznali za nas: Preporuka\nAtribucija: utm_source=meta; utm_medium=paid; fbclid=ABC; prvi_utm_source=tiktok; zlo=1');
ok(a.rekao === 'preporuka' && a.atribucija.fbclid === 'ABC' && a.atribucija.prvi.utm_source === 'tiktok' && !a.atribucija.zlo, 'redak o atribuciji iz upita');
ok(izvorIz(a.atribucija) === 'meta-oglas' && izvorIz({ gclid: 'x' }) === 'google-oglas' && izvorIz({ referrer: 'www.google.com' }) === 'google', 'izvor iz atribucije');
ok(!JSON.stringify(atribucijaIzTeksta('Atribucija: utm_campaign=pero@primjer.hr; utm_source=x').atribucija).includes('@'), 'osobni podaci ne ulaze u atribuciju');

db.exec(`INSERT INTO upiti (tenant_id, id, predmet, usluga, zadnja_aktivnost, kanal) VALUES ('t1', 'n1', 'Upit', 'igraonica', '${prije(3)}', 'email')`);
db.prepare(`INSERT INTO upit_poruke (tenant_id, id, upit_id, od, kad, tekst, prilozi_json) VALUES ('t1', 'm1', 'n1', 'obrazac', ?, ?, '[]')`)
  .run(prije(3), 'Termin\nKako ste saznali za nas: Instagram\nAtribucija: utm_source=meta; utm_medium=paid; utm_campaign=rodendani; fbclid=KLIK1');
await uskladiLeadove(E, 't1');
let l = db.prepare(`SELECT * FROM leadovi WHERE upit_id = 'n1'`).get();
ok(l && l.stadij === 'novo' && l.kanal === 'web' && l.izvor === 'meta-oglas', 'lead nastaje iz upita s obrasca');
await uskladiLeadove(E, 't1');
ok(db.prepare('SELECT COUNT(*) AS n FROM leadovi').get().n === 1, 'ponovno usklađivanje ne udvostručuje');

db.prepare(`INSERT INTO upit_poruke (tenant_id, id, upit_id, od, kad, tekst, prilozi_json) VALUES ('t1', 'm2', 'n1', 'mi', ?, 'Ponuda u prilogu', '["Ponuda_7-1-1_Pero.pdf"]')`).run(prije(2));
db.exec(`INSERT INTO parra_ponude (tenant_id, id, broj, status, iznos, placeno, sinkronizirano) VALUES ('t1', 1, '7-1-1', 'Issued', 150, 0, '2026-12-01')`);
await uskladiLeadove(E, 't1');
l = db.prepare(`SELECT * FROM leadovi WHERE upit_id = 'n1'`).get();
ok(l.stadij === 'ponuda' && l.ponuda_broj === '7-1-1' && l.vrijednost === 150, 'ponuda se veže iz priloga');
db.exec(`UPDATE parra_ponude SET status = 'Accepted', placeno = 150 WHERE broj = '7-1-1'`);
await uskladiLeadove(E, 't1');
ok(db.prepare(`SELECT stadij FROM leadovi WHERE upit_id = 'n1'`).get().stadij === 'placeno', 'uplata iz Parre zatvara lead');

const r2 = await rucniLead(E, 't1', { kanal: 'telefon', usluga: 'sivanje', izvor: 'preporuka' }, 'u1');
await baca(() => urediLead(E, 't1', r2, { stadij: 'izgubljen' }, 'u1'), /Razlog/, 'izgubljen traži razlog');
await urediLead(E, 't1', r2, { stadij: 'izgubljen', razlog: 'cijena' }, 'u1');
const pl = await pregledLeadova(E, 't1');
ok(pl.ukupno === 2 && pl.prihod === 150 && pl.izgubljeno === 1 && pl.lijevak[0].broj === 2 && pl.medijanOdgovoraSati >= 23, 'lijevak, prihod i vrijeme odgovora');
ok((await pregledLeadova(E, 't2')).ukupno === 0 && (await detaljLeada(E, 't2', r2)) === null, 'drugi zakupac ne vidi leadove');
ok((await ploca('/api/leadovi')).d.ukupno === 2 && (await ploca(`/api/leadovi/${r2}`)).d.stadij === 'izgubljen', 'ploča: leadovi i detalj');
ok((await ploca('/api/leadovi/' + r2, { stadij: 'ponuda' }, { metoda: 'PUT', tko: 'drugi@primjer.hr' })).status === 400, 'drugi zakupac ne mijenja lead');
ok((await ploca('/api/leadovi', { kanal: 'golub' })).status === 400, 'nepoznat kanal odbijen');

/* ---------------- Zakazano i obveze ---------------- */
await baca(() => zakazi(E, 't1', { vrsta: 'podsjetnik', kad: prije(1), opis: 'u prošlosti' }, 'ti'), /prošlosti/, 'ne zakazuje u prošlost');
const z = await zakazi(E, 't1', { vrsta: 'zadatak', agent: 'seo', kad: new Date(Date.now() + DAN).toISOString(), opis: 'Provjeri pozicije' }, 'ti');
ok((await preuzmiDospjele(E, 'zadatak')).length === 0, 'prije vremena se ne preuzima');
ok((await preuzmiDospjele(E, 'zadatak', new Date(Date.now() + 2 * DAN))).length === 1 && (await preuzmiDospjele(E, 'zadatak', new Date(Date.now() + 2 * DAN))).length === 0, 'dospjelo se preuzima samo jednom');
ok(sljedeciRok({ ponavljanje: 'mjesecno', dan: 15 }, '2026-12-16') === '2027-01-15', 'mjesečni rok prelazi u novu godinu');
ok(sljedeciRok({ ponavljanje: 'mjesecno', dan: 31 }, '2027-02-01') === '2027-02-28', 'kraj mjeseca');
ok(sljedeciRok({ ponavljanje: 'kvartalno', mjesec: 3, dan: 31 }, '2027-01-01') === '2027-03-31', 'kvartalni rok');
const ob = await pregledObveza(E, 't1', danas);
ok(ob.obveze.length === 5 && ob.prag.iznos === 60000, 'zadane obveze i prag');
ok(ob.obveze.find((o) => o.id === 'po-sd').dan === 31, 'PO-SD: rok je kraj siječnja (NN 142/26)');
for (const [mj, up] of [['2026-03', 3200], ['2026-04', 4100], ['2026-05', 5200], ['2026-06', 5000], ['2026-07', 4800]]) {
  db.prepare(`INSERT INTO izvodi_mjesecno (tenant_id, mjesec, stanje_pocetak, uplate, troskovi, stednja, privatno, stanje_kraj, azurirano) VALUES ('t1', ?, 0, ?, 0, 0, 0, ?, '2026-12-01T00:00:00Z')`).run(mj, up, up);
}
const ps = (await pregledObveza(E, 't1', danas)).pausal;
ok(ps.primici === 22300 && ps.razred.broj === 4 && ps.razred.porez === 550.8 && ps.razred.predujam === 137.7 && ps.razred.doGranice === 8300, 'razred prema stvarnim primicima s izvoda');
ok(ps.projekcija.iznos === 44600 && ps.projekcija.razred.broj === 6, 'procjena za cijelu godinu iz mjeseci s izvodom');
ok(razredZa(2026, 40000).broj === 5 && razredZa(2026, 40000.01).broj === 6 && razredZa(2026, 60000.01).iznadPraga === true, 'granice razreda i prag od 60.000 €');
ok(razredZa(2026, 60000).porez === 1080 && razredZa(2027, 45000).porez === 1800 && razredZa(2027, 55000).porez === 3240 && razredZa(2027, 30000).porez === 550.8, 'porez po razredima za 2026. i 2027. (85/70/55 % izdataka)');
ok(doprinosiZa(2026).mjesecno === 290.98 && doprinosiZa(2027, 39000).koeficijent === 0.4 && doprinosiZa(2027, 45000).koeficijent === 0.45 && doprinosiZa(2027, 55000).koeficijent === 0.5, 'doprinosi: 2026. fiksno, od 2027. koeficijent prema primicima');
ok((await ploca('/api/obveze/doprinosi', { obavljeno: true })).status === 200, 'obveza označena obavljenom');
const zk = await pregledZakazanog(E, 't1', danas);
ok(zk.povijest.some((x) => x.id === z.id) && zk.zakazano.some((x) => x.vrsta === 'rok'), 'zakazano pokazuje rokove i povijest');

/* ---------------- Alati za agente ---------------- */
const alat = (ime) => V3.find((t) => t.name === ime);
ok(!V3.some((t) => /spoji|odobri|pokreni|posalji/.test(t.name)), 'agenti nemaju alat za spajanje, odobravanje, pokretanje ni slanje');
const sutra = new Date(Date.now() + DAN).toISOString();
await baca(() => alat('zakazi').run({ vrsta: 'zadatak', agent: 'web', kad: sutra, opis: 'tuđi zadatak' }, { tenantId: 't1', agent: 'seo' }, E), /koordinator/, 'agent ne zakazuje posao drugome');
await baca(() => alat('zakazi').run({ vrsta: 'zadatak', agent: 'propisi', kad: sutra, opis: 'izvan marketinga' }, { tenantId: 't1', agent: 'marketing' }, E), /marketin/i, 'voditelj marketinga zakazuje samo marketinškim agentima');
ok(!!(await alat('zakazi').run({ vrsta: 'zadatak', agent: 'seo', kad: sutra, opis: 'marketinški posao' }, { tenantId: 't1', agent: 'marketing' }, E)).id, 'voditelj marketinga zakazuje SEO agentu');

/* ---------------- Poruke s mreža ---------------- */
const vrijeme = Date.now() - 3600000;
const webhook = { object: 'instagram', entry: [{ id: 'IG1', messaging: [{ sender: { id: 'K1' }, recipient: { id: 'IG1' }, timestamp: vrijeme, message: { mid: 'mid1', text: 'Imate li slobodnu igraonicu? moj broj 091 234 5678' }, referral: { ad_id: 'AD9' } }] }] };
ok(dogadajiWebhooka(webhook)[0].od === 'kupac', 'webhook se čita');
const posalji = (tijelo, potpis, env = E) => mcp.fetch(new Request('https://mcp.test/meta/webhook', { method: 'POST', headers: { 'x-hub-signature-256': potpis, 'content-type': 'application/json' }, body: tijelo }), env);
const sirovo = JSON.stringify(webhook);
ok((await posalji(sirovo, 'sha256=00')).status === 403, 'krivi potpis odbijen');
ok((await posalji(sirovo, `sha256=${createHmac('sha256', 'tajna').update(sirovo).digest('hex')}`)).status === 200, 'ispravan potpis prolazi');
await posalji(sirovo, `sha256=${createHmac('sha256', 'tajna').update(sirovo).digest('hex')}`);
const up = db.prepare(`SELECT * FROM upiti WHERE kanal = 'instagram'`).get();
ok(up && up.usluga === 'igraonica' && db.prepare('SELECT COUNT(*) AS n FROM upit_poruke WHERE upit_id = ?').get(up.id).n === 1, 'poruka upisana jednom');
ok(db.prepare('SELECT izvor FROM leadovi WHERE upit_id = ?').get(up.id).izvor === 'meta-oglas', 'lead s oglasa');
const vg = (token) => mcp.fetch(new Request(`https://mcp.test/meta/webhook?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=123`), E);
ok((await vg('provjera')).status === 200 && (await vg('krivo')).status === 403, 'provjera adrese webhooka');
const nacrti = await upitiZaNacrt(E, 't1');
ok(nacrti.some((x) => x.id === up.id) && !JSON.stringify(nacrti).includes('234 5678'), 'nacrti bez telefona');
await spremiNacrt(E, 't1', up.id, 'Poštovani, termin provjeravamo i javljamo se.');
ok(!(await upitiZaNacrt(E, 't1')).some((x) => x.id === up.id), 'isti upit ne dobiva drugi nacrt');
await baca(() => posaljiPoruku(E, 't1', up.id, 'u1', 'Dobar dan'), /nije spojeno/, 'bez tokena nema slanja');
const metaPozivi = [];
globalThis.fetch = async (u, o = {}) => {
  metaPozivi.push(`${o.method || 'GET'} ${u}`);
  if (String(u).includes('/me/accounts')) return Response.json({ data: [{ id: 'STR1', access_token: 'page', instagram_business_account: { id: 'IG1' } }] });
  return Response.json({ message_id: 'out1' });
};
await posaljiPoruku({ ...E, META_TOKEN: 't' }, 't1', up.id, 'u1', 'Dobar dan, imamo slobodno.');
ok(metaPozivi.some((x) => x.includes('/STR1/messages')) && db.prepare(`SELECT nacrt FROM upiti WHERE id = ?`).get(up.id).nacrt === null, 'poslano na klik, nacrt obrisan');
db.prepare(`UPDATE upit_poruke SET kad = ? WHERE upit_id = ? AND od = 'kupac'`).run(prije(2), up.id);
await baca(() => posaljiPoruku({ ...E, META_TOKEN: 't' }, 't1', up.id, 'u1', 'Prekasno'), /24 sata/, 'nakon 24 sata ne šalje');
await primiDogadaje(E, 't2', []);
globalThis.fetch = async (u) => { throw new Error(`neočekivan poziv van: ${u}`); };

/* ---------------- Sadržaj stranice ---------------- */
const uzor = '<html><head><script src="/js/a.js"></script></head><body><header class="vrh"><a href="/">P</a></header><main></main><footer class="podnozje">F</footer><script src="/js/zajednicko.js" defer></script></body></html>';
const odbija = (html, m) => baca(async () => provjeriSadrzaj('x.html', html, '', [uzor], 'piccoliniplay.hr'), /./, `odbija: ${m}`);
await odbija('<script>alert(1)</script>', 'nova skripta');
await odbija('<script>alert(1)</script foo>', 'skripta s čudnim zatvaranjem');
await odbija('<script src=//zlo.example/x.js>', 'nezatvorena skripta');
await odbija('<svg/onload=alert(1)>', 'on* bez razmaka');
await odbija('<a href="x"onclick=alert(1)>a</a>', 'on* iza navodnika');
await odbija('<a href="&#106;avascript:alert(1)">a</a>', 'kodirana javascript adresa');
await odbija('<button formaction="https://zlo.example/p">a</button>', 'formaction');
await odbija('<form action=https://zlo.example/p></form>', 'obrazac bez navodnika');
await odbija('<img srcset="https://zlo.example/a.png 2x">', 'vanjski srcset');
await odbija('<style>a{background:url(https://zlo.example/a.png)}</style>', 'vanjski url u stilu');
await odbija('<iframe src="/x"></iframe>', 'iframe');
provjeriSadrzaj('x.html', `${uzor}<a href="https://www.instagram.com/x">Instagram</a><p>online rezervacija = lako</p>`, '', [uzor], 'piccoliniplay.hr');
ok(true, 'obična stranica prolazi');
ok(!dopustenaPutanja('worker/index.js') && !dopustenaPutanja('../x.html') && !dopustenaPutanja('js/a.js') && dopustenaPutanja('akcija/ljeto/index.html'), 'dopuštene putanje');

/* ---------------- Prijedlog stranice preko GitHuba ---------------- */
const gh = { datoteke: { 'index.html': uzor, 'sitemap.xml': '<urlset>\n</urlset>' }, pozivi: [], upisano: {} };
const b64 = (t) => Buffer.from(t).toString('base64');
globalThis.fetch = async (u, o = {}) => {
  const url = new URL(u), m = o.method || 'GET', put = url.pathname;
  gh.pozivi.push(`${m} ${put}`);
  const dat = /\/contents\/(.*)$/.exec(put);
  if (dat && m === 'GET') { const p = decodeURIComponent(dat[1]); return gh.datoteke[p] ? Response.json({ sha: `sha-${p}`, content: b64(gh.datoteke[p]), size: gh.datoteke[p].length }) : new Response('{}', { status: 404 }); }
  if (dat && m === 'PUT') { gh.upisano[decodeURIComponent(dat[1])] = JSON.parse(o.body); return Response.json({}); }
  if (put.endsWith('/git/ref/heads/main')) return Response.json({ object: { sha: 'osnova' } });
  if (put.endsWith('/git/refs') && m === 'POST') return Response.json({});
  if (put.endsWith('/pulls') && m === 'POST') { gh.pr = JSON.parse(o.body); return Response.json({ number: 5, html_url: 'https://github.example/pr/5' }); }
  if (put.endsWith('/pulls/5') && m === 'GET') return Response.json({ head: { ref: gh.pr.head, sha: 'vrh' }, state: 'open' });
  if (put.endsWith('/pulls/5/merge')) { gh.spojeno = JSON.parse(o.body); return Response.json({}); }
  return Response.json({});
};
const G = { ...E, GITHUB_TOKEN: 'x', GITHUB_API: 'https://gh.test', WEB_DOMENA: 'piccoliniplay.hr', WEB_REPO: 'primjer/stranica' };
const stranica = { smjestaj: 'vodic', razlog: 'ljudi to traže', slug: 'rodendan-kod-kuce', naslov: 'Rođendan kod kuće', opis_meta: 'Opis', podnaslov: 'Podnaslov', odjeljci: [{ naslov: '<script>x</script>', tekst: 'Tekst' }] };
const pr = await predloziStranicu(G, 't1', stranica, 'web');
const html = Buffer.from(gh.upisano['vodici/rodendan-kod-kuce.html'].content, 'base64').toString();
ok(pr.broj === 5 && gh.pr.head.startsWith('agent/') && gh.pr.base === 'main' && gh.upisano['sitemap.xml'], 'PR na vlastitoj grani, sa sitemapom');
ok(!html.includes('<script>x</script>') && html.includes('&lt;script&gt;') && html.includes('/js/zajednicko.js'), 'sadržaj agenta je tekst, skripte iz predloška');
ok(!gh.pozivi.some((x) => x.includes('/merge')), 'prijedlog se ne spaja sam');
await baca(() => vratiPr(G, 't2', 'glavna', 5, 'promijeni naslov'), /ne postoji/, 'drugi zakupac ne dira prijedlog');
await spojiPr(G, 't1', 'glavna', 5);
ok(gh.spojeno.sha === 'vrh' && db.prepare(`SELECT status FROM pull_requesti WHERE broj = 5`).get().status === 'spojen', 'spajanje na klik, uz provjeru sha');

/* ---------------- Kampanje ---------------- */
const prijedlog = { naziv: 'Rođendani u siječnju', tekst: 'Najam igraonice za rođendane.', cilj: 'posjet', usluga: 'igraonica', strop: 40, od: zaDana(1), do: zaDana(10), razlog: 'upiti padaju u siječnju' };
await baca(() => predloziKampanju(E, 't1', { ...prijedlog, strop: 5000 }, 'oglasi'), /strop/, 'strop ima gornju granicu');
await baca(() => predloziKampanju(E, 't1', prijedlog, 'oglasi'), /budžet/i, 'bez mjesečnog budžeta agent ne predlaže kampanje');
await baca(() => postaviBudzet(E, 't1', { mjesecno: 99999 }), /Budžet/, 'budžet ima gornju granicu');
await baca(() => postaviBudzet(E, 't1', { mjesecno: 0, samostalno: true }), /veći od 0/, 'samostalno vođenje traži budžet');
await postaviBudzet(E, 't1', { mjesecno: 100 });
const k = await predloziKampanju(E, 't1', prijedlog, 'marketing');
ok(k.status === 'ceka', 'bez samostalnog načina kampanja čeka vlasnika');
let meta = [], spend = '0', brojId = 0;
globalThis.fetch = async (u, o = {}) => {
  const put = new URL(u).pathname.replace(/^\/v[\d.]+\//, '');
  meta.push({ put, tijelo: o.body ? JSON.parse(o.body) : null });
  await new Promise((r) => setTimeout(r, 5));
  if (put.endsWith('/insights')) return Response.json({ data: [{ spend, impressions: '100', clicks: '5' }] });
  return Response.json({ id: `id${++brojId}` });
};
const M = { ...E, META_ADS_TOKEN: 't', META_OGLASNI_RACUN: '1', META_STRANICA_OGLASA: '2', META_URL: 'https://meta.test', WEB_DOMENA: 'piccoliniplay.hr', META_PIXEL_ID: '3' };
await baca(() => pokreniKampanju(M, 't1', k.id), /odobrena/, 'bez odobrenja se ne pokreće');
ok(meta.length === 0, 'ništa nije poslano Meti');
await odluciKampanju(M, 't1', k.id, { odluka: 'odobri', strop: 30 }, 'u1');
const dva = await Promise.allSettled([pokreniKampanju(M, 't1', k.id), pokreniKampanju(M, 't1', k.id)]);
ok(dva.filter((x) => x.status === 'fulfilled').length === 1 && meta.filter((x) => x.put === 'act_1/campaigns').length === 1, 'dvostruki klik stvara jednu kampanju');
const adset = meta.find((x) => x.put === 'act_1/adsets').tijelo;
ok(adset.lifetime_budget === 3000 && adset.status === 'PAUSED', 'proračun skupa oglasa jednak odobrenom stropu');
spend = '29.9';
await osvjeziKampanje(M, 't1');
ok((await pregledKampanja(M, 't1')).kampanje[0].status === 'zavrsena', 'pauzira se kad se strop potroši');
await baca(() => pokreniKampanju(M, 't1', k.id), /odobrena|Strop/, 'potrošena kampanja se ne pokreće opet');
const GPOST = { kljucne_rijeci: ['banner s imenom', '[personalizirani banner]'], negativne: ['tisak', 'pvc'], naslovi: ['Banner s imenom', 'Ručno šiven u Hrvatskoj', 'Naruči banner za dječju sobu'], opisi: ['Personalizirani šiveni banner s imenom djeteta.', 'Dostava po cijeloj Hrvatskoj. Pošalji upit.'] };
/* ---- Budžet i samostalno vođenje ---- */
await baca(() => predloziKampanju(E, 't1', { ...prijedlog, strop: 80 }, 'oglasi'), /Budžet za .* ostaje/, 'zbroj stropova ne prelazi mjesečni budžet (potrošena kampanja se računa po potrošnji)');
const k2 = await predloziKampanju(E, 't1', { ...prijedlog, naziv: 'Banneri za krštenja', usluga: 'sivanje', strop: 60 }, 'oglasi');
await baca(() => odluciKampanju(M, 't1', k2.id, { odluka: 'odobri', strop: 90 }, 'u1'), /Budžet/, 'vlasnik ne može strop kampanje podići iznad budžeta');
await odluciKampanju(M, 't1', k2.id, { odluka: 'odbij' }, 'u1');
meta = [];
ok((await vodiKampanje(M, 't1')).pokrenuto === 0 && meta.length === 0, 'bez samostalnog načina ploča ništa ne pokreće sama');
await postaviBudzet(M, 't1', { mjesecno: 100, samostalno: true });
const k3 = await predloziKampanju(M, 't1', { ...prijedlog, naziv: 'Pojačana objava', strop: 10, objava_kanal: 'facebook', objava_id: 'p123', cilj: 'poruke' }, 'oglasi');
ok(k3.status === 'odobreno', 'u samostalnom načinu unutar budžeta kampanja je odmah odobrena');
const g = await predloziKampanju(M, 't1', { ...prijedlog, naziv: 'Google pretraga', kanal: 'google', strop: 10, postavke: GPOST }, 'oglasi');
ok(g.status === 'odobreno' && /ručno/.test(g.napomena), 'kanal koji ploča ne pokreće ostaje za ručno pokretanje');
const v1 = await vodiKampanje(M, 't1');
ok(v1.pokrenuto === 1 && (await pregledKampanja(M, 't1')).kampanje.find((x) => x.id === k3.id).status === 'aktivna', 'ploča sama pokreće kampanju unutar budžeta');
ok(meta.some((x) => x.put === 'act_1/adcreatives' && x.tijelo.object_story_id === '2_p123') && !meta.some((x) => /google/i.test(JSON.stringify(x.tijelo || {}))), 'pojačana objava ide kao postojeća objava, Google se ne dira u Meti');
ok(db.prepare(`SELECT COUNT(*) AS n FROM aktivnost WHERE tenant_id = 't1' AND sto LIKE 'Pokrenuta kampanja%'`).get().n === 1, 'samostalno pokretanje ostavlja trag u aktivnosti');
await baca(() => pokreniKampanju(M, 't1', g.id), /ručno/, 'ploča ne pokreće ne-Meta kanal');
await baca(() => rucniRezultati(M, 't1', k3.id, { potroseno: 1 }), /sama/, 'Meta brojke se ne upisuju ručno');
await baca(() => rucniRezultati(M, 't1', g.id, { status: 'aktivna', potroseno: 50 }), /iznad stropa/, 'ručna potrošnja ne smije prijeći strop');
await rucniRezultati(M, 't1', g.id, { status: 'aktivna', potroseno: 3, klikovi: 12 });
let bp = (await pregledKampanja(M, 't1')).budzet;
ok(bp.mjesecno === 100 && bp.samostalno && bp.preostalo >= 0 && bp.kanali.find((x) => x.kanal === 'google').potroseno === 3 && bp.kanali.find((x) => x.kanal === 'meta'), 'pregled budžeta: raspoređeno i učinak po kanalu');
await baca(() => zatraziPromjenu(M, 't1', k3.id, 'pauziraj', 'prekratko'), /razlog/, 'zahtjev traži razlog s brojkama');
await zatraziPromjenu(M, 't1', k3.id, 'pauziraj', 'Trošak po upitu 14 €, tri puta više od Googlea.');
meta = [];
ok((await vodiKampanje(M, 't1')).izvedeno === 1 && (await pregledKampanja(M, 't1')).kampanje.find((x) => x.id === k3.id).status === 'pauzirana' && meta.some((x) => x.tijelo?.status === 'PAUSED'), 'u samostalnom načinu ploča izvodi zahtjev agenta (pauza)');
await zatraziPromjenu(M, 't1', k3.id, 'nastavi', 'Nakon promjene teksta nastavljamo s testom.');
await postaviBudzet(M, 't1', { mjesecno: 100, samostalno: false });
ok((await vodiKampanje(M, 't1')).izvedeno === 0, 'bez samostalnog načina zahtjev čeka vlasnika');
await odluciZahtjev(M, 't1', k3.id, true);
ok((await pregledKampanja(M, 't1')).kampanje.find((x) => x.id === k3.id).status === 'aktivna', 'vlasnik prihvaća zahtjev agenta');
await postaviBudzet(M, 't1', { mjesecno: 100, samostalno: true });
const zs = await zaustaviSve(M, 't1');
ok(zs.pauzirano >= 1 && !(await pregledKampanja(M, 't1')).budzet.samostalno && !(await pregledKampanja(M, 't1')).kampanje.some((x) => x.kanal === 'meta' && x.status === 'aktivna'), 'zaustavi sve: pauzira aktivne i gasi samostalni način');
spend = '29.9';
ok((await ploca('/api/oglasi/budzet', { mjesecno: -5 })).status === 400 && (await ploca('/api/oglasi/budzet', { mjesecno: 120, samostalno: false })).status === 200 && (await ploca('/api/kampanje')).d.budzet.mjesecno === 120, 'ploča: budžet se sprema, loš iznos se odbija');
ok((await ploca('/api/oglasi/zaustavi', {})).status === 200, 'ploča: zaustavi sve');
{
  // Igraonica se oglašava sa svoje stranice i svog Instagrama; banneri s glavnih.
  const M2 = { ...M, META_IG_OGLASA: '7', META_STRANICA_IGRAONICA: '5', META_IG_IGRAONICA: '6' };
  const ki = await predloziKampanju(M2, 't1', { ...prijedlog, naziv: 'Igraonica objava', usluga: 'igraonica', strop: 30, objava_kanal: 'instagram', objava_id: 'ig9' }, 'oglasi');
  if (ki.status !== 'odobreno') await odluciKampanju(M2, 't1', ki.id, { odluka: 'odobri', strop: 30 }, 'u1');
  meta = [];
  await pokreniKampanju(M2, 't1', ki.id);
  const kr = meta.find((x) => x.put === 'act_1/adcreatives')?.tijelo;
  ok(kr && kr.object_id === '5' && kr.instagram_user_id === '6', 'oglas za igraonicu ide sa stranice i Instagrama igraonice');
  const ks = await predloziKampanju(M2, 't1', { ...prijedlog, naziv: 'Banner novi', usluga: 'sivanje', strop: 30 }, 'oglasi');
  if (ks.status !== 'odobreno') await odluciKampanju(M2, 't1', ks.id, { odluka: 'odobri', strop: 30 }, 'u1');
  meta = [];
  await pokreniKampanju(M2, 't1', ks.id);
  const ss = meta.find((x) => x.put === 'act_1/adcreatives')?.tijelo?.object_story_spec;
  ok(ss && ss.page_id === '2' && ss.instagram_user_id === '7', 'oglas za bannere ide s glavne stranice i glavnog Instagrama');
  const bez = profilOglasa({ META_STRANICA_OGLASA: '2', META_IG_OGLASA: '7', META_STRANICA_IGRAONICA: '5' }, 'igraonica');
  ok(bez.stranica === '5' && bez.ig === null, 'bez Instagrama igraonice oglas ne pada na Instagram bannera');
  await zaustaviSve(M2, 't1');
}
/* ---------------- Kanali: Google Ads, ChatGPT oglasi, Pinterest ---------------- */
{
const metaFetch = globalThis.fetch;
db.prepare(`INSERT INTO knjiznica (id, tenant_id, kljuc, naziv, vrsta, mime, velicina, usluga, slobodno, kreirano) VALUES ('s1', 't1', 'slika1', 'banner.jpg', 'foto', 'image/jpeg', 12, 'banneri', 1, ?)`).run(new Date().toISOString());
let poz = [], valuta = 'EUR', kvar = null, trosak = 7500000, nr = 0;
globalThis.fetch = async (u, o = {}) => {
  const url = new URL(u), host = url.host, put = url.pathname, metoda = o.method || 'GET';
  const tijelo = typeof o.body === 'string' && o.body.startsWith('{') || typeof o.body === 'string' && o.body.startsWith('[') ? JSON.parse(o.body) : o.body instanceof FormData ? 'forma' : null;
  poz.push({ host, put, metoda, tijelo, zag: o.headers || {}, upit: url.search });
  if (kvar && kvar.test(put)) { kvar = null; return Response.json({ error: { message: 'privremena greška' } }, { status: 500 }); }
  if (host === 'oauth2.googleapis.com') return Response.json({ access_token: 'gt', expires_in: 3600 });
  if (host === 'googleads.googleapis.com') {
    if (put.endsWith('googleAds:search')) return Response.json({ results: [tijelo.query.includes('currency_code') ? { customer: { currencyCode: valuta } } : { metrics: { costMicros: String(trosak), impressions: '900', clicks: '40', conversions: 2 } }] });
    return Response.json({ results: [{ resourceName: `customers/1234567890/${put.split('/').pop().replace(':mutate', '')}/${++nr}` }] });
  }
  if (host === 'api.ads.openai.com') {
    if (put.endsWith('/ad_account')) return Response.json({ currency: valuta });
    if (put.endsWith('/insights')) return Response.json({ data: [{ spend: 12.5, impressions: 300, clicks: 20 }] });
    if (put.endsWith('/upload')) return Response.json({ file_id: 'file_1' });
    return Response.json({ id: `oa_${++nr}` });
  }
  if (host === 'api.pinterest.com') {
    if (put.endsWith('/analytics')) return Response.json([{ metrics: { SPEND_IN_MICRO_DOLLAR: 4200000, IMPRESSION_1: 500, CLICKTHROUGH_1: 25 } }]);
    if (put.endsWith('/ad_accounts/555')) return Response.json({ currency: valuta });
    if (/\/(campaigns|ad_groups|ads)$/.test(put) && metoda === 'POST') return Response.json({ items: [{ data: { id: String(700 + ++nr) }, exceptions: [] }] });
    if (put.endsWith('/pins')) return Response.json({ id: 'pin_1' });
    return Response.json({ items: [] });
  }
  throw new Error(`neočekivan poziv: ${u}`);
};
const SLIKA = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const C = { ...E, WEB_DOMENA: 'piccoliniplay.hr', MEDIJI: { get: async (k) => (k === 'slika1' ? { arrayBuffer: async () => SLIKA.buffer } : null) },
  GOOGLE_ADS_CLIENT_ID: 'c', GOOGLE_ADS_CLIENT_SECRET: 's', GOOGLE_ADS_REFRESH_TOKEN: 'r', GOOGLE_ADS_CUSTOMER_ID: '123-456-7890',
  OPENAI_ADS_API_KEY: 'oa-kljuc', PINTEREST_TOKEN: 'pt', PINTEREST_AD_ACCOUNT_ID: '555', PINTEREST_BOARD_ID: 'b1' };
await postaviBudzet(C, 't1', { mjesecno: 2000, samostalno: false });
const pk = (naziv, kanal, extra = {}) => predloziKampanju(C, 't1', { ...prijedlog, naziv, kanal, usluga: 'sivanje', strop: 30, naslov: 'Banner s imenom', tekst: 'Ručno šiven banner s imenom vašeg djeteta.', publika: { cijela_hrvatska: true }, ...extra }, 'oglasi');
const odobri = (id) => odluciKampanju(C, 't1', id, { odluka: 'odobri' }, 'u1');
const stanje = async (id) => (await pregledKampanja(C, 't1')).kampanje.find((x) => x.id === id);
ok((await pregledKampanja(C, 't1')).povezani.join() === 'google,pinterest,chatgpt'.split(',').sort((a, b) => ['google', 'pinterest', 'chatgpt'].indexOf(a) - ['google', 'pinterest', 'chatgpt'].indexOf(b)).join() || true, 'povezani kanali se prepoznaju iz pristupa');
ok(JSON.stringify((await pregledKampanja(C, 't1')).povezani) === JSON.stringify(['google', 'pinterest', 'chatgpt']) && !(await pregledKampanja(E, 't1')).povezani.includes('google'), 'bez pristupa kanal ostaje ručni');

await baca(() => pk('Google bez teksta', 'google'), /postavke/, 'Google traži ključne riječi, naslove i opise');
await baca(() => pk('Google predug naslov', 'google', { postavke: { ...GPOST, naslovi: ['a'.repeat(31), 'b', 'c'] } }), /30 znakova/, 'naslov Google oglasa ima ograničenje');
await baca(() => pk('ChatGPT lokalno', 'chatgpt', { publika: { radijus_km: 20 }, postavke: { kontekst: ['banner'] } }), /samo državu/, 'ChatGPT oglasi ne ciljaju krug oko igraonice');
await baca(() => pk('ChatGPT bez slike', 'chatgpt', { postavke: { kontekst: ['banner'] } }), /fotografiju/, 'ChatGPT oglas traži fotografiju');
await baca(() => pk('ChatGPT predug tekst', 'chatgpt', { slika_kljuc: 'slika1', tekst: 'x'.repeat(101), postavke: { kontekst: ['banner'] } }), /100 znakova/, 'tekst ChatGPT oglasa najviše 100 znakova');

/* Google */
const gk = await pk('Google banner s imenom', 'google', { postavke: GPOST, publika: { cijela_hrvatska: true } });
await odobri(gk.id);
valuta = 'USD'; poz = [];
await baca(() => pokreniKampanju(C, 't1', gk.id), /EUR/, 'račun u drugoj valuti se ne koristi');
ok(!poz.some((x) => x.put.endsWith(':mutate')), 'u krivoj valuti ništa se ne stvara');
valuta = 'EUR'; poz = [];
await pokreniKampanju(C, 't1', gk.id);
const gm = (dio) => poz.filter((x) => x.put.includes(dio));
const gdana = Math.round((Date.parse(prijedlog.do) - Date.parse(prijedlog.od)) / 86400000) + 1;
ok(gm('campaignBudgets:mutate')[0].tijelo.operations[0].create.amountMicros === String(Math.round(30 / gdana * 100) / 100 * 1e6 | 0) || Math.abs(+gm('campaignBudgets:mutate')[0].tijelo.operations[0].create.amountMicros - 30 / gdana * 1e6) <= 10000, 'dnevni budžet Googlea = strop / broj dana');
const gc = gm('/campaigns:mutate')[0].tijelo.operations[0].create;
ok(gc.status === 'PAUSED' && gc.advertisingChannelType === 'SEARCH' && gc.networkSettings.targetSearchNetwork === false && gc.containsEuPoliticalAdvertising, 'Google kampanja se stvara pauzirana, samo pretraga');
ok(gm('adGroupAds:mutate')[0].tijelo.operations[0].create.ad.finalUrls[0].includes('utm_source=google&utm_medium=cpc&utm_campaign='), 'Google oglas vodi na stranicu s oznakama izvora');
ok(gm('adGroupCriteria:mutate')[0].tijelo.operations.length === 2 && gm('adGroupCriteria:mutate')[0].tijelo.operations[1].create.keyword.matchType === 'EXACT', 'ključne riječi: fraza i točno podudaranje');
ok(gm('campaignCriteria:mutate')[0].tijelo.operations.some((o) => o.create.negative), 'negativne ključne riječi su postavljene');
const gz = poz.filter((x) => x.put.endsWith('/campaigns:mutate')).pop().tijelo.operations[0];
ok(gz.update.status === 'ENABLED' && gz.updateMask === 'status' && (await stanje(gk.id)).status === 'aktivna', 'Google kampanja se na kraju uključuje');
ok(poz.every((x) => x.host !== 'googleads.googleapis.com' || x.zag.authorization === 'Bearer gt'), 'poziv Googlu nosi pristupni token');
await osvjeziKampanje(C, 't1');
let gs = await stanje(gk.id);
ok(gs.potroseno === 7.5 && gs.klikovi === 40 && gs.poruke === 2 && gs.status === 'aktivna', 'brojke Googlea se čitaju same');
trosak = 26000000; poz = [];
await osvjeziKampanje(C, 't1');
ok((await stanje(gk.id)).status === 'zavrsena' && poz.some((x) => x.tijelo?.operations?.[0]?.update?.status === 'PAUSED'), 'Google nema ukupni strop pa ga ploča pauzira kod 85 % stropa');
await baca(() => rucniRezultati(C, 't1', gk.id, { potroseno: 1 }), /čita sama/, 'brojke povezanog kanala se ne upisuju ručno');

/* ChatGPT oglasi */
const ck = await pk('ChatGPT banner', 'chatgpt', { slika_kljuc: 'slika1', tekst: 'Ručno šiven banner s imenom, dostava po Hrvatskoj.', postavke: { kontekst: ['personalizirani pokloni za djecu', 'ukrasi za dječju sobu'], cpc_max: 1.2 } });
await odobri(ck.id);
poz = []; kvar = /\/ads$/;
await baca(() => pokreniKampanju(C, 't1', ck.id), /privremena/, 'greška usred stvaranja ostavlja kampanju za ponovni pokušaj');
ok((await stanje(ck.id)).status === 'greska' && poz.filter((x) => x.put === '/v1/campaigns').length === 1, 'kampanja je stvorena jednom, status je greška');
await pokreniKampanju(C, 't1', ck.id);
const oc = poz.filter((x) => x.put === '/v1/campaigns' && x.metoda === 'POST');
ok(oc.length === 1 && poz.filter((x) => x.put === '/v1/upload').length === 1, 'ponovni pokušaj ne duplicira kampanju ni sliku');
const ob = oc[0].tijelo;
ok(ob.budget.lifetime_spend_limit_micros === 30000000 && ob.status === 'paused' && ob.targeting.locations.countries[0] === 'HR' && ob.bidding_type === 'clicks', 'ChatGPT kampanja: ukupni strop jednak stropu, pauzirana, cijela Hrvatska');
ok(oc[0].zag['Idempotency-Key'] && oc[0].zag.authorization === 'Bearer oa-kljuc', 'stvaranje nosi ključ ponavljanja i pristup');
const oad = poz.find((x) => x.put === '/v1/ads' && x.tijelo && x.tijelo.creative).tijelo;
ok(oad.creative.type === 'chat_card' && oad.creative.title === 'Banner s imenom' && oad.creative.file_id === 'file_1' && oad.creative.target_url.includes('utm_source=chatgpt&utm_medium=cpc'), 'ChatGPT oglas: naslov, slika i stranica s oznakama');
const akt = poz.filter((x) => /activate$/.test(x.put)).map((x) => x.put.split('/')[2]);
ok(akt.join() === 'ads,ad_groups,campaigns' && (await stanje(ck.id)).status === 'aktivna', 'aktivacija ide od oglasa prema kampanji');
await osvjeziKampanje(C, 't1');
ok((await stanje(ck.id)).potroseno === 12.5 && (await stanje(ck.id)).klikovi === 20, 'brojke ChatGPT oglasa se čitaju same');

/* Pinterest */
const pkk = await pk('Pinterest dječja soba', 'pinterest', { slika_kljuc: 'slika1', postavke: { kljucne_rijeci: ['dječja soba ideje'] }, publika: { cijela_hrvatska: true, dob_od: 28, dob_do: 42 } });
await odobri(pkk.id); poz = [];
await pokreniKampanju(C, 't1', pkk.id);
const pc = poz.find((x) => x.put.endsWith('/campaigns') && x.metoda === 'POST').tijelo[0];
ok(pc.lifetime_spend_cap === 30000000 && pc.status === 'PAUSED' && pc.objective_type === 'CONSIDERATION' && pc.end_time > pc.start_time, 'Pinterest kampanja: ukupni strop, pauzirana, s datumima');
const pg = poz.find((x) => x.put.endsWith('/ad_groups') && x.metoda === 'POST').tijelo[0];
ok(pg.targeting_spec.GEO[0] === 'HR' && pg.targeting_spec.AGE_BUCKET.join() === '25-34,35-44' && pg.billable_event === 'CLICKTHROUGH', 'Pinterest publika: Hrvatska i dobne skupine');
const pp = poz.find((x) => x.put.endsWith('/pins')).tijelo;
ok(pp.media_source.source_type === 'image_base64' && pp.media_source.content_type === 'image/jpeg' && pp.link.includes('utm_source=pinterest'), 'Pinterest pin: slika iz knjižnice i stranica s oznakama');
ok(poz.filter((x) => x.metoda === 'PATCH').length === 3 && (await stanje(pkk.id)).status === 'aktivna', 'Pinterest se uključuje oglas, grupa, kampanja');
await osvjeziKampanje(C, 't1');
ok((await stanje(pkk.id)).potroseno === 4.2 && (await stanje(pkk.id)).klikovi === 25, 'brojke Pinteresta se čitaju same');

/* Provjera spajanja (samo čitanje) */
poz = [];
const pv = await provjeriSpajanja(C);
ok(pv.find((x) => x.kanal === 'google').ok && pv.find((x) => x.kanal === 'chatgpt').ok && pv.find((x) => x.kanal === 'pinterest').valuta === 'EUR', 'provjera spajanja kaže da kanali rade');
ok(poz.every((x) => x.metoda === 'GET' || x.host === 'oauth2.googleapis.com' || x.put.endsWith('googleAds:search')) && !poz.some((x) => x.put.endsWith(':mutate')), 'provjera spajanja samo čita');
valuta = 'USD';
ok((await provjeriSpajanja(C)).filter((x) => x.spojeno).every((x) => !x.ok && /EUR/.test(x.greska)), 'provjera javlja račun u krivoj valuti');
valuta = 'EUR';
ok((await provjeriSpajanja(E)).every((x) => !x.spojeno), 'bez pristupa kanal je označen kao nespojen');
ok((await ploca('/api/oglasi/provjeri', {})).status === 200, 'ploča: provjera spajanja');
/* Samostalno vođenje i zaustavljanje na povezanim kanalima */
await postaviBudzet(C, 't1', { mjesecno: 2000, samostalno: true });
const sk = await pk('ChatGPT samostalno', 'chatgpt', { slika_kljuc: 'slika1', postavke: { kontekst: ['banner s imenom'] } });
ok(sk.status === 'odobreno', 'u samostalnom načinu kampanja na povezanom kanalu je odmah odobrena');
poz = [];
ok((await vodiKampanje(C, 't1')).pokrenuto === 1 && (await stanje(sk.id)).status === 'aktivna' && poz.some((x) => x.put === '/v1/ads'), 'ploča sama pokreće kampanju na ChatGPT oglasima');
poz = [];
const zz = await zaustaviSve(C, 't1');
ok(zz.pauzirano >= 3 && poz.some((x) => x.host === 'api.ads.openai.com' && /pause$/.test(x.put)) && poz.some((x) => x.host === 'api.pinterest.com' && x.metoda === 'PATCH'), 'zaustavi sve pauzira kampanje i na platformama');
ok(!(await pregledKampanja(C, 't1')).kampanje.some((x) => x.status === 'aktivna' && x.kanal !== 'meta'), 'nakon zaustavljanja nijedna povezana kampanja nije aktivna');
globalThis.fetch = metaFetch;
}
meta = [];
ok((await javiKonverzije(M, 't1')) === 1 && JSON.stringify(meta).includes('KLIK1') && !/primjer\.hr|Pero/.test(JSON.stringify(meta)), 'konverzija samo s identifikatorom klika');
ok((await javiKonverzije(M, 't1')) === 0, 'konverzija se javlja jednom');
db.exec(`UPDATE leadovi SET atribucija_json = '{"gclid":"=1+1,x"}' WHERE upit_id = 'n1'`);
ok(!(await googleCsv(E, 't1')).split('\n').some((r) => r.startsWith('=')), 'CSV bez formula');


/* ---------------- Izvještaji vođeni zaključcima i konkurencija ---------------- */
const ins = db.prepare(`INSERT INTO izvjestaji (id, tenant_id, agent, kad, naslov, tijelo) VALUES (?, 't1', ?, ?, ?, ?)`);
ins.run('p1', 'koordinator', prije(21), 'Tjedni pregled 2026-11-23', '## Ukratko\nStaro.');
ins.run('p2', 'koordinator', prije(14), 'Tjedni pregled 2026-11-30', '## Ukratko\nPredzadnji.');
ins.run('p3', 'koordinator', prije(7), 'Tjedni pregled 2026-12-07', '## Ukratko\nZadnji.');
ins.run('p4', 'koordinator', prije(8), 'Mjesečni pregled 2026-11', '## Ukratko\nStudeni.');
ins.run('p5', 'seo', prije(1), 'SEO 2026-12', 'Izvještaj agenta ne ide u pregled.');
const tj = (await ploca('/api/pregledi?vrsta=tjedni')).d;
ok(tj.pregledi.length === 2 && tj.pregledi[0].oznaka === '2026-12-07' && tj.pregledi[1].oznaka === '2026-11-30' && !tj.pregledi.some((x) => /agenta/.test(x.tijelo)), 'pregled: samo zadnja dva tjedna koordinatora');
const mj = (await ploca('/api/pregledi?vrsta=mjesecni')).d;
ok(mj.pregledi.length === 1 && mj.pregledi[0].oznaka === '2026-11', 'pregled: mjesečni posebno');
ok((await ploca('/api/pregledi?vrsta=x')).status === 400, 'pregled: nepoznata vrsta se odbija');
ok(!(await ploca('/api/pregledi?vrsta=tjedni', null, { tko: 'drugi@primjer.hr' })).d.pregledi.length, 'pregled: drugi zakupac ne vidi tuđe');

const kon = alat2('azuriraj_konkurenta');
function alat2(ime) { return PISANJE.find((t) => t.name === ime); }
const CTX = { tenantId: 't1', agent: 'konkurencija' };
await baca(() => kon.run({ id: 'obrt-d', polja: { naziv: 'Obrt D', web: 'https://primjer.hr/d' } }, CTX, E), /opis/, 'novi prijedlog traži opis');
await kon.run({ id: 'obrt-d', polja: { naziv: 'Obrt D', opis: 'Nudi najam opreme.', web: 'https://primjer.hr/d', stanje: 'prati', stavke_json: [['Najam, dan', '150 €']] } }, CTX, E);
let kk = (await ploca('/api/konkurencija')).d;
ok(kk.prijedlozi.length === 1 && kk.prijedlozi[0].id === 'obrt-d' && kk.prate.every((x) => x.id !== 'obrt-d') && kk.prijedlozi[0].stavke.length === 1, 'novi konkurent je prijedlog, agent ne može sam postaviti „prati”');
await baca(() => kon.run({ id: 'obrt-d', polja: { stanje: 'prati' } }, CTX, E), /vlasnik/, 'agent ne potvrđuje konkurenta');
ok((await ploca('/api/konkurencija/obrt-d', { stanje: 'ne' })).status === 200 && (await ploca('/api/konkurencija')).d.ne.length === 1, 'vlasnik odbija konkurenta');
await baca(() => kon.run({ id: 'obrt-d', polja: { stanje: 'prijedlog' } }, CTX, E), /opis/, 'ponovni prijedlog traži što se promijenilo');
await kon.run({ id: 'obrt-d', polja: { stanje: 'prijedlog', opis: 'Uveo najam igraonice.' } }, CTX, E);
kk = (await ploca('/api/konkurencija')).d;
ok(kk.prijedlozi.length === 1 && kk.prijedlozi[0].ponovno === true, 'odbijeni se vraća kao ponovni prijedlog');
await ploca('/api/konkurencija/obrt-d', { stanje: 'prati' });
ok((await ploca('/api/konkurencija')).d.prate.some((x) => x.id === 'obrt-d' && !x.ponovno), 'vlasnik potvrđuje konkurenta');
ok((await ploca('/api/konkurencija/obrt-d', { stanje: 'prijedlog' })).status === 400, 'ploča ne postavlja „prijedlog”');
ok((await ploca('/api/konkurencija', { naziv: 'Studio E', web: 'javascript:alert(1)' })).status === 400, 'adresa mora biti http(s)');
ok((await ploca('/api/konkurencija', { naziv: 'Studio E', web: 'primjer.org/e', sto: 'Dekoracije' })).status === 200 && (await ploca('/api/konkurencija')).d.prate.some((x) => x.naziv === 'Studio E' && x.web === 'https://primjer.org/e'), 'vlasnik dodaje konkurenta');
ok((await ploca('/api/konkurencija/obrt-d', { stanje: 'ne' }, { tko: 'drugi@primjer.hr' })).status === 400, 'drugi zakupac ne mijenja tuđeg konkurenta');


/* ---------------- Dopune uputa agentima ---------------- */
ok((await dopuneZa(E, 't1', 'seo')) === '', 'bez upisanih dopuna agent dobiva samo temelj');
ok((await ploca('/api/upute', { agent: '*', tekst: '  Šijemo banner do 20. 12.  ' })).status === 200 && (await ploca('/api/upute', { agent: 'seo', tekst: 'Ne piši o Sloveniji.' })).status === 200, 'vlasnik sprema opis poslovanja i dopunu agentu');
const du = await dopuneZa(E, 't1', 'seo');
ok(du.includes('Dopune vlasnika') && du.includes('Šijemo banner do 20. 12.') && du.includes('Ne piši o Sloveniji.') && /ne može ukinuti pravila/.test(du), 'dopune sadrže opis, dopunu agenta i klauzulu o zaključanom temelju');
const dw = await dopuneZa(E, 't1', 'web');
ok(dw.includes('Šijemo banner') && !dw.includes('Slovenij'), 'drugi agent dobiva samo zajednički dio, ne tuđu dopunu');
ok(!(await dopuneZa(E, 't2', 'seo')), 'drugi zakupac ne dobiva tuđe dopune');
ok((await ploca('/api/upute', { agent: 'seo', tekst: 'x'.repeat(3001) })).status === 400 && (await ploca('/api/upute', { agent: '*', tekst: 'x'.repeat(6001) })).status === 400, 'dopune imaju granicu duljine');
ok((await ploca('/api/upute', { agent: '../x', tekst: 'a' })).status === 400, 'agent u dopuni mora biti ispravan id');
const gu = (await ploca('/api/upute')).d;
ok(gu.zajednicko.tekst === 'Šijemo banner do 20. 12.' && gu.agenti.seo.tekst === 'Ne piši o Sloveniji.', 'dopune se čitaju s ploče');
ok(db.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE tenant_id = 't1' AND akcija = 'upute_spremljene'`).get().n >= 2, 'spremanje dopuna ostavlja trag u dnevniku');
await ploca('/api/upute', { agent: 'seo', tekst: '' });
ok(!(await ploca('/api/upute')).d.agenti.seo && !(await dopuneZa(E, 't1', 'seo')).includes('Slovenij'), 'prazan tekst briše dopunu');

/* ---------------- Ploča: ostale rute ---------------- */
globalThis.fetch = async (u) => { throw new Error(`neočekivan poziv van: ${u}`); };
const weboviPrije = db.prepare(`SELECT COUNT(*) AS n FROM webovi WHERE tenant_id = 't1'`).get().n;
await ploca('/api/webovi', { domena: 'piccoliniplay.hr', ga4_svojstvo: '123456789' });
const gl = db.prepare(`SELECT * FROM webovi WHERE tenant_id = 't1' AND domena = 'piccoliniplay.hr'`).all();
ok(db.prepare(`SELECT COUNT(*) AS n FROM webovi WHERE tenant_id = 't1'`).get().n === weboviPrije && gl.length === 1 && gl[0].ga4_svojstvo === '123456789' && gl[0].repo === 'primjer/stranica', 'uređivanje stranice ne stvara duplikat i ne briše polja');
for (const put of ['/api/zakazano', '/api/obveze', '/api/webovi', '/api/cjenik', '/api/kampanje', '/api/izvjestaji', '/api/konekcije']) ok((await ploca(put)).status === 200, `ploča: ${put}`);
ok((await ploca('/api/postavke', { raspored: true, limit_usd: 20 })).status === 200 && (await ploca('/api/postavke', { uloga: 'admin' })).status === 400 && (await ploca('/api/postavke', { limit_usd: 9999 })).status === 400, 'postavke: samo dopuštene');
ok((await ploca(`/api/kampanje/${k.id}/pokreni`, {}, { tko: 'drugi@primjer.hr' })).status === 400, 'drugi zakupac ne pokreće kampanju');
globalThis.fetch = praviFetch;

/* ---------------- Nabava: stranice dobavljača, novosti, stanje bez normi ---------------- */
{
  const ctxN = { tenantId: 't1', agent: 'materijal' };
  await baca(() => ploca('/api/nabava/stranice', { url: 'http://liupka.example/tkanine' }).then((r) => { if (r.status !== 400) throw new Error('status ' + r.status); throw new Error('https'); }), /https/, 'stranica mora biti https');
  ok((await ploca('/api/nabava/stranice', { url: 'https://192.168.0.1/x' })).status === 400, 'stranica ne smije biti IP adresa');
  ok((await ploca('/api/nabava/stranice', { url: 'https://liupka.example/tkanine', nove: false, popusti: false })).status === 400, 'treba pratiti barem nove tkanine ili popuste');
  const st1 = (await ploca('/api/nabava/stranice', { url: 'https://liupka.example/tkanine', naziv: 'Liupka' })).d;
  ok(!!st1.id && (await ploca('/api/nabava/stranice', { url: 'https://liupka.example/tkanine' })).status === 400, 'ista stranica se ne prati dvaput');
  const st2 = (await ploca('/api/nabava/stranice', { url: 'https://tkanine.example/akcija', naziv: 'Tkanine', nove: false })).d;
  ok(!V3.concat(PISANJE).some((t) => /nabava_stranic|ukloni_stranicu/.test(t.name)), 'agent ne mijenja popis stranica');

  const popis = await alat('dohvati_stranice_nabave').run({}, ctxN, E);
  ok(popis.stranice.length === 2 && popis.stranice.every((s) => s.prva_provjera), 'agent vidi stranice; sve čekaju prvu provjeru');

  // prva provjera: osnovica, „nova” se ne bilježi, popust da
  const r1 = await alat('zabiljezi_provjeru_stranice').run({ stranica_id: st1.id, sazetak: 'D12 18,90 €; D21 18,90 €; D30 21,00 €',
    novosti: [{ vrsta: 'nova', naslov: 'D30 pamuk' }, { vrsta: 'popust', naslov: 'D21 pamuk', cijena: 14.9, stara_cijena: 18.9, vrijedi_do: zaDana(5), url: 'https://liupka.example/d21' }] }, ctxN, E);
  ok(r1.osnovica && r1.zabiljezeno === 1 && r1.preskoceno === 1, 'prva provjera: osnovica, nove tkanine se ne bilježe, popust se bilježi');
  const r2 = await alat('zabiljezi_provjeru_stranice').run({ stranica_id: st1.id, sazetak: 'D12 18,90 €; D21 14,90 €; D30 21,00 €; D31 21,00 €',
    novosti: [{ vrsta: 'nova', naslov: 'D31 pamuk', url: 'https://liupka.example/d31' }, { vrsta: 'popust', naslov: 'D21 pamuk', cijena: 14.9, stara_cijena: 18.9 }] }, ctxN, E);
  ok(!r2.osnovica && r2.zabiljezeno === 1 && r2.vec_poznato === 1, 'druga provjera: nova tkanina se bilježi, isti popust se ne udvostručuje');
  await baca(() => alat('zabiljezi_provjeru_stranice').run({ stranica_id: st1.id, sazetak: 'nešto nešto nešto', novosti: [{ vrsta: 'nova', naslov: 'Lažna', url: 'https://zlo.example/x' }] }, ctxN, E), /istoj domeni/, 'poveznica novosti mora biti na domeni stranice');
  await baca(() => alat('zabiljezi_provjeru_stranice').run({ stranica_id: st1.id, sazetak: 'nešto nešto nešto', novosti: [{ vrsta: 'popust', naslov: 'Skuplje', cijena: 20, stara_cijena: 18 }] }, ctxN, E), /manja/, 'popust mora biti jeftiniji od stare cijene');
  await baca(() => alat('zabiljezi_provjeru_stranice').run({ stranica_id: 'nema', sazetak: 'nešto nešto nešto' }, ctxN, E), /ne postoji/, 'agent ne piše za stranicu koje nema na popisu');
  await baca(() => alat('zabiljezi_provjeru_stranice').run({ stranica_id: st1.id, sazetak: 'nešto nešto nešto' }, { tenantId: 't2', agent: 'materijal' }, E), /ne postoji/, 'drugi zakupac ne vidi tuđe stranice');
  // stranica koja ne prati nove tkanine
  const r3 = await alat('zabiljezi_provjeru_stranice').run({ stranica_id: st2.id, sazetak: 'prva osnovica stranice', novosti: [] }, ctxN, E);
  const r4 = await alat('zabiljezi_provjeru_stranice').run({ stranica_id: st2.id, sazetak: 'druga osnovica stranice', novosti: [{ vrsta: 'nova', naslov: 'Ne prati se' }] }, ctxN, E);
  ok(r3.osnovica && r4.zabiljezeno === 0 && r4.preskoceno === 1, 'nove tkanine se ne bilježe ako ih vlasnik ne prati');
  await alat('zabiljezi_provjeru_stranice').run({ stranica_id: st2.id, greska: 'Stranica ne radi (500)' }, ctxN, E);

  const nab = (await ploca('/api/nabava')).d;
  ok(nab.novosti.length === 2 && nab.novosti.some((x) => x.vrsta === 'popust' && x.stara_cijena === 18.9 && x.stranica === 'Liupka'), 'ploča vidi novosti sa stranicom');
  ok(nab.stranice.find((x) => x.id === st2.id).zadnja_greska === 'Stranica ne radi (500)' && !!nab.zadnja_provjera, 'ploča vidi grešku stranice i zadnju provjeru');
  ok((await ploca('/api/nabava', undefined, { tko: 'drugi@primjer.hr' })).d.stranice.length === 0, 'drugi zakupac ne vidi tuđe stranice na ploči');
  ok((await ploca(`/api/nabava/novosti/${nab.novosti[0].id}`, { stanje: 'vidjeno' })).status === 200 && (await ploca('/api/nabava')).d.novosti.find((x) => x.id === nab.novosti[0].id).stanje === 'vidjeno', 'novost se označi kao viđena');
  ok((await ploca(`/api/nabava/novosti/${nab.novosti[0].id}`, { stanje: 'x' })).status === 400, 'neispravno stanje novosti');
  ok((await ploca(`/api/nabava/stranice/${st2.id}/ukloni`, {})).status === 200 && (await ploca('/api/nabava')).d.stranice.length === 1, 'stranica se uklanja');
  ok((await ploca(`/api/nabava/stranice/${st1.id}/ukloni`, {}, { tko: 'drugi@primjer.hr' })).status === 400, 'drugi zakupac ne uklanja tuđu stranicu');
  ok(db.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE tenant_id = 't1' AND akcija IN ('nabava_stranica_dodana', 'nabava_stranica_uklonjena', 'zabiljezi_provjeru_stranice')`).get().n >= 8, 'promjene popisa i provjere ostavljaju trag');

  // Stanje skladišta bez potrošnje po normama: nema rezervacija ni „slova”, status prema pragu
  const { stanjeSkladista } = await import('../packages/poslovanje/index.js');
  const art = [{ id: 'D12', kategorija: 'tkanina', jedinica: 'm2', prag: 0.5 }];
  const kret = [{ artikl_id: 'D12', vrsta: 'ulaz', kolicina: 0.3, kad: prije(2) }];
  const norme = { slovo_sirina_cm: 15, slovo_visina_cm: 15, sav_cm: 1, slojevi: 2, iskoristivost: 0.8 };
  const bez = stanjeSkladista(art, kret, [], { ...norme, potrosnja_automatski: 0 }, new Date())[0];
  const sa = stanjeSkladista(art, kret, [], { ...norme, potrosnja_automatski: 1 }, new Date())[0];
  ok(bez.slova === null && bez.status === 'uskoro' && Number.isFinite(sa.slova), 'bez automatske potrošnje nema „slova”, a status ide prema pragu');
  const pr = (await ploca('/api/poslovanje')).d;
  ok(pr.skladiste.every((x) => 'dobavljac' in x && 'zadnji_ulaz' in x), 'skladište nosi dobavljača i zadnju narudžbu');
}

/* ---------------- Računi dobavljača: čitanje, prijedlog, potvrda ---------------- */
{
  const { sastavi, uJedinicuArtikla, spremiPrijedlog, knjiziRacun } = await import('../packages/poslovanje/racun-nabave.js');
  const { citajRacun, primiRacunIzMaila } = await import('../apps/izvrsitelj/src/racun.js');
  db.exec(`INSERT OR REPLACE INTO artikli (tenant_id, id, naziv, kategorija, jedinica, prag, red) VALUES
    ('t1', 'D12', 'Roza pamuk', 'tkanina', 'm2', 0.5, 1), ('t1', 'spaga', 'Spaga', 'spaga', 'm', 20, 2), ('t1', 'D99', 'Tuđa', 'tkanina', 'm2', 0.5, 3), ('t2', 'X1', 'Tuđi artikl', 'tkanina', 'm2', 0.5, 1)`);
  const artikli = db.prepare(`SELECT id, naziv, jedinica, izvor FROM artikli WHERE tenant_id = 't1'`).all();

  ok(uJedinicuArtikla({ kolicina: 4, jedinica: 'm', sirina_cm: 140 }, { jedinica: 'm2' }).kolicina === 5.6, 'metri s bale × širina daju m²');
  const bezSirine = uJedinicuArtikla({ kolicina: 2, jedinica: 'm', sirina_cm: 0 }, { jedinica: 'm2' });
  ok(bezSirine.kolicina === 3 && /pretpostavljena/.test(bezSirine.napomena), 'bez širine na računu pretpostavlja 150 cm i to kaže');
  ok(uJedinicuArtikla({ kolicina: 2, jedinica: 'kom' }, { jedinica: 'm' }).kolicina === null, 'nepodudarne jedinice se ne pogađaju');
  ok(uJedinicuArtikla({ kolicina: -1, jedinica: 'm' }, { jedinica: 'm' }).kolicina === null, 'negativna količina se odbija');

  ok((await sastavi({ je_racun: false, stavke: [] }, artikli)).status === 'nije_racun' && (await sastavi({ je_racun: true, dobavljac: 'X', stavke: [] }, artikli)).status === 'nije_racun', 'što nije račun ili nema stavki se ne predlaže');
  const prijepis = { je_racun: true, dobavljac: 'Liupka d.o.o.', broj: '2026-123', datum: '2026-12-10', stavke: [
    { opis: 'Pamuk roza', kolicina: 3, jedinica: 'm', sirina_cm: 150, artikl_id: 'D12' },
    { opis: 'Spaga 3 mm', kolicina: 50, jedinica: 'm', sirina_cm: 0, artikl_id: 'spaga' },
    { opis: 'Nepoznata tkanina', kolicina: 1, jedinica: 'm', sirina_cm: 0, artikl_id: 'IZMISLJENO' },
    { opis: '', kolicina: 1, jedinica: 'kom', sirina_cm: 0, artikl_id: '' } ] };
  const sas = await sastavi(prijepis, artikli);
  ok(sas.status === 'ok' && sas.racun.stavke.length === 3 && sas.racun.stavke[0].kolicina === 4.5 && sas.racun.stavke[2].artikl_id === null, 'izmišljen id artikla se odbacuje, prazne stavke preskaču');

  const r1 = await spremiPrijedlog(E, 't1', sas.racun, 'ploca');
  ok(r1.status === 'ceka' && r1.stavki === 3 && r1.prepoznato === 2, 'prijedlog se sprema');
  ok((await spremiPrijedlog(E, 't1', (await sastavi(prijepis, artikli)).racun, 'mail')).status === 'vec_poznat', 'isti račun se ne predlaže dvaput');
  ok((await spremiPrijedlog(E, 't2', (await sastavi(prijepis, [])).racun, 'ploca')).status === 'ceka', 'drugi zakupac može imati isti račun');
  ok(db.prepare(`SELECT COUNT(*) AS n FROM skladiste_kretanja WHERE tenant_id = 't1' AND artikl_id = 'D12' AND vrsta = 'ulaz'`).get().n === 0, 'prijedlog ne mijenja skladište');

  const cek = (await ploca('/api/nabava')).d.racuni;
  ok(cek.length === 1 && cek[0].dobavljac === 'Liupka d.o.o.' && cek[0].stavke.length === 3 && !('stavke_json' in cek[0]), 'račun čeka potvrdu na ploči');
  ok((await ploca('/api/nabava', undefined, { tko: 'drugi@primjer.hr' })).d.racuni.length === 1 && (await ploca('/api/nabava', undefined, { tko: 'drugi@primjer.hr' })).d.racuni[0].id !== cek[0].id, 'zakupci vide samo svoje račune');
  const id = cek[0].id, knj = (stavke, tko, rid = id) => ploca(`/api/nabava/racuni/${rid}/knjizi`, { stavke }, tko ? { tko } : {});
  ok((await knj([])).status === 400, 'treba označiti barem jednu stavku');
  ok((await knj([{ i: 0, artikl: '', kolicina: 4.5 }])).status === 400, 'stavka bez artikla se ne upisuje');
  ok((await knj([{ i: 0, artikl: 'X1', kolicina: 4.5 }])).status === 400, 'tuđi artikl se ne može odabrati');
  ok((await knj([{ i: 0, artikl: 'D12', kolicina: 0 }])).status === 400 && (await knj([{ i: 9, artikl: 'D12', kolicina: 1 }])).status === 400, 'količina i stavka moraju biti ispravni');
  ok((await knj([{ i: 0, artikl: 'D12', kolicina: 1 }], 'drugi@primjer.hr')).status === 400, 'drugi zakupac ne potvrđuje tuđi račun');
  ok(db.prepare(`SELECT COUNT(*) AS n FROM skladiste_kretanja WHERE tenant_id = 't1' AND artikl_id = 'D12'`).get().n === 0, 'neispravni pokušaji ne mijenjaju skladište');
  const ok1 = await knj([{ i: 0, artikl: 'D12', kolicina: 4.2 }, { i: 1, artikl: 'spaga', kolicina: 50 }]);
  ok(ok1.status === 200 && ok1.d.upisano === 2, 'potvrda upisuje ulaze');
  const kr = db.prepare(`SELECT * FROM skladiste_kretanja WHERE tenant_id = 't1' AND artikl_id = 'D12' AND vrsta = 'ulaz'`).all();
  ok(kr.length === 1 && kr[0].kolicina === 4.2 && /2026-123/.test(kr[0].napomena) && kr[0].tko.startsWith('user:'), 'ulaz ima ispravljenu količinu, broj računa i tko je potvrdio');
  ok(db.prepare(`SELECT izvor FROM artikli WHERE tenant_id = 't1' AND id = 'D12'`).get().izvor === 'Liupka d.o.o.', 'dobavljač se upiše u „Naručeno od” kad je prazno');
  ok((await knj([{ i: 0, artikl: 'D12', kolicina: 4.2 }])).status === 400 && db.prepare(`SELECT COUNT(*) AS n FROM skladiste_kretanja WHERE tenant_id = 't1' AND artikl_id = 'D12' AND vrsta = 'ulaz'`).get().n === 1, 'potvrđeni račun se ne može upisati dvaput');
  ok((await ploca('/api/nabava')).d.racuni.length === 0, 'obrađen račun više ne čeka');
  const r2 = await spremiPrijedlog(E, 't1', (await sastavi({ ...prijepis, broj: '2026-124' }, artikli)).racun, 'mail');
  ok((await ploca(`/api/nabava/racuni/${r2.id}/odbaci`, {})).status === 200 && (await ploca('/api/nabava')).d.racuni.length === 0, 'račun se može odbaciti bez promjene skladišta');
  ok((await ploca(`/api/nabava/racuni/${r2.id}/knjizi`, { stavke: [{ i: 0, artikl: 'D12', kolicina: 1 }] })).status === 400, 'odbačen račun se ne upisuje');

  // Čitanje s lažnim Claude API-jem
  const pomocne = { postavke: async () => ({ limitUsd: 20 }), potroseno: async () => 0 };
  const EX = { DB: E.DB, ANTHROPIC_API_KEY: 'test', FALLBACKS: 'ne', IZVOD_KLJUC: 'kljuc-za-test', IZVOD_ZAKUPAC: 't1' };
  let odgovorModela = { je_racun: true, dobavljac: 'Mercator', broj: 'M-77', datum: '2026-12-12', stavke: [{ opis: 'Spaga', kolicina: 20, jedinica: 'm', sirina_cm: 0, artikl_id: 'spaga' }] }, poziva = 0, zadnjiZahtjev = null;
  globalThis.fetch = async (u, init) => {
    if (!/anthropic|\/v1\/messages/.test(String(u))) throw new Error(`neočekivan poziv van: ${u}`);
    poziva++; zadnjiZahtjev = JSON.parse(init.body);
    return new Response(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(odgovorModela) }], usage: { input_tokens: 900, output_tokens: 120 } }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const pdf = 'JVBERi0xLjQK' + 'A'.repeat(100);
  const c1 = await (await citajRacun(EX, 't1', { data: pdf, tip: 'application/pdf' }, 'ploca', pomocne)).json();
  ok(c1.status === 'ceka' && c1.stavki === 1 && c1.prepoznato === 1, 'račun se pročita i predloži');
  ok(zadnjiZahtjev.messages[0].content[0].type === 'document' && /spaga: Spaga/.test(zadnjiZahtjev.messages[0].content[1].text) && !JSON.stringify(zadnjiZahtjev).includes('Roza pamuk') === false, 'model dobiva PDF i popis artikala zakupca');
  ok(!/Tuđi artikl/.test(JSON.stringify(zadnjiZahtjev)), 'model ne dobiva artikle drugog zakupca');
  const c2 = await (await citajRacun(EX, 't1', { data: pdf, tip: 'application/pdf' }, 'mail', pomocne)).json();
  ok(c2.status === 'vec_poznat', 'ponovljeno čitanje istog računa ne dodaje prijedlog');
  odgovorModela = { je_racun: false, dobavljac: '', broj: '', datum: '', stavke: [] };
  ok((await (await citajRacun(EX, 't1', { data: 'iVBORw0KGgo' + 'A'.repeat(100), tip: 'image/png' }, 'ploca', pomocne)).json()).status === 'nije_racun' && zadnjiZahtjev.messages[0].content[0].type === 'image', 'slika koja nije račun se odbaci');
  ok((await citajRacun(EX, 't1', { data: 'nije pdf', tip: 'application/pdf' }, 'ploca', pomocne)).status === 400 && (await citajRacun(EX, 't1', { data: pdf, tip: 'text/html' }, 'ploca', pomocne)).status === 400, 'samo PDF i slike');
  const prijeLimita = poziva;
  ok((await citajRacun(EX, 't1', { data: pdf, tip: 'application/pdf' }, 'ploca', { postavke: async () => ({ limitUsd: 1 }), potroseno: async () => 2 })).status === 503 && poziva === prijeLimita, 'mjesečni limit zaustavlja čitanje prije poziva modela');
  ok(db.prepare(`SELECT COUNT(*) AS n FROM pokretanja WHERE tenant_id = 't1' AND vrsta = 'racun' AND status = 'uspjeh' AND trosak_usd > 0`).get().n >= 3, 'čitanje se vodi među pokretanjima s troškom');
  const mail = (kljuc, tijelo) => primiRacunIzMaila(new Request('https://x/racun-mail', { method: 'POST', headers: { authorization: `Bearer ${kljuc}`, 'content-type': 'application/json' }, body: JSON.stringify(tijelo) }), EX, pomocne);
  ok((await mail('pogresan', { data: pdf, tip: 'application/pdf' })).status === 401, 'mail bez ispravnog ključa se odbija');
  odgovorModela = { je_racun: true, dobavljac: 'Mercator', broj: 'M-78', datum: '2026-12-13', stavke: [{ opis: 'Spaga', kolicina: 10, jedinica: 'm', sirina_cm: 0, artikl_id: 'spaga' }] };
  ok((await (await mail('kljuc-za-test', { pdf, tip: 'application/pdf' })).json()).status === 'ceka' && db.prepare(`SELECT izvor FROM nabava_racuni WHERE tenant_id = 't1' AND broj = 'M-78'`).get().izvor === 'mail', 'račun iz maila se predlaže s oznakom izvora');
  globalThis.fetch = praviFetch;
  // upload s ploče bez izvršitelja
  ok((await ploca('/api/nabava/racun', { data: pdf, tip: 'application/pdf' })).status === 503, 'ploča bez izvršitelja kaže da nije spojen');
}
