/* Nabava: stranice dobavljača koje agent dnevno provjerava (nove tkanine, popusti) i što je našao.
 * Vlasnik određuje koje stranice se prate. Agent upisuje samo nalaze (ne može mijenjati popis ni brisati). Bez osobnih podataka. */

const sada = () => new Date().toISOString();
const novi = () => crypto.randomUUID().replaceAll('-', '').slice(0, 10);
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();

import { cekajuciRacuni } from './racun-nabave.js';

export class GreskaNabave extends Error {}
export const MAX_STRANICA = 12;
export const VRSTE = ['nova', 'popust', 'nestasica', 'ostalo'];

/** Adresa stranice: https, s imenom domene (ne IP), bez prijave u adresi. */
export function adresaStranice(v) {
  let u;
  try { u = new URL(String(v || '').trim()); } catch { throw new GreskaNabave('Adresa nije ispravna. Počni s https://'); }
  if (u.protocol !== 'https:') throw new GreskaNabave('Adresa mora počinjati s https://');
  if (u.username || u.password) throw new GreskaNabave('Adresa ne smije sadržavati prijavu');
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname) || /^\d+(\.\d+){3}$/.test(u.hostname)) throw new GreskaNabave('Adresa mora imati naziv domene');
  u.hash = '';
  const s = u.toString();
  if (s.length > 300) throw new GreskaNabave('Adresa je preduga');
  return s;
}

const istaDomena = (a, b) => {
  const ha = new URL(a).hostname.replace(/^www\./, ''), hb = new URL(b).hostname.replace(/^www\./, '');
  return ha === hb || hb.endsWith(`.${ha}`) || ha.endsWith(`.${hb}`);
};

export async function pregledNabave(env, tenant) {
  const granica = new Date(Date.now() - 45 * 86400000).toISOString();
  const [stranice, novosti, upisi] = await Promise.all([
    all(env, `SELECT id, naziv, url, nove, popusti, zadnja_provjera, zadnja_greska, (zadnji_sazetak IS NOT NULL) AS osnovica FROM nabava_stranice WHERE tenant_id = ? ORDER BY kreirano`, tenant),
    all(env, `SELECT n.id, n.stranica_id, s.naziv AS stranica, n.vrsta, n.naslov, n.detalj, n.cijena, n.stara_cijena, n.vrijedi_do, n.url, n.kad, n.stanje
      FROM nabava_novosti n LEFT JOIN nabava_stranice s ON s.tenant_id = n.tenant_id AND s.id = n.stranica_id
      WHERE n.tenant_id = ? AND n.stanje <> 'odbaceno' AND n.kad >= ? ORDER BY n.kad DESC LIMIT 40`, tenant, granica),
    all(env, `SELECT k.vrsta, k.kolicina, k.kad, k.napomena, k.artikl_id, a.naziv, a.jedinica FROM skladiste_kretanja k LEFT JOIN artikli a ON a.tenant_id = k.tenant_id AND a.id = k.artikl_id
      WHERE k.tenant_id = ? ORDER BY k.kad DESC LIMIT 6`, tenant),
  ]);
  const zadnja = stranice.map((s) => s.zadnja_provjera).filter(Boolean).sort().pop() || null;
  const racuni = await cekajuciRacuni(env, tenant);
  return { racuni, stranice: stranice.map((s) => ({ ...s, nove: !!s.nove, popusti: !!s.popusti, osnovica: !!s.osnovica })), novosti, zadnji_upisi: upisi, zadnja_provjera: zadnja };
}

export async function dodajStranicu(env, tenant, d) {
  const url = adresaStranice(d.url);
  const { n } = await one(env, `SELECT COUNT(*) AS n FROM nabava_stranice WHERE tenant_id = ?`, tenant);
  if (n >= MAX_STRANICA) throw new GreskaNabave(`Najviše ${MAX_STRANICA} stranica`);
  if (await one(env, `SELECT 1 AS x FROM nabava_stranice WHERE tenant_id = ? AND url = ?`, tenant, url)) throw new GreskaNabave('Tu stranicu već pratim');
  const naziv = String(d.naziv || '').trim().slice(0, 80) || new URL(url).hostname.replace(/^www\./, '');
  const nove = d.nove === false ? 0 : 1, popusti = d.popusti === false ? 0 : 1;
  if (!nove && !popusti) throw new GreskaNabave('Odaberi barem nove tkanine ili popuste');
  const id = novi();
  await env.DB.prepare(`INSERT INTO nabava_stranice (tenant_id, id, naziv, url, nove, popusti, kreirano) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(tenant, id, naziv, url, nove, popusti, sada()).run();
  return { id, naziv, url };
}

export async function ukloniStranicu(env, tenant, id) {
  const s = await one(env, `SELECT naziv FROM nabava_stranice WHERE tenant_id = ? AND id = ?`, tenant, id);
  if (!s) throw new GreskaNabave('Stranica ne postoji');
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM nabava_novosti WHERE tenant_id = ? AND stranica_id = ?`).bind(tenant, id),
    env.DB.prepare(`DELETE FROM nabava_stranice WHERE tenant_id = ? AND id = ?`).bind(tenant, id),
  ]);
  return { naziv: s.naziv };
}

export async function stanjeNovosti(env, tenant, id, stanje) {
  if (!['novo', 'vidjeno', 'odbaceno'].includes(stanje)) throw new GreskaNabave('stanje: novo, vidjeno ili odbaceno');
  const r = await env.DB.prepare(`UPDATE nabava_novosti SET stanje = ? WHERE tenant_id = ? AND id = ?`).bind(stanje, tenant, id).run();
  if (!r.meta.changes) throw new GreskaNabave('Novost ne postoji');
  return { ok: true };
}

/** Za agenta: stranice koje treba provjeriti i što je zadnji put vidio (osnovica za usporedbu). */
export async function stranicePrema(env, tenant) {
  const r = await all(env, `SELECT id, naziv, url, nove, popusti, zadnja_provjera, zadnji_sazetak FROM nabava_stranice WHERE tenant_id = ? ORDER BY COALESCE(zadnja_provjera, '') LIMIT ?`, tenant, MAX_STRANICA);
  return r.map((s) => ({ ...s, nove: !!s.nove, popusti: !!s.popusti, prva_provjera: s.zadnji_sazetak == null }));
}

const broj = (v, ime) => {
  if (v == null || v === '') return null;
  const x = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(x) || x < 0 || x > 100000) throw new GreskaNabave(`${ime}: broj između 0 i 100000`);
  return Math.round(x * 100) / 100;
};

const sazmi = async (s) => {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...b.slice(0, 8)].map((x) => x.toString(16).padStart(2, '0')).join('');
};

/** Agent javlja rezultat provjere jedne stranice. Prva provjera samo postavlja osnovicu (sve na stranici bi inače bilo „novo”). */
export async function zabiljeziProvjeru(env, tenant, d) {
  const s = await one(env, `SELECT * FROM nabava_stranice WHERE tenant_id = ? AND id = ?`, tenant, String(d.stranica_id || ''));
  if (!s) throw new GreskaNabave('Stranica ne postoji u popisu koji prati vlasnik');
  const greska = d.greska ? String(d.greska).slice(0, 300) : null;
  if (greska) {
    await env.DB.prepare(`UPDATE nabava_stranice SET zadnja_provjera = ?, zadnja_greska = ? WHERE tenant_id = ? AND id = ?`).bind(sada(), greska, tenant, s.id).run();
    return { zabiljezeno: 0, greska };
  }
  const sazetak = String(d.sazetak || '').trim();
  if (sazetak.length < 10 || sazetak.length > 4000) throw new GreskaNabave('sazetak: 10 do 4000 znakova (popis proizvoda koje vidiš s cijenama, za usporedbu sutra)');
  const osnovica = s.zadnji_sazetak == null;
  const ulaz = Array.isArray(d.novosti) ? d.novosti.slice(0, 15) : [];
  const upisi = [];
  let preskoceno = 0;
  for (const x of ulaz) {
    const vrsta = String(x.vrsta || '');
    if (!VRSTE.includes(vrsta)) throw new GreskaNabave(`vrsta: ${VRSTE.join(', ')}`);
    if ((vrsta === 'nova' && !s.nove) || (vrsta === 'popust' && !s.popusti) || (osnovica && vrsta === 'nova')) { preskoceno++; continue; }
    const naslov = String(x.naslov || '').trim();
    if (naslov.length < 3 || naslov.length > 120) throw new GreskaNabave('naslov: 3 do 120 znakova');
    let url = null;
    if (x.url) {
      try { url = adresaStranice(x.url); } catch { throw new GreskaNabave('url proizvoda mora biti https adresa'); }
      if (!istaDomena(s.url, url)) throw new GreskaNabave('url proizvoda mora biti na istoj domeni kao praćena stranica');
    }
    if (x.vrijedi_do && !/^\d{4}-\d{2}-\d{2}$/.test(String(x.vrijedi_do))) throw new GreskaNabave('vrijedi_do: YYYY-MM-DD');
    const cijena = broj(x.cijena, 'cijena'), stara = broj(x.stara_cijena, 'stara_cijena');
    if (vrsta === 'popust' && (cijena == null || stara == null || cijena >= stara)) throw new GreskaNabave('popust traži cijena (sada) i stara_cijena, i cijena mora biti manja');
    upisi.push({ vrsta, naslov, detalj: x.detalj ? String(x.detalj).slice(0, 400) : null, cijena, stara, do: x.vrijedi_do || null, url,
      kljuc: await sazmi(`${s.id}|${vrsta}|${naslov.toLowerCase()}|${cijena ?? ''}`) });
  }
  const naredbe = upisi.map((u) => env.DB.prepare(`INSERT OR IGNORE INTO nabava_novosti (tenant_id, id, stranica_id, vrsta, naslov, detalj, cijena, stara_cijena, vrijedi_do, url, kad, kljuc)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(tenant, novi(), s.id, u.vrsta, u.naslov, u.detalj, u.cijena, u.stara, u.do, u.url, sada(), u.kljuc));
  naredbe.push(env.DB.prepare(`UPDATE nabava_stranice SET zadnja_provjera = ?, zadnji_sazetak = ?, zadnja_greska = NULL WHERE tenant_id = ? AND id = ?`).bind(sada(), sazetak, tenant, s.id));
  const rez = await env.DB.batch(naredbe);
  const nove = rez.slice(0, upisi.length).reduce((z, r) => z + (r.meta.changes || 0), 0);
  return { zabiljezeno: nove, vec_poznato: upisi.length - nove, preskoceno, osnovica };
}
