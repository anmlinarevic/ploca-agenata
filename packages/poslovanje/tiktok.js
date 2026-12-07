/* TikTok (samo čitanje) preko TikTokovog MCP poslužitelja za organske podatke (TikTok Social MCP, nad TikTok API for Business).
 * Ploča je sama MCP klijent: registrira se na TikTokovom poslužitelju prijave (dinamička registracija, javni klijent s PKCE), vlasnik
 * se jednom prijavi TikTok računom, a ploča svakih 6 sati čita račun (dnevne brojke za 60 dana) i objave (brojke od objave).
 * Traže se samo dozvole za čitanje i zovu se samo dva alata za čitanje; alati koji pišu (komentari, objave) se nikad ne zovu.
 * Tokeni su u bazi šifrirani (AES-GCM, ključ je tajna Workera TIKTOK_KLJUC) i nikad ne idu pregledniku ni u zapisnik. */
import { cistiOpis } from './meta.js';

export const MCP_URL = 'https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social';
/** Dozvole koje ploča traži: samo čitanje (bez comment.list.manage, video.publish, video.upload). */
export const DOZVOLE_CITANJA = ['user.info.basic', 'user.info.username', 'user.info.stats', 'user.info.profile', 'user.account.type', 'user.insights', 'video.list', 'video.insights'];
/** Jedini alati koje ploča smije zvati. */
const ALATI = ['account_user_get', 'account_user_post_list_get'];
const POLJA_RACUNA = ['username', 'display_name', 'followers_count', 'following_count', 'total_likes', 'videos_count', 'is_business_account',
  'video_views', 'unique_video_views', 'profile_views', 'likes', 'comments', 'shares', 'daily_new_followers', 'daily_lost_followers', 'daily_total_followers'];
const POLJA_OBJAVA = ['item_id', 'media_type', 'create_time', 'share_url', 'caption', 'video_duration', 'likes', 'comments', 'shares', 'favorites',
  'video_views', 'reach', 'total_time_watched', 'average_time_watched', 'full_video_watched_rate', 'new_followers', 'profile_views',
  'impression_sources', 'video_view_retention', 'audience_countries', 'audience_genders', 'audience_types'];
/** Dnevne brojke računa: polje u TikTokovom odgovoru → mjera u brojke_dan. */
const MJERE_DANA = [['video_views', 'pregledi'], ['followers_count', 'pratitelji'], ['profile_views', 'pregledi_profila'], ['likes', 'lajkovi'],
  ['comments', 'komentari'], ['shares', 'dijeljenja'], ['unique_video_views', 'gledatelji'], ['daily_new_followers', 'novi_pratitelji'],
  ['daily_lost_followers', 'izgubljeni_pratitelji']];
const OSVJEZI_MS = 6 * 3600000;
const PRIJAVA_MS = 15 * 60000;
const DAN = 86400000;
const POVIJEST_DANA = 60;             // TikTok daje dnevne brojke računa najviše 60 dana unatrag
const NAJVISE_STRANICA = 5;           // objave po 20 (100 najnovijih); svaki krug, jer TikTok brojke objava daje ukupno od objave
const PROTOKOL = '2025-06-18';

const mcpUrl = (env) => String(env.TIKTOK_MCP_URL || MCP_URL).replace(/\/$/, '');
const datumZg = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zagreb' }).format(d);
const broj = (v) => (v == null || v === '' || Number.isNaN(+v) ? null : Math.round(+v));
const dec = (v, n = 4) => (v == null || v === '' || Number.isNaN(+v) ? null : Math.round(+v * 10 ** n) / 10 ** n);
const parse = (s) => { try { return s == null ? null : JSON.parse(s); } catch { return null; } };

/** Greška koju vlasnik vidi na ploči. `prijava`: treba ponovno spojiti TikTok; `neovlasteno`: poslužitelj je odbio token. */
export class GreskaTiktoka extends Error {
  constructor(poruka, { prijava = false, neovlasteno = false } = {}) { super(poruka); this.prijava = prijava; this.neovlasteno = neovlasteno; }
}
const PONOVNO_SPOJI = 'Prijava na TikTok je istekla ili je opozvana. Na stranici Mreže, na tabu TikTok, klikni „Spoji TikTok”.';

// ---------------- šifriranje tokena ----------------
const b64 = (u8) => { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s); };
const izB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64u = (u8) => b64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const nasumicno = (n) => b64u(crypto.getRandomValues(new Uint8Array(n)));

async function kljuc(env) {
  if (!env.TIKTOK_KLJUC) throw new GreskaTiktoka('Ploča nema ključ za šifriranje TikTok tokena (tajna TIKTOK_KLJUC). Upute: docs/TIKTOK-SPAJANJE.md.');
  const sirovo = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(env.TIKTOK_KLJUC)));
  return crypto.subtle.importKey('raw', sirovo, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function sifriraj(env, tekst) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await kljuc(env), new TextEncoder().encode(tekst)));
  const sve = new Uint8Array(iv.length + c.length); sve.set(iv); sve.set(c, iv.length);
  return `v1:${b64(sve)}`;
}
export async function desifriraj(env, s) {
  if (typeof s !== 'string' || !s.startsWith('v1:')) throw new GreskaTiktoka('Spremljeni TikTok tokeni nisu čitljivi. Ponovno spoji TikTok.', { prijava: true });
  const u = izB64(s.slice(3));
  try {
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, await kljuc(env), u.slice(12)));
  } catch {
    throw new GreskaTiktoka('TikTok tokeni se ne mogu dešifrirati (promijenjen TIKTOK_KLJUC?). Ponovno spoji TikTok.', { prijava: true });
  }
}

// ---------------- poslužitelj prijave ----------------
async function jsonIli(odg) { const t = await odg.text(); try { return JSON.parse(t); } catch { return { _tekst: t.slice(0, 200) }; } }

/** Adrese poslužitelja prijave iz metapodataka MCP poslužitelja (RFC 9728, pa RFC 8414). */
async function metapodaci(env, fetchFn) {
  const res = new URL(mcpUrl(env));
  const o1 = await fetchFn(`${res.origin}/.well-known/oauth-protected-resource${res.pathname}`, { headers: { accept: 'application/json' } });
  const prm = o1.ok ? await jsonIli(o1) : null;
  const as = prm?.authorization_servers?.[0];
  if (!as) throw new GreskaTiktoka(`TikTokov MCP poslužitelj ne kaže gdje je prijava (HTTP ${o1.status}).`);
  const u = new URL(as);
  const o2 = await fetchFn(`${u.origin}/.well-known/oauth-authorization-server${u.pathname.replace(/\/$/, '')}`, { headers: { accept: 'application/json' } });
  const m = o2.ok ? await jsonIli(o2) : null;
  if (!m?.authorization_endpoint || !m?.token_endpoint || !m?.registration_endpoint)
    throw new GreskaTiktoka(`TikTokov poslužitelj prijave nema očekivane adrese (HTTP ${o2.status}).`);
  return m;
}

async function sha256b64u(tekst) { return b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tekst)))); }

/**
 * Početak prijave: po potrebi registrira ploču kao klijenta (jednom po adresi povratka), sprema stanje i PKCE verifikator
 * i vraća adresu TikTokove prijave na koju preglednik ide. `povratak`: https://<ploča>/api/tiktok/povratak.
 */
export async function zapocniPrijavu(env, tenant, { povratak, akter, fetchFn = fetch, sada = () => new Date() }) {
  const db = env.DB, sadIso = sada().toISOString();
  await kljuc(env);   // bez ključa nema spremanja tokena, pa ni prijave
  if (!/^https:\/\/[^/]+\/api\/tiktok\/povratak$/.test(povratak) && !/^http:\/\/localhost(:\d+)?\/api\/tiktok\/povratak$/.test(povratak))
    throw new GreskaTiktoka('Neispravna adresa povratka.');
  let v = await db.prepare(`SELECT * FROM tiktok_veze WHERE tenant_id = ?`).bind(tenant).first();
  if (!v?.client_id || v.redirect_uri !== povratak || !v.autorizacija_url || !v.token_url) {
    const m = await metapodaci(env, fetchFn);
    const odg = await fetchFn(m.registration_endpoint, {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ client_name: 'Poslovna ploča (samo čitanje)', redirect_uris: [povratak], grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'], token_endpoint_auth_method: 'none', scope: DOZVOLE_CITANJA.join(' ') }),
    });
    const r = await jsonIli(odg);
    if (!odg.ok || !r.client_id) throw new GreskaTiktoka(`TikTok nije registrirao ploču kao aplikaciju (HTTP ${odg.status}${r.error ? `: ${r.error}` : ''}).`);
    await db.prepare(`INSERT INTO tiktok_veze (tenant_id, client_id, redirect_uri, token_url, autorizacija_url, opoziv_url) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (tenant_id) DO UPDATE SET client_id = excluded.client_id, redirect_uri = excluded.redirect_uri, token_url = excluded.token_url,
      autorizacija_url = excluded.autorizacija_url, opoziv_url = excluded.opoziv_url`)
      .bind(tenant, String(r.client_id), povratak, m.token_endpoint, m.authorization_endpoint, m.revocation_endpoint || null).run();
    v = await db.prepare(`SELECT * FROM tiktok_veze WHERE tenant_id = ?`).bind(tenant).first();
  }
  const stanje = nasumicno(24), verifikator = nasumicno(32);
  await db.batch([
    db.prepare(`DELETE FROM tiktok_prijave WHERE kreirano < ?`).bind(new Date(Date.parse(sadIso) - PRIJAVA_MS).toISOString()),
    db.prepare(`INSERT INTO tiktok_prijave (stanje, tenant_id, akter, verifikator, kreirano) VALUES (?, ?, ?, ?, ?)`)
      .bind(stanje, tenant, String(akter), await sifriraj(env, verifikator), sadIso),
  ]);
  const u = new URL(v.autorizacija_url);
  for (const [k, x] of Object.entries({ response_type: 'code', client_id: v.client_id, redirect_uri: povratak, scope: DOZVOLE_CITANJA.join(' '),
    state: stanje, code_challenge: await sha256b64u(verifikator), code_challenge_method: 'S256', resource: mcpUrl(env) })) u.searchParams.set(k, x);
  return { url: u.toString() };
}

/** Odgovor poslužitelja tokena → zapis za bazu (šifrirani tokeni i vremena isteka). `stariObnova`: kad poslužitelj ne vrati novi. */
async function zapisTokena(env, r, sad, stariObnova = null) {
  const obnova = r.refresh_token || stariObnova;
  if (!r.access_token || !obnova) throw new GreskaTiktoka('TikTok nije vratio tokene.');
  const istek = (s) => (Number.isFinite(+s) && +s > 0 ? new Date(sad.getTime() + +s * 1000).toISOString() : null);
  return {
    tokeni: await sifriraj(env, JSON.stringify({ pristup: r.access_token, obnova })),
    pristup: r.access_token,
    pristupIstjece: istek(r.expires_in) || new Date(sad.getTime() + 3600000).toISOString(),
    obnovaIstjece: istek(r.refresh_expires_in ?? r.refresh_token_expires_in),
    dozvole: typeof r.scope === 'string' ? r.scope : Array.isArray(r.scope) ? r.scope.join(' ') : null,
  };
}

async function zoviToken(v, polja, fetchFn) {
  const odg = await fetchFn(v.token_url, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams(polja).toString(),
  });
  return { ok: odg.ok, status: odg.status, r: await jsonIli(odg) };
}

/**
 * Kraj prijave (povratak s TikToka): stanje vrijedi jednom i 15 minuta, samo za korisnika koji je prijavu pokrenuo.
 * `smijeZakupca(tenant)` kaže smije li prijavljeni korisnik spojiti tog zakupca. Vraća { tenant }.
 */
export async function zavrsiPrijavu(env, { stanje, kod, greskaTiktoka = null, akter, smijeZakupca, fetchFn = fetch, sada = () => new Date() }) {
  const db = env.DB, sad = sada();
  if (!stanje || typeof stanje !== 'string' || stanje.length > 100) throw new GreskaTiktoka('Prijava nema stanje. Pokušaj ponovno.');
  const p = await db.prepare(`SELECT * FROM tiktok_prijave WHERE stanje = ?`).bind(stanje).first();
  if (p) await db.prepare(`DELETE FROM tiktok_prijave WHERE stanje = ?`).bind(stanje).run();   // jednokratno
  if (!p || Date.parse(p.kreirano) < sad.getTime() - PRIJAVA_MS) throw new GreskaTiktoka('Prijava je istekla ili je već iskorištena. Klikni „Spoji TikTok” ponovno.');
  if (String(p.akter) !== String(akter) || !smijeZakupca(p.tenant_id)) throw new GreskaTiktoka('Prijavu je pokrenuo drugi korisnik ploče.');
  if (greskaTiktoka) throw new GreskaTiktoka(`TikTok nije dopustio pristup: ${String(greskaTiktoka).slice(0, 120)}.`);
  if (!kod || typeof kod !== 'string' || kod.length > 2000) throw new GreskaTiktoka('TikTok nije vratio kod prijave. Pokušaj ponovno.');
  const v = await db.prepare(`SELECT * FROM tiktok_veze WHERE tenant_id = ?`).bind(p.tenant_id).first();
  if (!v?.client_id || !v.token_url) throw new GreskaTiktoka('Ploča nije registrirana na TikToku. Klikni „Spoji TikTok” ponovno.');
  const { ok, status, r } = await zoviToken(v, { grant_type: 'authorization_code', code: kod, redirect_uri: v.redirect_uri, client_id: v.client_id,
    code_verifier: await desifriraj(env, p.verifikator), resource: mcpUrl(env) }, fetchFn);
  if (!ok) throw new GreskaTiktoka(`TikTok nije izdao token (HTTP ${status}${r.error ? `: ${r.error}` : ''}). Pokušaj ponovno.`);
  const z = await zapisTokena(env, r, sad);
  await db.prepare(`UPDATE tiktok_veze SET tokeni = ?, pristup_istjece = ?, obnova_istjece = ?, dozvole = ?, spojeno = ?, greska = NULL, zadnje = NULL WHERE tenant_id = ?`)
    .bind(z.tokeni, z.pristupIstjece, z.obnovaIstjece, z.dozvole, sad.toISOString(), p.tenant_id).run();
  return { tenant: p.tenant_id, dozvole: z.dozvole };
}

/**
 * Pristupni token za čitanje; obnavlja ga ako istječe za manje od 5 minuta (ili `prisilno`). TikTok kod obnove može dati novi token
 * za obnovu, pa se zapis mijenja samo ako je u bazi još stari (drugi krug je možda već obnovio): tada se uzima njegov.
 */
async function pristupniToken(env, tenant, v, fetchFn, sad, prisilno = false) {
  const t = JSON.parse(await desifriraj(env, v.tokeni));
  if (!prisilno && v.pristup_istjece && Date.parse(v.pristup_istjece) > sad.getTime() + 5 * 60000) return t.pristup;
  const { ok, r } = await zoviToken(v, { grant_type: 'refresh_token', refresh_token: t.obnova, client_id: v.client_id, resource: mcpUrl(env) }, fetchFn);
  if (!ok || !r.access_token) throw new GreskaTiktoka(PONOVNO_SPOJI, { prijava: true });
  const z = await zapisTokena(env, r, sad, t.obnova);
  const upd = await env.DB.prepare(`UPDATE tiktok_veze SET tokeni = ?, pristup_istjece = ?, obnova_istjece = COALESCE(?, obnova_istjece), dozvole = COALESCE(?, dozvole)
    WHERE tenant_id = ? AND tokeni = ?`).bind(z.tokeni, z.pristupIstjece, z.obnovaIstjece, z.dozvole, tenant, v.tokeni).run();
  if ((upd.meta?.changes ?? 0) === 0) {
    const nova = await env.DB.prepare(`SELECT tokeni FROM tiktok_veze WHERE tenant_id = ?`).bind(tenant).first();
    if (nova?.tokeni) return JSON.parse(await desifriraj(env, nova.tokeni)).pristup;
  }
  return z.pristup;
}

// ---------------- MCP klijent (Streamable HTTP) ----------------
function mcpKlijent(env, token, fetchFn) {
  let sesija = null, id = 0, zahtjeva = 0;
  const posalji = async (method, params, obavijest = false) => {
    zahtjeva++;
    const odg = await fetchFn(mcpUrl(env), {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream',
        'mcp-protocol-version': PROTOKOL, ...(sesija ? { 'mcp-session-id': sesija } : {}) },
      body: JSON.stringify(obavijest ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: ++id, method, params }),
    });
    sesija = odg.headers.get('mcp-session-id') || sesija;
    const tekst = await odg.text();
    if (odg.status === 401 || odg.status === 403) throw new GreskaTiktoka(PONOVNO_SPOJI, { prijava: true, neovlasteno: true });
    if (!odg.ok) throw new GreskaTiktoka(`TikTokov MCP poslužitelj je vratio grešku ${odg.status}. Pokušat će ponovno u idućem krugu.`);
    if (obavijest) return null;
    const sse = (odg.headers.get('content-type') || '').includes('text/event-stream');
    const poruke = sse ? tekst.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => parse(l.slice(5).trim())).filter(Boolean) : [parse(tekst)].filter(Boolean);
    const r = poruke.find((x) => x.id === id);
    if (!r) throw new GreskaTiktoka('TikTokov MCP poslužitelj nije odgovorio na zahtjev.');
    if (r.error) throw new GreskaTiktoka(`TikTok MCP: ${String(r.error.message || r.error.code || 'greška').slice(0, 200)}`);
    return r.result;
  };
  return {
    async pocni() {
      await posalji('initialize', { protocolVersion: PROTOKOL, capabilities: {}, clientInfo: { name: 'poslovna-ploca', version: '1.0' } });
      await posalji('notifications/initialized', {}, true);
    },
    async alat(ime, args) {
      if (!ALATI.includes(ime)) throw new Error(`Alat ${ime} nije na popisu alata za čitanje.`);
      const r = await posalji('tools/call', { name: ime, arguments: args });
      const tekst = (r?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
      const j = r?.structuredContent ?? parse(tekst);
      if (r?.isError || !j || (j.code != null && +j.code !== 0)) throw new GreskaTiktoka(`TikTok (${ime}): ${String(j?.message || tekst || 'nepoznata greška').slice(0, 200)}`);
      return j.data ?? j;
    },
    zahtjeva: () => zahtjeva,
  };
}

// ---------------- čitanje i spremanje ----------------
const vrstaObjave = (t) => (/VIDEO/i.test(t || '') ? 'video' : /PHOTO|IMAGE|CAROUSEL/i.test(t || '') ? 'slika' : t ? 'objava' : 'video');
const udjeli = (lista, kljucIme, kljucUdio = 'percentage', najvise = 10) => (Array.isArray(lista) ? lista : [])
  .map((x) => ({ k: x?.[kljucIme], u: dec(x?.[kljucUdio], 4) })).filter((x) => x.k != null && x.u != null && x.u > 0)
  .sort((a, b) => b.u - a.u).slice(0, najvise);

/** Račun na ploči za TikTok korisnika: po korisničkom imenu (vanjski_id), pa ručno dodan račun istog imena, inače novi. */
async function osigurajRacun(db, tenant, ime, sadIso) {
  let r = await db.prepare(`SELECT * FROM racuni WHERE tenant_id = ? AND mreza = 'tiktok' AND aktivan = 1 AND vanjski_id = ?`).bind(tenant, ime).first();
  if (r) return r;
  r = await db.prepare(`SELECT * FROM racuni WHERE tenant_id = ? AND mreza = 'tiktok' AND aktivan = 1 AND vanjski_id IS NULL AND lower(replace(naziv, '@', '')) = ?`).bind(tenant, ime).first();
  if (r) {
    await db.prepare(`UPDATE racuni SET vanjski_id = ? WHERE tenant_id = ? AND id = ?`).bind(ime, tenant, r.id).run();
    return { ...r, vanjski_id: ime };
  }
  const id = `tiktok-${crypto.randomUUID().slice(0, 8)}`;
  await db.prepare(`INSERT INTO racuni (id, tenant_id, mreza, naziv, naziv_rucno, usluga, vanjski_id, status, kreirano) VALUES (?, ?, 'tiktok', ?, 0, 'oboje', ?, 'ceka', ?)`)
    .bind(id, tenant, `@${ime}`, ime, sadIso).run();
  return db.prepare(`SELECT * FROM racuni WHERE tenant_id = ? AND id = ?`).bind(tenant, id).first();
}

/** Zakupac čiji je TikTok na redu za čitanje (cron, svakih 6 sati): spojen, a zadnji pokušaj je stariji od 6 sati. Inače null. */
export async function tiktokNaRedu(env, sada = new Date()) {
  if (!env.TIKTOK_KLJUC) return null;
  const v = await env.DB.prepare(`SELECT tenant_id, zadnje FROM tiktok_veze WHERE tokeni IS NOT NULL ORDER BY COALESCE(zadnje, '') LIMIT 1`).first();
  return v && (!v.zadnje || Date.parse(v.zadnje) <= sada.getTime() - OSVJEZI_MS) ? v.tenant_id : null;
}

/**
 * Jedan krug: dnevne brojke računa za zadnjih 60 dana i do 100 najnovijih objava s uvidima. Ne baca: greška se zapisuje na vezu i račun.
 * Podzahtjeva: do 1 obnova tokena + 2 za početak MCP sesije + 1 račun + do 5 stranica objava.
 */
export async function sinkronizirajTiktok(env, tenant, { fetchFn = fetch, sada = () => new Date() } = {}) {
  const db = env.DB, sad = sada(), sadIso = sad.toISOString();
  let v = await db.prepare(`SELECT * FROM tiktok_veze WHERE tenant_id = ?`).bind(tenant).first();
  if (!v?.tokeni) return { ok: false, greska: 'TikTok nije spojen. Na stranici Mreže, na tabu TikTok, klikni „Spoji TikTok”.' };
  await db.prepare(`UPDATE tiktok_veze SET zadnje = ? WHERE tenant_id = ?`).bind(sadIso, tenant).run();
  let racun = null, k = null;
  try {
    let token = await pristupniToken(env, tenant, v, fetchFn, sad);
    k = mcpKlijent(env, token, fetchFn);
    try { await k.pocni(); } catch (e) {
      if (!e.neovlasteno) throw e;
      v = await db.prepare(`SELECT * FROM tiktok_veze WHERE tenant_id = ?`).bind(tenant).first();
      token = await pristupniToken(env, tenant, v, fetchFn, sad, true);   // jednom s obnovljenim tokenom
      k = mcpKlijent(env, token, fetchFn); await k.pocni();
    }
    const dan = (pomak) => new Date(Date.UTC(sad.getUTCFullYear(), sad.getUTCMonth(), sad.getUTCDate()) + pomak * DAN).toISOString().slice(0, 10);
    const acc = await k.alat('account_user_get', { start_date: dan(-POVIJEST_DANA), end_date: dan(-1), fields: POLJA_RACUNA });
    const ime = String(acc.username || '').replace(/^@/, '').trim().toLowerCase();
    if (!/^[\w.]{1,40}$/.test(ime)) throw new GreskaTiktoka('TikTok nije vratio korisničko ime računa.');
    racun = await osigurajRacun(db, tenant, ime, sadIso);

    const videi = [], vidjeno = new Set();
    let kursor = null;
    for (let i = 0; i < NAJVISE_STRANICA; i++) {
      const d = await k.alat('account_user_post_list_get', { fields: POLJA_OBJAVA, max_count: 20, ...(kursor ? { cursor: kursor } : {}) });
      for (const x of d.videos || []) if (x?.item_id && !vidjeno.has(String(x.item_id))) { vidjeno.add(String(x.item_id)); videi.push(x); }
      if (!d.has_more || !d.cursor || d.cursor === kursor) break;
      kursor = d.cursor;
    }

    const naredbe = [];
    const upisiDan = (datum, mjera, vr) => db.prepare(`INSERT INTO brojke_dan (tenant_id, racun_id, datum, mjera, vrijednost) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (tenant_id, racun_id, datum, mjera) DO UPDATE SET vrijednost = excluded.vrijednost`).bind(tenant, racun.id, datum, mjera, vr);
    const metrike = (Array.isArray(acc.metrics) ? acc.metrics : []).filter((m) => /^\d{4}-\d{2}-\d{2}$/.test(m?.date || ''));
    for (const m of metrike) for (const [polje, mjera] of MJERE_DANA) { const x = broj(m[polje]); if (x != null) naredbe.push(upisiDan(m.date, mjera, x)); }
    if (broj(acc.followers_count) != null) naredbe.push(upisiDan(datumZg(sad), 'pratitelji', broj(acc.followers_count)));

    for (const x of videi) {
      const t = +x.create_time;
      if (!Number.isFinite(t) || t <= 0) continue;
      const izvori = udjeli(x.impression_sources, 'impression_source').map((y) => ({ izvor: y.k, udio: y.u }));
      // Doseg, gledanje i izvori dolaze s kašnjenjem i nestaju kad video 7 dana nema aktivnosti: tada se čuvaju zadnje poznate vrijednosti.
      const imaUvide = (broj(x.reach) || 0) > 0 || (broj(x.total_time_watched) || 0) > 0 || izvori.length > 0;
      const zadrzavanje = (Array.isArray(x.video_view_retention) ? x.video_view_retention : [])
        .map((y) => ({ s: +y.second, udio: dec(y.percentage, 4) })).filter((y) => Number.isFinite(y.s) && y.udio != null).sort((a, b) => a.s - b.s);
      const publika = { spol: udjeli(x.audience_genders, 'gender').map((y) => ({ spol: String(y.k).replace(/_vv$/, ''), udio: y.u })),
        vrsta: udjeli(x.audience_types, 'type').map((y) => ({ vrsta: y.k, udio: y.u })) };
      const u = (val) => (imaUvide ? val : null);
      naredbe.push(db.prepare(`INSERT INTO tiktok_objave (tenant_id, racun_id, id, vrsta, objavljeno, poveznica, opis, trajanje, pregledi, lajkovi, komentari, dijeljenja, spremanja,
          novi_pratitelji, pregledi_profila, doseg, prosjek_gledanja, ukupno_gledanja, do_kraja, izvori_json, zadrzavanje_json, zemlje_json, publika_json, uvidi_azurirani, azurirano)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (tenant_id, racun_id, id) DO UPDATE SET vrsta = excluded.vrsta, objavljeno = excluded.objavljeno, poveznica = COALESCE(excluded.poveznica, tiktok_objave.poveznica),
          opis = excluded.opis, trajanje = COALESCE(excluded.trajanje, tiktok_objave.trajanje),
          pregledi = COALESCE(excluded.pregledi, tiktok_objave.pregledi), lajkovi = COALESCE(excluded.lajkovi, tiktok_objave.lajkovi),
          komentari = COALESCE(excluded.komentari, tiktok_objave.komentari), dijeljenja = COALESCE(excluded.dijeljenja, tiktok_objave.dijeljenja),
          spremanja = COALESCE(excluded.spremanja, tiktok_objave.spremanja), novi_pratitelji = COALESCE(excluded.novi_pratitelji, tiktok_objave.novi_pratitelji),
          pregledi_profila = COALESCE(excluded.pregledi_profila, tiktok_objave.pregledi_profila),
          doseg = CASE WHEN excluded.uvidi_azurirani IS NULL THEN tiktok_objave.doseg ELSE excluded.doseg END,
          prosjek_gledanja = CASE WHEN excluded.uvidi_azurirani IS NULL THEN tiktok_objave.prosjek_gledanja ELSE excluded.prosjek_gledanja END,
          ukupno_gledanja = CASE WHEN excluded.uvidi_azurirani IS NULL THEN tiktok_objave.ukupno_gledanja ELSE excluded.ukupno_gledanja END,
          do_kraja = CASE WHEN excluded.uvidi_azurirani IS NULL THEN tiktok_objave.do_kraja ELSE excluded.do_kraja END,
          izvori_json = CASE WHEN excluded.uvidi_azurirani IS NULL THEN tiktok_objave.izvori_json ELSE excluded.izvori_json END,
          zadrzavanje_json = CASE WHEN excluded.uvidi_azurirani IS NULL THEN tiktok_objave.zadrzavanje_json ELSE excluded.zadrzavanje_json END,
          zemlje_json = CASE WHEN excluded.uvidi_azurirani IS NULL THEN tiktok_objave.zemlje_json ELSE excluded.zemlje_json END,
          publika_json = CASE WHEN excluded.uvidi_azurirani IS NULL THEN tiktok_objave.publika_json ELSE excluded.publika_json END,
          uvidi_azurirani = COALESCE(excluded.uvidi_azurirani, tiktok_objave.uvidi_azurirani), azurirano = excluded.azurirano`)
        .bind(tenant, racun.id, String(x.item_id), vrstaObjave(x.media_type), new Date(t * 1000).toISOString(), x.share_url || null, cistiOpis(x.caption),
          Number.isFinite(+x.video_duration) ? dec(x.video_duration, 2) : null, broj(x.video_views), broj(x.likes), broj(x.comments), broj(x.shares), broj(x.favorites),
          broj(x.new_followers), broj(x.profile_views), u(broj(x.reach)), u(dec(x.average_time_watched, 2)), u(broj(x.total_time_watched)), u(dec(x.full_video_watched_rate, 4)),
          u(JSON.stringify(izvori)), u(zadrzavanje.length ? JSON.stringify(zadrzavanje) : null),
          u(JSON.stringify(udjeli(x.audience_countries, 'country').map((y) => ({ zemlja: y.k, udio: y.u })))), u(JSON.stringify(publika)),
          imaUvide ? sadIso : null, sadIso));
    }
    const najranije = metrike.map((m) => m.date).sort()[0] || null;
    naredbe.push(db.prepare(`UPDATE racuni SET status = 'spojeno', greska = NULL, zadnje = ?, zadnje_uspjesno = ?, upozorenja_json = '[]', dnevno_greska = NULL,
        naziv = CASE WHEN naziv_rucno = 0 THEN ? ELSE naziv END,
        povijest_dnevno_od = CASE WHEN ? IS NOT NULL AND (povijest_dnevno_od IS NULL OR ? < povijest_dnevno_od) THEN ? ELSE povijest_dnevno_od END,
        povijest_od = CASE WHEN ? IS NOT NULL AND (povijest_od IS NULL OR ? < povijest_od) THEN ? ELSE povijest_od END
      WHERE tenant_id = ? AND id = ?`).bind(sadIso, sadIso, `@${ime}`, najranije, najranije, najranije, najranije, najranije, najranije, tenant, racun.id));
    naredbe.push(db.prepare(`UPDATE tiktok_veze SET korisnik = ?, zadnje_uspjesno = ?, greska = NULL WHERE tenant_id = ?`).bind(ime, sadIso, tenant));
    for (let i = 0; i < naredbe.length; i += 90) await db.batch(naredbe.slice(i, i + 90));
    return { ok: true, greska: null, racun: racun.id, objava: videi.length, dana: metrike.length, zahtjeva: k.zahtjeva() };
  } catch (e) {
    if (!(e instanceof GreskaTiktoka)) console.error('tiktok', e?.message || e);
    const poruka = e instanceof GreskaTiktoka ? e.message : 'Veza s TikTokom nije uspjela. Pokušat će ponovno u idućem krugu.';
    const kor = racun?.vanjski_id || v?.korisnik || null;
    await db.batch([
      db.prepare(`UPDATE tiktok_veze SET greska = ? WHERE tenant_id = ?`).bind(poruka, tenant),
      ...(kor ? [db.prepare(`UPDATE racuni SET status = 'greska', greska = ?, zadnje = ? WHERE tenant_id = ? AND mreza = 'tiktok' AND aktivan = 1 AND vanjski_id = ?`)
        .bind(poruka, sadIso, tenant, kor)] : []),
    ]);
    return { ok: false, greska: poruka, prijava: !!e?.prijava, objava: 0, dana: 0, zahtjeva: k ? k.zahtjeva() : 0 };
  }
}

/** Odspajanje: opoziva token na TikToku (ako poslužitelj to podržava) i briše tokene. Podaci ostaju. */
export async function odspojiTiktok(env, tenant, { fetchFn = fetch } = {}) {
  const db = env.DB;
  const v = await db.prepare(`SELECT * FROM tiktok_veze WHERE tenant_id = ?`).bind(tenant).first();
  if (!v?.tokeni) return { ok: true, opozvano: false };
  let opozvano = false;
  try {
    const t = JSON.parse(await desifriraj(env, v.tokeni));
    if (v.opoziv_url) {
      const odg = await fetchFn(v.opoziv_url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: t.obnova, token_type_hint: 'refresh_token', client_id: v.client_id }).toString(), signal: AbortSignal.timeout(8000) });
      opozvano = odg.ok;
    }
  } catch { /* tokeni se brišu i kad opoziv ne uspije */ }
  await db.batch([
    db.prepare(`UPDATE tiktok_veze SET tokeni = NULL, pristup_istjece = NULL, obnova_istjece = NULL, dozvole = NULL, greska = NULL WHERE tenant_id = ?`).bind(tenant),
    db.prepare(`UPDATE racuni SET status = 'rucno', greska = NULL WHERE tenant_id = ? AND mreza = 'tiktok' AND aktivan = 1 AND vanjski_id IS NOT NULL`).bind(tenant),
  ]);
  return { ok: true, opozvano };
}

// ---------------- za ekran Mreže i agente ----------------
/** Stanje veze za ekran (bez tokena). */
export async function stanjeTiktoka(env, tenant) {
  const v = await env.DB.prepare(`SELECT korisnik, spojeno, zadnje, zadnje_uspjesno, greska, obnova_istjece, tokeni IS NOT NULL AS ima FROM tiktok_veze WHERE tenant_id = ?`).bind(tenant).first();
  return { kljuc: !!env.TIKTOK_KLJUC, spojeno: !!v?.ima, korisnik: v?.korisnik ?? null, spojenoKad: v?.spojeno ?? null, zadnje: v?.zadnje ?? null,
    zadnjeUspjesno: v?.zadnje_uspjesno ?? null, greska: v?.greska ?? null, prijavaIstjece: v?.obnova_istjece ?? null };
}

/** Objave TikTok računa u obliku objava s Mete (za izračun ploče: graf, „kad objaviti”, zaključci). */
export async function tiktokObjave(db, tenant, odIso) {
  return (await db.prepare(`SELECT racun_id, 'tiktok' AS kanal, id, vrsta, objavljeno, poveznica, opis, pregledi, doseg, lajkovi, komentari, spremanja, dijeljenja, NULL AS klikovi
    FROM tiktok_objave WHERE tenant_id = ? AND objavljeno >= ? ORDER BY objavljeno`).bind(tenant, odIso).all()).results;
}

/** Zbroj pregleda TikTok računa za zadnjih i prethodnih 28 dana iz dnevnih brojki (samo kad su svi dani učitani). */
export async function tiktokRazdoblja(db, tenant, racunId, danas) {
  const dod = (iso, k) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
  const jucer = dod(danas, -1);
  const r = (await db.prepare(`SELECT datum, vrijednost FROM brojke_dan WHERE tenant_id = ? AND racun_id = ? AND mjera = 'pregledi' AND datum >= ? AND datum <= ?`)
    .bind(tenant, racunId, dod(jucer, -55), jucer).all()).results;
  const zbroj = (od, doD) => { const l = r.filter((x) => x.datum >= od && x.datum <= doD); return l.length === 28 ? l.reduce((a, x) => a + x.vrijednost, 0) : null; };
  return {
    zadnjih: { oznaka: 'zadnjih', od: dod(jucer, -27), do: jucer, pregledi: zbroj(dod(jucer, -27), jucer), doseg: null },
    prethodnih: { oznaka: 'prethodnih', od: dod(jucer, -55), do: dod(jucer, -28), pregledi: zbroj(dod(jucer, -55), dod(jucer, -28)), doseg: null },
  };
}

/**
 * Gledanje TikTok računa: zadnjih 10 objava s uvidima (prosjek gledanja, do kraja, zadržano nakon 3 s, izvori, zemlje)
 * i prosjeci ponderirani pregledima. Brojke su TikTokove; ploča ih samo zbraja.
 */
export async function tiktokGledanje(db, tenant, racunId) {
  const red = (await db.prepare(`SELECT * FROM tiktok_objave WHERE tenant_id = ? AND racun_id = ? ORDER BY objavljeno DESC LIMIT 10`).bind(tenant, racunId).all()).results;
  const videi = red.map((o) => {
    const izvori = parse(o.izvori_json) || [], zad = parse(o.zadrzavanje_json) || [], zemlje = parse(o.zemlje_json) || [];
    const na = (s) => { const t = zad.filter((x) => x.s <= s).pop(); return t ? t.udio : null; };
    return {
      id: o.id, objavljeno: o.objavljeno, opis: o.opis, poveznica: o.poveznica, vrsta: o.vrsta, trajanje: o.trajanje,
      pregledi: o.pregledi, doseg: o.doseg, lajkovi: o.lajkovi, komentari: o.komentari, dijeljenja: o.dijeljenja, spremanja: o.spremanja,
      noviPratitelji: o.novi_pratitelji, preglediProfila: o.pregledi_profila,
      prosjekGledanja: o.prosjek_gledanja, doKraja: o.do_kraja, zadrzano3s: na(3), zadrzavanje: zad,
      izvori: izvori.slice(0, 5), zemlje: zemlje.slice(0, 3), uvidiAzurirani: o.uvidi_azurirani,
    };
  });
  const s = videi.filter((x) => x.uvidiAzurirani && x.pregledi > 0);
  const tezina = s.reduce((a, x) => a + x.pregledi, 0);
  const prosjek = (f) => { const l = s.filter((x) => x[f] != null); const t = l.reduce((a, x) => a + x.pregledi, 0); return t ? Math.round(l.reduce((a, x) => a + x[f] * x.pregledi, 0) / t * 1000) / 1000 : null; };
  const izv = {};
  for (const x of s) for (const i of x.izvori) izv[i.izvor] = (izv[i.izvor] || 0) + i.udio * x.pregledi;
  return {
    uzorak: s.length,
    prosjekGledanja: prosjek('prosjekGledanja'), doKraja: prosjek('doKraja'), zadrzano3s: prosjek('zadrzano3s'),
    izvori: tezina ? Object.entries(izv).map(([izvor, v]) => ({ izvor, udio: Math.round(v / tezina * 1000) / 1000 })).sort((a, b) => b.udio - a.udio).slice(0, 5) : [],
    videi,
  };
}
