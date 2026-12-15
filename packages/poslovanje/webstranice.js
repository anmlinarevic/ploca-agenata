/* Više web stranica: Search Console (sažetak), GA4 (posjeti i upiti po izvoru) i PageSpeed. Sve samo čitanje. */
import { pristupniToken, procitajKljuc } from './gsc.js';
import { webZa } from './github.js';

const sada = () => new Date().toISOString();
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
const parse = (s) => { try { return s == null ? null : JSON.parse(s); } catch { return null; } };
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DAN = 86400000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

export const ga4Podesen = (env) => !!env.GSC_KLJUC;

async function google(env, opseg, url, tijelo) {
  const token = await pristupniToken(procitajKljuc(env), env.GSC_TOKEN_URL || TOKEN_URL, fetch, Date.now(), opseg);
  const r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(tijelo) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Google ${r.status}: ${String(d.error?.message || '').slice(0, 200)}`);
  return d;
}

async function citajGsc(env, web) {
  const url = `${(env.GSC_API_URL || 'https://searchconsole.googleapis.com').replace(/\/$/, '')}/webmasters/v3/sites/${encodeURIComponent(web.gsc_svojstvo)}/searchAnalytics/query`;
  const raspon = { startDate: iso(Date.now() - 31 * DAN), endDate: iso(Date.now() - 3 * DAN) };
  const opseg = 'https://www.googleapis.com/auth/webmasters.readonly';
  const [z, upiti] = await Promise.all([
    google(env, opseg, url, { ...raspon }),
    google(env, opseg, url, { ...raspon, dimensions: ['query'], rowLimit: 10 }),
  ]);
  const red = z.rows?.[0] || {};
  return { ...raspon, klikovi: red.clicks || 0, pojavljivanja: red.impressions || 0, pozicija: red.position ? Math.round(red.position * 10) / 10 : null,
    upiti: (upiti.rows || []).map((r) => ({ upit: String(r.keys?.[0] || '').replace(/\S+@\S+/g, '…').slice(0, 100), klikovi: r.clicks, pojavljivanja: r.impressions })) };
}

async function citajGa4(env, web) {
  const url = `${(env.GA4_API || 'https://analyticsdata.googleapis.com').replace(/\/$/, '')}/v1beta/properties/${encodeURIComponent(web.ga4_svojstvo)}:runReport`;
  const opseg = 'https://www.googleapis.com/auth/analytics.readonly';
  const upit = (dimenzija) => google(env, opseg, url, { dateRanges: [{ startDate: '28daysAgo', endDate: 'yesterday' }], dimensions: [{ name: dimenzija }], metrics: [{ name: 'sessions' }, { name: 'keyEvents' }], limit: 15, orderBys: [{ metric: { metricName: 'sessions' }, desc: true }] });
  const [izvori, stranice] = await Promise.all([upit('sessionSourceMedium'), upit('pagePath')]);
  const redovi = (d) => (d.rows || []).map((r) => ({ naziv: r.dimensionValues?.[0]?.value, posjeti: +r.metricValues?.[0]?.value || 0, upiti: +r.metricValues?.[1]?.value || 0 }));
  return { izvori: redovi(izvori), stranice: redovi(stranice), posjeti: redovi(izvori).reduce((s, r) => s + r.posjeti, 0), napomena: 'Samo posjeti s prihvaćenom analitikom.' };
}

async function citajBrzinu(env, web) {
  const u = new URL(env.PSI_API || 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed');
  u.searchParams.set('url', `https://${web.domena}/`);
  u.searchParams.set('strategy', 'mobile');
  u.searchParams.set('category', 'performance');
  if (env.PSI_KLJUC) u.searchParams.set('key', env.PSI_KLJUC);
  const r = await fetch(u);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`PageSpeed ${r.status}: ${String(d.error?.message || '').slice(0, 200)}`);
  const lh = d.lighthouseResult || {};
  const a = (k) => lh.audits?.[k]?.displayValue ?? null;
  return { ocjena: lh.categories?.performance?.score != null ? Math.round(lh.categories.performance.score * 100) : null, lcp: a('largest-contentful-paint'), cls: a('cumulative-layout-shift'), tbt: a('total-blocking-time') };
}

const VRSTE = {
  gsc: { citaj: citajGsc, treba: (w, env) => w.gsc_svojstvo && env.GSC_KLJUC, svakih: DAN - 3600000 },
  ga4: { citaj: citajGa4, treba: (w, env) => w.ga4_svojstvo && env.GSC_KLJUC, svakih: DAN - 3600000 },
  brzina: { citaj: citajBrzinu, treba: (w) => !!w.domena, svakih: 7 * DAN },
};

/** Osvježi ono što je zastarjelo (najviše `najvise` čitanja po pozivu). Vraća broj čitanja. */
export async function osvjeziWebove(env, tenant, { najvise = 3, prisilno = false } = {}) {
  await webZa(env, tenant).catch(() => null);
  const webovi = await all(env, `SELECT * FROM webovi WHERE tenant_id = ? AND aktivno = 1`, tenant);
  const stare = new Map((await all(env, `SELECT web_id, vrsta, azurirano FROM web_mjere WHERE tenant_id = ?`, tenant)).map((r) => [`${r.web_id}/${r.vrsta}`, Date.parse(r.azurirano)]));
  let n = 0;
  for (const w of webovi) {
    for (const [vrsta, v] of Object.entries(VRSTE)) {
      if (n >= najvise || !v.treba(w, env)) continue;
      if (!prisilno && Date.now() - (stare.get(`${w.id}/${vrsta}`) || 0) < v.svakih) continue;
      n++;
      let podaci = null, greska = null;
      try { podaci = await v.citaj(env, w); } catch (e) { greska = String(e.message || e).slice(0, 300); }
      await env.DB.prepare(`INSERT INTO web_mjere (tenant_id, web_id, vrsta, podaci_json, greska, azurirano) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (tenant_id, web_id, vrsta) DO UPDATE SET podaci_json = COALESCE(excluded.podaci_json, podaci_json), greska = excluded.greska, azurirano = excluded.azurirano`)
        .bind(tenant, w.id, vrsta, podaci ? JSON.stringify(podaci) : null, greska, sada()).run();
    }
  }
  return n;
}

/** Sve stranice s mjerama i pull requestovima (i za agente). */
export async function pregledWebova(env, tenant) {
  await webZa(env, tenant).catch(() => null);
  const [webovi, mjere, prs] = await Promise.all([
    all(env, `SELECT * FROM webovi WHERE tenant_id = ? ORDER BY id = 'glavna' DESC, id`, tenant),
    all(env, `SELECT * FROM web_mjere WHERE tenant_id = ?`, tenant),
    all(env, `SELECT web_id, broj, naslov, grana, status, url, pregled_url, kampanja_id, agent, opis, komentar, vraceno, datoteke_json, kreirano FROM pull_requesti WHERE tenant_id = ? ORDER BY kreirano DESC LIMIT 40`, tenant),
  ]);
  return {
    webovi: webovi.map(({ tenant_id, ...w }) => ({
      ...w,
      mjere: Object.fromEntries(mjere.filter((m) => m.web_id === w.id).map((m) => [m.vrsta, { ...parse(m.podaci_json), greska: m.greska, azurirano: m.azurirano }])),
      prs: prs.filter((p) => p.web_id === w.id).map((p) => ({ ...p, datoteke: parse(p.datoteke_json), datoteke_json: undefined })),
    })),
  };
}

export async function spremiWeb(env, tenant, d) {
  const domena = String(d.domena || '').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domena)) throw new Error('Domena nije ispravna');
  if (d.repo && !/^[\w.-]+\/[\w.-]+$/.test(d.repo)) throw new Error('Repozitorij: vlasnik/naziv');
  if (d.ga4_svojstvo && !/^\d{6,15}$/.test(d.ga4_svojstvo)) throw new Error('GA4 id svojstva je broj');
  // Ista domena je ista stranica (i „glavna”, koju upiše ploča sama), a prazna polja ne brišu upisano.
  const stara = await one(env, `SELECT * FROM webovi WHERE tenant_id = ? AND (id = ? OR domena = ?) ORDER BY id = ? DESC LIMIT 1`, tenant, String(d.id || ''), domena, String(d.id || ''));
  const id = stara?.id || domena.replace(/[^a-z0-9-]/g, '-').slice(0, 40);
  await env.DB.prepare(`INSERT INTO webovi (tenant_id, id, naziv, domena, gsc_svojstvo, ga4_svojstvo, repo, grana, aktivno) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (tenant_id, id) DO UPDATE SET naziv = excluded.naziv, domena = excluded.domena, gsc_svojstvo = excluded.gsc_svojstvo, ga4_svojstvo = excluded.ga4_svojstvo, repo = excluded.repo, aktivno = excluded.aktivno`)
    .bind(tenant, id, String(d.naziv || stara?.naziv || domena).slice(0, 80), domena, d.gsc_svojstvo || stara?.gsc_svojstvo || null, d.ga4_svojstvo || stara?.ga4_svojstvo || null,
      d.repo || stara?.repo || null, d.grana || stara?.grana || 'main', d.aktivno === false ? 0 : 1).run();
  return { id, novo: !stara };
}
