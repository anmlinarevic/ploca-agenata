/* Brojke koje ploča već povlači, za agente: mreže (Meta), web (Search Console), prodaja (tjedni upisi i Parra) i financije (Parra).
 * Isti izračun kao stranice Mreže, Web, Prodaja i Financije (packages/poslovanje), pa agent vidi iste brojke kao vlasnik.
 * Samo čitanje baze: MCP nema ključeve vanjskih usluga i ništa ne zove prema van. Izlaz je sažet jer izvršitelj
 * rezultat alata reže na 20 000 znakova; zato se popisi skraćuju dok odgovor ne stane (MAX_ZNAKOVA). */
import { pregledMreza } from '../../../packages/poslovanje/meta.js';
import { pregledWeba } from '../../../packages/poslovanje/gsc.js';
import { pregledProdaje } from '../../../packages/poslovanje/prodaja.js';
import { pregledFinancija } from '../../../packages/poslovanje/financije.js';

export const MAX_ZNAKOVA = 18000;
const DAN = 86400000;
const parse = (s) => { try { return s == null ? null : JSON.parse(s); } catch { return null; } };
const broj = (v, def, min, max, ime) => {
  if (v == null || v === '') return def;
  const x = Number(v);
  if (!Number.isInteger(x) || x < min || x > max) throw new Error(`${ime}: cijeli broj od ${min} do ${max}`);
  return x;
};
const tekst = (v, ime) => {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || v.length > 80) throw new Error(`${ime}: tekst do 80 znakova`);
  return v.trim();
};
/** Upit za razdoblje samo ako ga je agent naveo; inače `zadano`. */
const razdobljeIz = (a, zadano) => (a.dana != null || a.od || a.do ? { dana: a.dana, od: a.od, do: a.do } : zadano);

/** Ponedjeljak tjedna za datum YYYY-MM-DD. */
const ponedjeljakOd = (d) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
/** Dnevni niz [{datum, ...brojke}] u tjedne zbrojeve [{tjedan_od, dana, ...}] kad je dulji od 31 dana. */
function niz(dani, polja) {
  if (dani.length <= 31) return { po: 'dan', redovi: dani.map((d) => Object.fromEntries([['datum', d.datum], ...polja.map((p) => [p, d[p] ?? null])])) };
  const tj = new Map();
  for (const d of dani) {
    const k = ponedjeljakOd(d.datum);
    const t = tj.get(k) || Object.fromEntries([['tjedan_od', k], ['dana', 0], ...polja.map((p) => [p, 0])]);
    t.dana++; for (const p of polja) t[p] += d[p] || 0;
    tj.set(k, t);
  }
  return { po: 'tjedan', redovi: [...tj.values()] };
}

/** Skraćuje popise dok JSON ne stane u MAX_ZNAKOVA. `rezovi`: funkcije koje redom smanjuju rezultat (mijenjaju ga). */
function stisni(rez, rezovi) {
  let skraceno = false;
  for (const rez_ of rezovi) {
    if (JSON.stringify(rez).length <= MAX_ZNAKOVA) break;
    rez_(rez); skraceno = true;
  }
  if (skraceno) rez.skraceno = 'Odgovor je skraćen da stane agentu. Za više detalja suzi upit (jedan račun, kraće razdoblje, manji limit).';
  return rez;
}

const RAZDOBLJE_DANA = (min, opisZadano) => ({
  dana: { type: 'integer', minimum: min, maximum: 366, description: `Zadnjih N dana. ${opisZadano}` },
  od: { type: 'string', description: 'Početak razdoblja, YYYY-MM-DD (umjesto `dana`).' },
  do: { type: 'string', description: 'Kraj razdoblja, YYYY-MM-DD, najkasnije jučer.' },
});

// ---------------- Mreže ----------------
const SORT_OBJAVA = { najnovije: 'objavljeno DESC', pregledi: 'pregledi DESC, objavljeno DESC', spremanja: 'spremanja DESC, objavljeno DESC' };

async function mreze(a, { tenantId }, env) {
  const sada = new Date();
  const limit = broj(a.objava, 8, 0, 50, 'objava');
  const redoslijed = a.redoslijed ?? 'najnovije';
  if (!SORT_OBJAVA[redoslijed]) throw new Error(`redoslijed: ${Object.keys(SORT_OBJAVA).join(', ')}`);
  const trazi = tekst(a.racun, 'racun')?.replace(/^@/, '').toLowerCase() ?? null;
  if (a.mreza != null && !['facebook', 'instagram', 'tiktok'].includes(a.mreza)) throw new Error('mreza: facebook, instagram ili tiktok');

  const p = await pregledMreza(env, tenantId, sada, razdobljeIz(a, { dana: 28 }));
  // TikTok račun ima brojke tek kad je TikTok spojen na ploči i barem jednom pročitan; do tada je među računima bez brojki.
  const imaBrojke = (x) => x.mreza !== 'tiktok' || !!x.zadnjeUspjesno;
  let racuni = p.racuni.filter((r) => imaBrojke(r) && (!a.mreza || r.mreza === a.mreza)
    && (!trazi || r.id.toLowerCase() === trazi || r.naziv.replace(/^@/, '').toLowerCase() === trazi));
  if (trazi && !racuni.length) throw new Error(`Nema računa s brojkama „${a.racun}”. Računi: ${p.racuni.map((r) => `${r.naziv} (${r.mreza}, id ${r.id})`).join('; ') || 'nijedan'}`);
  const jedan = racuni.length === 1;
  const r = p.razdoblje;

  // Objave u razdoblju sa svim brojkama (stranica ih prikazuje sažetije). TikTok objave imaju i prosjek gledanja i udio gledanja do kraja.
  const objaveIz = async (tablica, stupci, lista) => (limit === 0 || !lista.length ? [] : (await env.DB.prepare(
    `SELECT racun_id, vrsta, objavljeno, opis, poveznica, pregledi, doseg, lajkovi, komentari, spremanja, dijeljenja${stupci}
     FROM ${tablica} WHERE tenant_id = ? AND racun_id IN (${lista.map(() => '?').join(',')}) AND objavljeno >= ? AND objavljeno < ?
     ORDER BY ${SORT_OBJAVA[redoslijed]}`,
  ).bind(tenantId, ...lista.map((x) => x.id), `${r.od}T00:00:00Z`, new Date(Date.parse(`${r.do}T00:00:00Z`) + DAN).toISOString()).all()).results);
  const objave = [
    ...(await objaveIz('meta_objave', '', racuni.filter((x) => x.mreza !== 'tiktok'))),
    ...(await objaveIz('tiktok_objave', ', prosjek_gledanja AS prosjekGledanjaS, do_kraja AS doKraja', racuni.filter((x) => x.mreza === 'tiktok'))),
  ];

  const ostali = [
    ...p.racuni.filter((x) => !imaBrojke(x)).map((x) => ({ mreza: x.mreza, naziv: x.naziv, razlog: 'TikTok još nije spojen na ploči (Mreže → TikTok → Spoji TikTok).' })),
    ...(await env.DB.prepare(`SELECT mreza, naziv FROM racuni WHERE tenant_id = ? AND aktivan = 1 AND mreza NOT IN ('facebook', 'instagram', 'tiktok')`).bind(tenantId).all()).results
      .map((x) => ({ mreza: x.mreza, naziv: x.naziv, razlog: 'Ploča brojke ove mreže još ne povlači.' })),
  ];

  const rez = {
    danas: p.danas,
    razdoblje: r,
    napomena: 'Pregledi i doseg za razdoblje su zbroj dnevnih brojki (doseg zato nije broj različitih ljudi). `promjena` je postotak naspram prethodnog razdoblja iste duljine; null znači da prethodno razdoblje nije cijelo učitano. `meta28` su Metini zbrojevi za zadnjih 28 dana. Opisi objava su skraćeni na 90 znakova.',
    racuni: racuni.map((x) => {
      const d = x.podaci, rr = x.razdoblje || {};
      const k = d.kadObjaviti;
      return {
        id: x.id, mreza: x.mreza, naziv: x.naziv, usluga: x.usluga, status: x.status, zadnjeUspjesno: x.zadnjeUspjesno,
        ...(x.greska ? { greska: x.greska } : {}), ...(x.upozorenja.length ? { upozorenja: x.upozorenja } : {}),
        ...(rr.dnevnoGreska ? { dnevnoGreska: rr.dnevnoGreska } : {}),
        pratitelji: d.pratitelji, pratiteljiRast: d.pratiteljiRast, pratiteljiOd: d.pratiteljiOd,
        razdoblje: { pregledi: rr.pregledi ?? null, doseg: rr.doseg ?? null, objava: rr.objaveBroj ?? 0 },
        meta28: { pregledi: d.pregledi28, preglediPromjena: d.preglediPromjena, doseg: d.doseg28, dosegPromjena: d.dosegPromjena },
        zadnjih5: { prosjekPregleda: d.prosjekZadnjih5, prethodnih5: d.prosjekPrethodnih5, promjena: d.promjena5 },
        spremanjaPoObjavi: d.spremanjaPoObjavi,
        kadObjaviti: {
          uzorak: k.uzorak,
          sat: k.sat ? { sat: p.sati[k.sat.indeks], medijanPregleda: k.sat.medijan, objava: k.sat.objava } : null,
          dan: k.dan ? { dan: p.dani[k.dan.indeks], medijanPregleda: k.dan.medijan, objava: k.dan.objava } : null,
        },
        uvidi: d.uvidi.map((u) => u.tekst),
        ...(x.tiktok ? { gledanje: {
          uzorak: x.tiktok.uzorak, prosjekGledanjaS: x.tiktok.prosjekGledanja, doKraja: x.tiktok.doKraja, zadrzanoNakon3s: x.tiktok.zadrzano3s, izvori: x.tiktok.izvori,
          napomena: 'Zadnjih do 10 objava s TikTokovim uvidima, ponderirano pregledima. doKraja i zadrzanoNakon3s su udjeli (0 do 1).',
        } } : {}),
        ...(jedan ? { niz: niz(rr.serija || [], ['pregledi', 'doseg']) } : {}),
        objave: objave.filter((o) => o.racun_id === x.id).slice(0, limit).map(({ racun_id, ...o }) => o),
      };
    }),
    ...(ostali.length ? { bezBrojki: ostali } : {}),
    ...(jedan ? {} : { savjet: 'Za niz po danima (ili tjednima) i više objava navedi `racun`.' }),
  };
  const najvise = (n) => (x) => x.racuni.forEach((y) => { y.objave = y.objave.slice(0, n); });
  return stisni(rez, [
    najvise(20), najvise(10), najvise(5), najvise(3),
    (x) => x.racuni.forEach((y) => { if (y.niz?.redovi.length > 20) y.niz.redovi = y.niz.redovi.slice(-20); }),
    najvise(0),
  ]);
}

// ---------------- Web (Search Console) ----------------
const bezHosta = (u) => String(u || '').replace(/^https?:\/\/[^/]+/, '') || '/';

async function web(a, { tenantId }, env) {
  const limit = broj(a.limit, 20, 1, 25, 'limit');
  // MCP ne zove Google: bez ključa pregledWeba uzima popise iz baze; ova funkcija samo osigurava da se ništa ne pošalje van.
  const nemaVan = async () => { throw new Error('MCP ne zove Search Console'); };
  const p = await pregledWeba(env, tenantId, new Date(), razdobljeIz(a, null), { fetchFn: nemaVan });
  const z = p.zadnjih;
  const stavka = (s) => ({ kljuc: s.kljuc, klikovi: s.klikovi, pojavljivanja: s.pojavljivanja, ctr: s.ctr, pozicija: s.pozicija,
    ...(s.klikoviPrije != null ? { klikoviPrije: s.klikoviPrije } : {}), ...(s.pozicijaPrije != null ? { pozicijaPrije: s.pozicijaPrije, pomak: s.pomak } : {}) });
  const tocniPopisi = p.razdoblje ? p.razdoblje.popisi.tocno : true;
  const nisu = p.indeks.filter((x) => x.presuda && !x.uIndeksu);
  const rez = {
    gsc: { povezan: !!p.gsc.zadnjeUspjesno, svojstvo: p.gsc.svojstvo, zadnjeUspjesno: p.gsc.zadnjeUspjesno, doDatuma: p.gsc.doDatuma,
      ...(p.gsc.greska ? { greska: p.gsc.greska } : {}), ...(p.gsc.upozorenja.length ? { upozorenja: p.gsc.upozorenja } : {}) },
    razdoblje: p.razdoblje ? { od: p.razdoblje.od, do: p.razdoblje.do, dana: p.razdoblje.dana, pokriveno: p.razdoblje.pokriveno } : z ? { od: z.od, do: z.do, dana: 28 } : null,
    napomena: 'Search Console ima konačne brojke s 2 do 3 dana kašnjenja. `promjene.pozicija` > 0 znači bliže vrhu. ctr je udio 0..1.'
      + (tocniPopisi ? '' : ' Popisi upita, stranica i zemalja su za zadnjih 28 dana, ne za traženo razdoblje (zbrojevi i niz jesu za traženo razdoblje).'),
    zbroj: z, prethodno: p.prethodnih, promjene: p.promjene,
    uvidi: p.uvidi.map((u) => u.tekst),
    upiti: p.upiti.slice(0, limit).map(stavka),
    stranice: p.stranice.slice(0, limit).map((s) => ({ ...stavka(s), kljuc: bezHosta(s.kljuc) })),
    zemlje: p.zemlje.slice(0, 10).map((s) => ({ ...stavka(s), naziv: s.naziv })),
    indeks: { provjereno: p.indeks.length, uIndeksu: p.indeks.filter((x) => x.uIndeksu).length,
      nisuUIndeksu: nisu.map((x) => ({ url: bezHosta(x.url), pokrivenost: x.pokrivenost, zadnjePuzanje: x.zadnjePuzanje })),
      drugiKanonski: p.indeks.filter((x) => x.drugiKanonski).map((x) => bezHosta(x.url)) },
    sitemapi: p.sitemapi.map((s) => ({ putanja: s.putanja, adresa: s.adresa, greske: s.greske, upozorenja: s.upozorenja, zadnjePreuzeto: s.zadnjePreuzeto })),
    niz: niz(p.dani, ['klikovi', 'pojavljivanja']),
  };
  return stisni(rez, [
    (x) => { x.upiti = x.upiti.slice(0, 10); x.stranice = x.stranice.slice(0, 10); },
    (x) => { if (x.niz.redovi.length > 20) x.niz.redovi = x.niz.redovi.slice(-20); },
  ]);
}

// ---------------- Prodaja ----------------
async function prodaja(a, { tenantId }, env) {
  const p = await pregledProdaje(env, tenantId, new Date(), razdobljeIz(a, {}));
  return {
    ...p,
    napomena: 'Upiti su tjedni ručni upis vlasnika (po vrsti i izvoru), pa se razdoblje zaokružuje na cijele tjedne od ponedjeljka do nedjelje. '
      + 'Ponude su iz programa za račune (Parra) po datumu ponude, bez podataka o kupcima. `upitiUPonudu` je postotak upita za koje je poslana ponuda. '
      + '`doseg` je zbroj dnevnog dosega Meta računa za isto razdoblje (null ako nije cijelo učitano).',
  };
}

// ---------------- Financije ----------------
async function financije(a, { tenantId }, env) {
  const upit = a.mjeseci != null || a.od || a.do ? { mjeseci: a.mjeseci, od: a.od, do: a.do } : {};
  const p = await pregledFinancija(env, tenantId, new Date(), upit);
  const { stavke, prijedlozi, dobavljaci, ...detalji } = p.detalji;
  return {
    ...p,
    detalji: { ...detalji, cekaPotvrdu: prijedlozi.length },
    napomena: 'Prihod je zbroj prihvaćenih ponuda iz Parre po mjesecu isporuke (EUR); naplaceno je stvarno uplaćeno. `agenti` je trošak AI agenata u USD. '
      + (p.troskovi.spojeno
        ? '`troskovi` i `mjeseci[].izvod` su zbrojevi s izvoda žiro računa po datumu uplate; `rezultat` je uplate minus troškovi. Štednja i privatne isplate nisu trošak. '
          + 'Za mjesece u `nedostaju` i za troškove plaćene izvan žiro računa podataka nema: ne procjenjuj ih. Marža po usluzi se ne može izračunati.'
        : 'Troškovi obrta (izvodi banke) još nisu upisani, pa se dobit i marža ne mogu izračunati: ne procjenjuj ih.'),
  };
}

export const POSLOVANJE = [
  {
    name: 'dohvati_mreze',
    description: 'Brojke s Instagrama, Facebooka i TikToka koje ploča povlači (isto kao stranica Mreže): po računu pratitelji, pregledi i doseg za razdoblje s usporedbom, '
      + 'prosjek zadnjih 5 objava naspram prethodnih 5, spremanja, najbolji sat i dan objave, zaključci ploče i objave s brojkama '
      + '(pregledi, doseg, lajkovi, komentari, spremanja, dijeljenja). TikTok računi imaju i `gledanje` (prosječno gledanje, udio do kraja, zadržano nakon 3 s, izvori prometa). '
      + 'Zadano zadnjih 28 dana i svi aktivni računi.',
    inputSchema: {
      type: 'object',
      properties: {
        ...RAZDOBLJE_DANA(1, 'Zadano 28 (do jučer).'),
        mreza: { type: 'string', enum: ['facebook', 'instagram', 'tiktok'] },
        racun: { type: 'string', description: 'Jedan račun: naziv (npr. @piccolini.sivanje) ili id. Tada dobiješ i niz po danima ili tjednima.' },
        objava: { type: 'integer', minimum: 0, maximum: 50, default: 8, description: 'Najviše objava po računu u razdoblju.' },
        redoslijed: { type: 'string', enum: Object.keys(SORT_OBJAVA), default: 'najnovije' },
      },
      additionalProperties: false,
    },
    run: mreze,
  },
  {
    name: 'dohvati_web',
    description: 'Google Search Console za piccoliniplay.hr (isto kao stranica Web): klikovi, pojavljivanja, CTR i pozicija s usporedbom, '
      + 'najvažniji upiti i stranice s pomakom pozicije, zemlje, što nije u Googleovom indeksu, sitemapi, niz po danima ili tjednima i zaključci ploče. Zadano zadnjih 28 dana.',
    inputSchema: {
      type: 'object',
      properties: {
        ...RAZDOBLJE_DANA(1, 'Zadano 28 (do zadnjeg dana s konačnim brojkama).'),
        limit: { type: 'integer', minimum: 1, maximum: 25, default: 20, description: 'Koliko upita i stranica.' },
      },
      additionalProperties: false,
    },
    run: web,
  },
  {
    name: 'dohvati_prodaju',
    description: 'Prodaja (isto kao stranica Prodaja): upiti po vrsti (banner, igraonica) i izvoru (instagram, facebook, tiktok, google, ai, preporuka, ostalo), '
      + 'ponude iz Parre po stanju i iznosu, udio upita koji su dobili ponudu, tjedni niz i usporedba s prethodnim razdobljem. Zadano zadnja 4 završena tjedna.',
    inputSchema: { type: 'object', properties: RAZDOBLJE_DANA(7, 'Najmanje 7, zadano 28 (do zadnje završene nedjelje).'), additionalProperties: false },
    run: prodaja,
  },
  {
    name: 'dohvati_financije',
    description: 'Financije (isto kao stranica Financije): prihod i naplaćeno po mjesecu isporuke (šivanje i igraonica), ponude koje čekaju uplatu, '
      + 'isporučeno bez računa, trošak AI agenata, usporedba s prethodnim razdobljem i zbrojevi s izvoda žiro računa (troškovi, štednja, privatne isplate, stanje). Zadano zadnjih 6 mjeseci.',
    inputSchema: {
      type: 'object',
      properties: {
        mjeseci: { type: 'integer', minimum: 1, maximum: 24, description: 'Zadnjih N mjeseci do tekućeg. Zadano 6.' },
        od: { type: 'string', description: 'Prvi mjesec, YYYY-MM (umjesto `mjeseci`).' },
        do: { type: 'string', description: 'Zadnji mjesec, YYYY-MM.' },
      },
      additionalProperties: false,
    },
    run: financije,
  },
];
