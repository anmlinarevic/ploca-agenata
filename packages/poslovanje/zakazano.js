/* Zakazano (što će se dogoditi kasnije) i Propisi i obveze (rokovi obrta). Sve su pravila, bez AI-ja. */

const VRSTE = ['zadatak', 'podsjetnik', 'kampanja_start', 'kampanja_kraj'];
import { PRAG_PAUSALA_EUR, pregledPausala } from './pausal.js';
export { PRAG_PAUSALA_EUR };
const sada = () => new Date().toISOString();
const novi = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12);
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();

export async function zakazi(env, tenant, { agent = null, vrsta, kad, opis, veza_tip = null, veza_id = null }, kreirao) {
  if (!VRSTE.includes(vrsta)) throw new Error(`vrsta: ${VRSTE.join(', ')}`);
  const t = Date.parse(kad);
  if (Number.isNaN(t)) throw new Error('kad: ISO vrijeme, npr. 2026-12-20T08:00:00Z');
  if (t < Date.now() - 60000) throw new Error('Vrijeme je u prošlosti; radi odmah.');
  if (t > Date.now() + 400 * 86400000) throw new Error('Najviše godinu dana unaprijed');
  const o = String(opis || '').trim();
  if (o.length < 5 || o.length > 2000) throw new Error('opis: 5 do 2000 znakova');
  if (vrsta === 'zadatak' && !agent) throw new Error('Za zadatak navedi agenta');
  const { n } = await one(env, `SELECT COUNT(*) AS n FROM zakazano WHERE tenant_id = ? AND status = 'zakazano'`, tenant);
  if (n >= 100) throw new Error('Previše zakazanih stavki (100)');
  const id = novi();
  await env.DB.prepare(`INSERT INTO zakazano (tenant_id, id, agent, vrsta, kad, opis, veza_tip, veza_id, kreirao, kreirano) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(tenant, id, agent, vrsta, new Date(t).toISOString(), o, veza_tip, veza_id, kreirao, sada()).run();
  return { id };
}

export async function otkaziZakazano(env, tenant, id) {
  const r = await env.DB.prepare(`UPDATE zakazano SET status = 'otkazano', zavrseno = ? WHERE tenant_id = ? AND id = ? AND status = 'zakazano'`).bind(sada(), tenant, id).run();
  if (!r.meta.changes) throw new Error('Stavka ne postoji ili je već izvršena');
}

/** Preuzima dospjele stavke (označi ih izvršenima prije rada, da se ne pokrenu dvaput). */
export async function preuzmiDospjele(env, vrsta, sad = new Date()) {
  const redovi = await all(env, `SELECT * FROM zakazano WHERE status = 'zakazano' AND vrsta = ? AND kad <= ? ORDER BY kad LIMIT 20`, vrsta, sad.toISOString());
  const uzete = [];
  for (const r of redovi) {
    const u = await env.DB.prepare(`UPDATE zakazano SET status = 'izvrseno', zavrseno = ? WHERE tenant_id = ? AND id = ? AND status = 'zakazano'`)
      .bind(sada(), r.tenant_id, r.id).run();
    if (u.meta.changes) uzete.push(r);
  }
  return uzete;
}
export const oznaciGresku = (env, tenant, id, greska) =>
  env.DB.prepare(`UPDATE zakazano SET status = 'greska', greska = ? WHERE tenant_id = ? AND id = ?`).bind(String(greska).slice(0, 300), tenant, id).run();

/* ---- Propisi i obveze ---- */

export const ZADANE_OBVEZE = [
  { id: 'doprinosi', naziv: 'Doprinosi za obrtnika', opis: 'Mjesečni doprinosi za prethodni mjesec.', ponavljanje: 'mjesecno', dan: 15, izvor_url: 'https://porezna-uprava.gov.hr' },
  { id: 'pausalni-porez', naziv: 'Predujam paušalnog poreza', opis: 'Tromjesečni predujam, do kraja tromjesečja.', ponavljanje: 'kvartalno', mjesec: 3, dan: 31, izvor_url: 'https://porezna-uprava.gov.hr' },
  { id: 'po-sd', naziv: 'Obrazac PO-SD', opis: 'Izvješće o paušalnom dohotku za prošlu godinu (ePorezna). Prema Nar. nov. 142/26 rok je kraj siječnja (za 2026. do 31. 1. 2027.); do tada je bio 15. siječnja.', ponavljanje: 'godisnje', mjesec: 1, dan: 31, izvor_url: 'https://porezna-uprava.gov.hr' },
  { id: 'doprinosi-2027', naziv: 'Nova osnovica doprinosa za 2027.', opis: 'Porezna uprava je objavljuje krajem godine. Od 2027. ovisi o primicima iz 2026.: koeficijent 0,4 do 40.000 €, 0,45 do 50.000 €, 0,5 do 60.000 €.', ponavljanje: 'jednom', datum: '2026-12-31', izvor_url: 'https://porezna-uprava.gov.hr/hr/obrtnici-pausalisti/4564' },
  { id: 'prag', naziv: 'Provjera praga za paušal i PDV', opis: `Primici u godini prema pragu od ${PRAG_PAUSALA_EUR} €.`, ponavljanje: 'mjesecno', dan: 1, izvor_url: 'https://porezna-uprava.gov.hr' },
];

export async function osigurajObveze(env, tenant) {
  const { n } = await one(env, `SELECT COUNT(*) AS n FROM obveze WHERE tenant_id = ?`, tenant);
  if (n) return;
  await env.DB.batch(ZADANE_OBVEZE.map((o) => env.DB.prepare(
    `INSERT OR IGNORE INTO obveze (tenant_id, id, naziv, opis, ponavljanje, dan, mjesec, datum, izvor_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(tenant, o.id, o.naziv, o.opis, o.ponavljanje, o.dan ?? null, o.mjesec ?? null, o.datum ?? null, o.izvor_url ?? null)));
}

const zadnjiDan = (g, m) => new Date(Date.UTC(g, m, 0)).getUTCDate();
const datum = (g, m, d) => `${g}-${String(m).padStart(2, '0')}-${String(Math.min(d, zadnjiDan(g, m))).padStart(2, '0')}`;

/** Prvi rok na dan `od` ili poslije njega koji još nije označen obavljenim. Čista funkcija. */
export function sljedeciRok(o, od) {
  if (o.ponavljanje === 'jednom') return o.datum && o.datum !== o.zadnje_obavljeno ? o.datum : null;
  const [g, m] = od.split('-').map(Number);
  for (let i = 0; i < 26; i++) {
    const mj = ((m - 1 + i) % 12) + 1, god = g + Math.floor((m - 1 + i) / 12);
    if (o.ponavljanje === 'godisnje' && mj !== o.mjesec) continue;
    if (o.ponavljanje === 'kvartalno' && (mj - (o.mjesec || 3)) % 3 !== 0) continue;
    const d = datum(god, mj, o.dan || 1);
    if (d < od || (o.zadnje_obavljeno && d <= o.zadnje_obavljeno)) continue;
    return d;
  }
  return null;
}

export async function pregledObveza(env, tenant, danas) {
  await osigurajObveze(env, tenant);
  const redovi = await all(env, `SELECT * FROM obveze WHERE tenant_id = ? AND aktivno = 1`, tenant);
  const god = danas.slice(0, 4);
  const primici = await one(env, `SELECT COALESCE(SUM(uplate), 0) AS s, COUNT(*) AS n FROM izvodi_mjesecno WHERE tenant_id = ? AND substr(mjesec, 1, 4) = ?`, tenant, god);
  return {
    obveze: redovi.map(({ tenant_id, ...o }) => ({ ...o, rok: sljedeciRok(o, danas) }))
      .map((o) => ({ ...o, dana: o.rok ? Math.round((Date.parse(o.rok) - Date.parse(danas)) / 86400000) : null }))
      .sort((a, b) => (a.dana ?? 9999) - (b.dana ?? 9999)),
    prag: { iznos: PRAG_PAUSALA_EUR, primici: primici.s, mjeseci: primici.n, udio: Math.round((primici.s / PRAG_PAUSALA_EUR) * 1000) / 10 },
    pausal: await pregledPausala(env, tenant, danas),
  };
}

export async function urediObvezu(env, tenant, id, tijelo, danas) {
  const o = await one(env, `SELECT * FROM obveze WHERE tenant_id = ? AND id = ?`, tenant, id);
  if (!o) throw new Error('Obveza ne postoji');
  const n = {};
  if (tijelo.obavljeno) { const r = sljedeciRok(o, danas) ; if (r) n.zadnje_obavljeno = r; }
  if (tijelo.provjereno) n.provjereno = danas;
  if ('dan' in tijelo) { const d = +tijelo.dan; if (!(d >= 1 && d <= 31)) throw new Error('dan: 1 do 31'); n.dan = d; }
  if ('aktivno' in tijelo) n.aktivno = tijelo.aktivno ? 1 : 0;
  if (!Object.keys(n).length) throw new Error('Nema promjena');
  await env.DB.prepare(`UPDATE obveze SET ${Object.keys(n).map((k) => `${k} = ?`).join(', ')} WHERE tenant_id = ? AND id = ?`).bind(...Object.values(n), tenant, id).run();
  return n;
}

/** Sve što slijedi: zakazane stavke, odobrene objave s terminom i rokovi u idućih 45 dana. */
export async function pregledZakazanog(env, tenant, danas) {
  const [zak, objave, obv, zadnje] = await Promise.all([
    all(env, `SELECT id, agent, vrsta, kad, opis, veza_tip, veza_id, kreirao FROM zakazano WHERE tenant_id = ? AND status = 'zakazano' ORDER BY kad`, tenant),
    all(env, `SELECT id, kanal, naslov, termin FROM objave WHERE tenant_id = ? AND status = 'odobreno' AND termin IS NOT NULL ORDER BY termin`, tenant),
    pregledObveza(env, tenant, danas),
    all(env, `SELECT id, agent, vrsta, kad, opis, status, greska FROM zakazano WHERE tenant_id = ? AND status != 'zakazano' ORDER BY zavrseno DESC LIMIT 20`, tenant),
  ]);
  const lista = [
    ...zak,
    ...objave.map((o) => ({ id: `objava-${o.id}`, agent: 'ti', vrsta: 'objava', kad: o.termin, opis: `Objaviti na ${o.kanal}: ${o.naslov}`, veza_tip: 'objave', veza_id: o.id })),
    ...obv.obveze.filter((o) => o.rok && o.dana <= 45).map((o) => ({ id: `obveza-${o.id}`, agent: 'ti', vrsta: 'rok', kad: `${o.rok}T08:00:00.000Z`, opis: o.naziv, veza_tip: 'obveze', veza_id: o.id })),
  ].sort((a, b) => (a.kad < b.kad ? -1 : 1));
  return { zakazano: lista, povijest: zadnje };
}
