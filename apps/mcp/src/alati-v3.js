/* Alati za nove odjele (leadovi, web, kampanje, zakazano, propisi, upiti). Zakupac i agent dolaze iz tokena.
 * Nema alata za slanje poruka, spajanje PR-a, odobravanje ni pokretanje kampanje: to radi samo vlasnik na ploči. */
import { pregledLeadova } from '../../../packages/poslovanje/leadovi.js';
import { pregledZakazanog, pregledObveza, zakazi, otkaziZakazano } from '../../../packages/poslovanje/zakazano.js';
import { pregledWebova } from '../../../packages/poslovanje/webstranice.js';
import { predloziStranicu, otvoriPr, dopuniPr, popisDatoteka, procitajDatoteku, SMJESTAJI } from '../../../packages/poslovanje/github.js';
import { predloziKampanju, pregledKampanja, zatraziPromjenu, MAX_STROP, KANALI } from '../../../packages/poslovanje/kampanje.js';
import { stranicePrema, zabiljeziProvjeru } from '../../../packages/poslovanje/nabava.js';
import { pregledCjenika } from '../../../packages/poslovanje/cjenik.js';
import { upitiZaNacrt, spremiNacrt } from '../../../packages/poslovanje/poruke.js';
import { datumZagreb } from '../../../packages/poslovanje/index.js';
import { IZVRSNI, MARKETINSKI } from './alati-pisanje.js';

const s = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const prazno = s({});
const str = { type: 'string' };
const nadzor = (env, ctx, akcija, entitet, id, poslije) =>
  env.DB.prepare(`INSERT INTO audit_log (tenant_id, kad, akter, akcija, entitet, entitet_id, poslije_json) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(ctx.tenantId, new Date().toISOString(), `agent:${ctx.agent}`, akcija, entitet, String(id), JSON.stringify(poslije)).run();

const datoteke = { type: 'array', minItems: 1, maxItems: 5, items: s({ putanja: str, sadrzaj: str }, ['putanja', 'sadrzaj']) };

export const V3 = [
  {
    name: 'dohvati_leadove',
    description: 'Leadovi bez osobnih podataka: broj, kanal, izvor, stadij, iznos, lijevak, prihod po izvoru i kampanji, medijan vremena do odgovora. Opcionalno od/do (YYYY-MM-DD).',
    inputSchema: s({ od: str, do: str }),
    run: async (a, ctx, env) => pregledLeadova(env, ctx.tenantId, { od: a.od, do: a.do, limit: 60 }),
  },
  {
    name: 'dohvati_zakazano',
    description: 'Što je zakazano: zakazani zadaci, podsjetnici, kampanje, odobrene objave s terminom i rokovi u idućih 45 dana.',
    inputSchema: prazno,
    run: async (_a, ctx, env) => pregledZakazanog(env, ctx.tenantId, datumZagreb()),
  },
  {
    name: 'zakazi',
    description: `Zakaži zadatak agentu ili podsjetnik vlasniku za kasnije (vrijeme ISO u UTC). Koristi samo kad posao stvarno mora biti kasnije; inače ga napravi odmah. Agenti: ${IZVRSNI.join(', ')}.`,
    inputSchema: s({ vrsta: { type: 'string', enum: ['zadatak', 'podsjetnik'] }, agent: { type: 'string', enum: IZVRSNI }, kad: str, opis: str }, ['vrsta', 'kad', 'opis']),
    run: async (a, ctx, env) => {
      if (a.vrsta === 'zadatak' && a.agent !== ctx.agent && ctx.agent !== 'koordinator') {
        if (ctx.agent !== 'marketing') throw new Error('Zadatke drugima zakazuju samo koordinator i voditelj marketinga.');
        if (!MARKETINSKI.includes(a.agent)) throw new Error(`Voditelj marketinga zakazuje samo marketinškim agentima: ${MARKETINSKI.join(', ')}.`);
      }
      const r = await zakazi(env, ctx.tenantId, a, `agent:${ctx.agent}`);
      await nadzor(env, ctx, 'zakazi', 'zakazano', r.id, a);
      return r;
    },
  },
  {
    name: 'otkazi_zakazano',
    description: 'Otkaži zakazanu stavku koju si sam zakazao (koordinator smije svaku).',
    inputSchema: s({ id: str }, ['id']),
    run: async (a, ctx, env) => {
      const x = await env.DB.prepare(`SELECT kreirao FROM zakazano WHERE tenant_id = ? AND id = ?`).bind(ctx.tenantId, a.id).first();
      if (!x) throw new Error('Stavka ne postoji');
      if (ctx.agent !== 'koordinator' && x.kreirao !== `agent:${ctx.agent}`) throw new Error('Nije tvoja stavka');
      await otkaziZakazano(env, ctx.tenantId, a.id);
      await nadzor(env, ctx, 'otkazi_zakazano', 'zakazano', a.id, {});
      return { ok: true };
    },
  },
  {
    name: 'dohvati_obveze',
    description: 'Rokovi obrta (doprinosi, porez, PO-SD, prag paušala) i koliko je ove godine primitaka prema pragu.',
    inputSchema: prazno,
    run: async (_a, ctx, env) => pregledObveza(env, ctx.tenantId, datumZagreb()),
  },
  {
    name: 'dohvati_cjenik',
    description: 'Cjenik koji je potvrdio vlasnik. Cijene mijenja samo vlasnik; agent ih čita.',
    inputSchema: prazno,
    run: async (_a, ctx, env) => pregledCjenika(env, ctx.tenantId),
  },
  {
    name: 'dohvati_webove',
    description: 'Sve web stranice s Search Console, GA4 i PageSpeed brojkama i pull requestovima (uključujući komentare vlasnika na vraćene).',
    inputSchema: prazno,
    run: async (_a, ctx, env) => pregledWebova(env, ctx.tenantId),
  },
  {
    name: 'popis_datoteka_stranice',
    description: 'Popis datoteka repozitorija web stranice (mapa: prazno za korijen, ili npr. vodici, akcija, cjenici).',
    inputSchema: s({ web_id: str, mapa: str }),
    run: async (a, ctx, env) => popisDatoteka(env, ctx.tenantId, a.web_id, a.mapa),
  },
  {
    name: 'procitaj_datoteku_stranice',
    description: 'Sadržaj datoteke web stranice s glavne grane (HTML, CSS, CSV, sitemap, _redirects).',
    inputSchema: s({ web_id: str, putanja: str }, ['putanja']),
    run: async (a, ctx, env) => procitajDatoteku(env, ctx.tenantId, a.web_id, a.putanja),
  },
  {
    name: 'predlozi_stranicu',
    description: `Nova landing ili SEO stranica iz predloška, kao pull request koji vlasnik pregleda i spoji. TI biraš gdje ide (smjestaj): „podstranica” /akcija/<slug>/ (kampanje, ne indeksira se), „korijen” /<slug> (trajna stranica usluge, indeksira se), „vodic” /vodici/<slug> (sadržaj za pretragu). Obrazloži izbor podacima (razlog). Za kampanju navedi kampanja_id. ${SMJESTAJI.join(', ')}.`,
    inputSchema: s({
      web_id: str, kampanja_id: str, smjestaj: { type: 'string', enum: SMJESTAJI }, razlog: str, slug: str,
      naslov: str, opis_meta: str, hero: str, podnaslov: str, cta_tekst: str, usluga: { type: 'string', enum: ['igraonica', 'sivanje', 'ostalo'] },
      slika: str, slika_opis: str,
      odjeljci: { type: 'array', maxItems: 8, items: s({ naslov: str, tekst: str, stavke: { type: 'array', items: str } }, ['naslov']) },
    }, ['smjestaj', 'razlog', 'slug', 'naslov', 'opis_meta', 'podnaslov', 'usluga']),
    run: async (a, ctx, env) => {
      const r = await predloziStranicu(env, ctx.tenantId, a, ctx.agent);
      await nadzor(env, ctx, 'predlozi_stranicu', 'pull_requesti', r.broj, { smjestaj: a.smjestaj, slug: a.slug, razlog: a.razlog });
      return r;
    },
  },
  {
    name: 'predlozi_izmjenu_stranice',
    description: 'Izmjena postojećih stranica kao pull request: šalji CIJELI novi sadržaj datoteke (prvo je pročitaj). Nove skripte, iframe, on* atributi i novi obrasci se odbijaju. Uz broj (postojeći PR vraćen s komentarom) dodaje ispravak na istu granu.',
    inputSchema: s({ web_id: str, naslov: str, opis: str, broj: { type: 'integer' }, datoteke }, ['datoteke']),
    run: async (a, ctx, env) => {
      if (a.broj) {
        const web = a.web_id || (await env.DB.prepare(`SELECT web_id FROM pull_requesti WHERE tenant_id = ? AND broj = ?`).bind(ctx.tenantId, a.broj).first())?.web_id;
        const r = await dopuniPr(env, ctx.tenantId, web, a.broj, a.datoteke);
        await nadzor(env, ctx, 'dopuni_pr', 'pull_requesti', a.broj, { datoteke: a.datoteke.map((d) => d.putanja) });
        return r;
      }
      if (!a.naslov || !a.opis) throw new Error('Za novi prijedlog navedi naslov i opis');
      const r = await otvoriPr(env, ctx.tenantId, { web_id: a.web_id, naslov: a.naslov, opis: a.opis, datoteke: a.datoteke, agent: ctx.agent, slug: a.naslov.toLowerCase().replace(/[^a-z0-9]+/g, '-') });
      await nadzor(env, ctx, 'predlozi_izmjenu', 'pull_requesti', r.broj, { naslov: a.naslov });
      return r;
    },
  },
  {
    name: 'dohvati_kampanje',
    description: 'Mjesečni budžet koji je odredio vlasnik (koliko je raspoređeno, koliko ostaje, smije li agent sam pokretati kampanje), učinak po kanalu (potrošnja, upiti, uplate, prihod po eurou) i sve kampanje sa statusom, stropom, potrošnjom, rezultatima, smještajem landing stranice, zahtjevima i komentarima vlasnika.',
    inputSchema: prazno,
    run: async (_a, ctx, env) => pregledKampanja(env, ctx.tenantId),
  },
  {
    name: 'predlozi_promjenu_kampanje',
    description: 'Traži pauzu, nastavak ili kraj kampanje koja radi, uz razlog s brojkama. Ako vlasnik dopušta samostalno vođenje, ploča to izvede u idućem ciklusu; inače čeka vlasnika. Strop kampanje i budžet ne možeš povećati: novac prebaciš tako da pauziraš slabiju kampanju i predložiš novu.',
    inputSchema: s({ id: str, radnja: { type: 'string', enum: ['pauziraj', 'nastavi', 'zavrsi'] }, razlog: str }, ['id', 'radnja', 'razlog']),
    run: async (a, ctx, env) => {
      const r = await zatraziPromjenu(env, ctx.tenantId, a.id, a.radnja, a.razlog);
      await nadzor(env, ctx, 'predlozi_promjenu_kampanje', 'kampanje', a.id, { radnja: a.radnja });
      return r;
    },
  },
  {
    name: 'predlozi_kampanju',
    description: `Nova kampanja na zadanom kanalu (${KANALI.join(', ')}). Strop kampanje (najviše ${MAX_STROP} €) biraš ti, ali zbroj stropova kampanja koje počinju u istom mjesecu ne smije prijeći mjesečni budžet koji je odredio vlasnik (provjerava ploča; vidi budzet u dohvati_kampanje). Ako vlasnik dopušta samostalno vođenje, kampanja je odmah odobrena i ploča je sama pokreće (samo kanal meta); inače čeka vlasnika. Kanale osim mete ploča ne pokreće: vlasnik ih pokreće ručno prema tvom opisu i upisuje brojke. Tekst i naslov su onakvi kako idu u oglas. Slika: kljuc fotografije iz knjižnice (dohvati_knjiznicu). Pojačanje vlastite objave: objava_kanal (instagram ili facebook) i objava_id iz dohvati_mreze (objava: 1); tada slika i tekst dolaze iz objave. Landing: zadaj agentu web zadatak s ovim kampanja_id, ili navedi postojeću landing_url. Postavke po kanalu (postavke): Google traži kljucne_rijeci (1–20; "fraza" ili [točno]), negativne, naslovi (3–15, svaki najviše 30 znakova), opisi (2–4, najviše 90 znakova), cpc_max u €; ChatGPT oglasi traže slika_kljuc, naslov 3–50 i tekst do 100 znakova, kontekst (1–5 fraza o čemu razgovor treba biti), publika.cijela_hrvatska; Pinterest traži slika_kljuc i publika.cijela_hrvatska, a kljucne_rijeci su neobavezne. Kanali bez upisanih pristupa ostaju ručni (vidi povezani u dohvati_kampanje).`,
    inputSchema: s({
      kanal: { type: 'string', enum: KANALI }, objava_kanal: { type: 'string', enum: ['instagram', 'facebook'] }, objava_id: str,
      naziv: str, tekst: str, naslov: str, cilj: { type: 'string', enum: ['posjet', 'poruke'] }, usluga: { type: 'string', enum: ['igraonica', 'sivanje', 'ostalo'] },
      strop: { type: 'number' }, od: str, do: str, razlog: str, slika_kljuc: str, landing_url: str,
      publika: s({ cijela_hrvatska: { type: 'boolean' }, radijus_km: { type: 'integer' }, dob_od: { type: 'integer' }, dob_do: { type: 'integer' } }),
      postavke: s({
        kljucne_rijeci: { type: 'array', items: str }, negativne: { type: 'array', items: str }, naslovi: { type: 'array', items: str }, opisi: { type: 'array', items: str },
        kontekst: { type: 'array', items: str }, cpc_max: { type: 'number' },
      }),
    }, ['naziv', 'tekst', 'cilj', 'strop', 'od', 'do', 'razlog']),
    run: async (a, ctx, env) => {
      const r = await predloziKampanju(env, ctx.tenantId, a, ctx.agent);
      await nadzor(env, ctx, 'predlozi_kampanju', 'kampanje', r.id, { naziv: a.naziv, strop: a.strop });
      return r;
    },
  },
  {
    name: 'dohvati_stranice_nabave',
    description: 'Stranice dobavljača koje vlasnik prati: id, naziv, adresa, prati li nove tkanine i/ili popuste, kad je zadnji put provjereno i sažetak onoga što je tada viđeno (osnovica za usporedbu). Popis određuje vlasnik; agent ga ne mijenja.',
    inputSchema: prazno,
    run: async (_a, ctx, env) => ({ stranice: await stranicePrema(env, ctx.tenantId) }),
  },
  {
    name: 'zabiljezi_provjeru_stranice',
    description: 'Rezultat dnevne provjere JEDNE stranice iz popisa. sazetak = kratak popis proizvoda koje vidiš s cijenama (sutra služi za usporedbu; obavezan). novosti = samo ono što je stvarno novo ili na popustu u odnosu na zadnji sazetak: vrsta nova | popust | nestasica | ostalo, naslov, detalj, cijena (sada, €), stara_cijena (€, za popust), vrijedi_do (YYYY-MM-DD), url proizvoda (ista domena). Prva provjera stranice samo postavlja osnovicu: nove tkanine se tada ne bilježe, popusti da. Ako stranicu nisi mogao pročitati, pošalji greska umjesto sazetka. Ne izmišljaj cijene.',
    inputSchema: s({
      stranica_id: str, sazetak: str, greska: str,
      novosti: { type: 'array', maxItems: 15, items: s({ vrsta: { type: 'string', enum: ['nova', 'popust', 'nestasica', 'ostalo'] }, naslov: str, detalj: str, cijena: { type: 'number' }, stara_cijena: { type: 'number' }, vrijedi_do: str, url: str }, ['vrsta', 'naslov']) },
    }, ['stranica_id']),
    run: async (a, ctx, env) => {
      const r = await zabiljeziProvjeru(env, ctx.tenantId, a);
      await nadzor(env, ctx, 'zabiljezi_provjeru_stranice', 'nabava_stranice', a.stranica_id, { novosti: r.zabiljezeno, greska: a.greska ? 1 : 0 });
      return r;
    },
  },
  {
    name: 'dohvati_upite_za_odgovor',
    description: 'Upiti koji čekaju naš odgovor i nemaju nacrt (bez imena i kontakata).',
    inputSchema: prazno,
    run: async (_a, ctx, env) => upitiZaNacrt(env, ctx.tenantId),
  },
  {
    name: 'predlozi_odgovor',
    description: 'Nacrt odgovora na upit. Ništa se ne šalje: vlasnik ga pregleda, po potrebi promijeni i pošalje.',
    inputSchema: s({ upit_id: str, tekst: str }, ['upit_id', 'tekst']),
    run: async (a, ctx, env) => {
      await spremiNacrt(env, ctx.tenantId, a.upit_id, a.tekst);
      await nadzor(env, ctx, 'predlozi_odgovor', 'upiti', a.upit_id, { znakova: a.tekst.length });
      return { ok: true };
    },
  },
];
