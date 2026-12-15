/* Izvještaji vođeni zaključcima: dva zadnja tjedna i dva zadnja mjeseca koje je napisao koordinator, te popis konkurenata.
 * Ne prikazuju se izvještaji pojedinih agenata ni njihova imena. */
const sada = () => new Date().toISOString();
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
const parse = (s) => { try { return s == null ? null : JSON.parse(s); } catch { return null; } };

const NASLOV = { tjedni: 'Tjedni pregled', mjesecni: 'Mjesečni pregled' };
export const VRSTE = Object.keys(NASLOV);

/** Zadnja dva pregleda zadane vrste, najnoviji prvi. Naslov je „Tjedni pregled GGGG-MM-DD” ili „Mjesečni pregled GGGG-MM”. */
export async function zadnjiPregledi(env, tenant, vrsta, n = 2) {
  if (!NASLOV[vrsta]) throw new Error('Nepoznata vrsta pregleda');
  const red = await all(env, `SELECT id, kad, naslov, tijelo FROM izvjestaji WHERE tenant_id = ? AND agent = 'koordinator' AND naslov LIKE ? ORDER BY kad DESC LIMIT ?`, tenant, `${NASLOV[vrsta]}%`, n);
  return red.map((x) => ({ id: x.id, kad: x.kad, naslov: x.naslov, oznaka: (/(\d{4}-\d{2}(?:-\d{2})?)/.exec(x.naslov) || [])[1] || x.kad.slice(0, 10), tijelo: x.tijelo }));
}

const URL_RE = /^https?:\/\/[^\s]{3,300}$/i;
const adresa = (v) => {
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (/^[a-z][a-z0-9+.-]*:(?!\d|\/\/)/i.test(s) || /^(?!https?:)[a-z][a-z0-9+.-]*:\/\//i.test(s)) throw new Error('Adresa mora početi s http ili https');
  const u = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  if (!URL_RE.test(u)) throw new Error('Adresa nije ispravna');
  return u;
};

export async function pregledKonkurencije(env, tenant) {
  const red = await all(env, `SELECT * FROM konkurenti WHERE tenant_id = ? AND mi = 0 ORDER BY red, naziv`, tenant);
  const k = (x) => ({ id: x.id, naziv: x.naziv, sto: x.proizvod || x.vrsta || null, cijena: x.cijena_tekst || null, novo: x.novo || null, opis: x.opis || null,
    ponovno: !!x.ponovno, web: x.web || x.izvor || null, cjenik: x.cjenik_url || null, profil: x.profil_url || null, stavke: parse(x.stavke_json) || [], provjereno: x.provjereno || null });
  const po = (s) => red.filter((x) => x.stanje === s).map(k);
  return { prijedlozi: po('prijedlog'), prate: po('prati'), ne: po('ne') };
}

/** Vlasnik potvrđuje ili odbija konkurenta. */
export async function postaviStanje(env, tenant, id, stanje) {
  if (!['prati', 'ne'].includes(stanje)) throw new Error('Stanje mora biti prati ili ne');
  const x = await one(env, `SELECT id, mi, stanje FROM konkurenti WHERE tenant_id = ? AND id = ?`, tenant, id);
  if (!x || x.mi) throw new Error('Konkurent ne postoji');
  await env.DB.prepare(`UPDATE konkurenti SET stanje = ?, ponovno = 0 WHERE tenant_id = ? AND id = ?`).bind(stanje, tenant, id).run();
  return { id, prije: x.stanje, stanje };
}

/** Vlasnik sam dodaje konkurenta; agent ga odmah počinje pratiti. */
export async function dodajKonkurenta(env, tenant, b) {
  const naziv = String(b?.naziv ?? '').trim();
  if (!naziv || naziv.length > 120) throw new Error('Upiši naziv (najviše 120 znakova)');
  const sto = String(b?.sto ?? '').trim().slice(0, 200) || null;
  const web = adresa(b?.web), cjenik = adresa(b?.cjenik);
  if (!web && !cjenik) throw new Error('Upiši web ili profil konkurenta');
  const id = `k-${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
  const red = await one(env, `SELECT COALESCE(MAX(red), 0) + 1 AS n FROM konkurenti WHERE tenant_id = ?`, tenant);
  await env.DB.prepare(`INSERT INTO konkurenti (id, tenant_id, naziv, mi, red, izvor, proizvod, web, cjenik_url, stanje, novo, provjereno) VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, 'prati', 'Dodao vlasnik, čeka prvu provjeru', ?)`)
    .bind(id, tenant, naziv, red.n, web || cjenik, sto, web, cjenik, sada().slice(0, 10)).run();
  return { id };
}
