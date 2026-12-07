// Lažni TikTok za testove bez mreže: MCP poslužitelj za organske podatke (Streamable HTTP, JSON-RPC) i njegov poslužitelj prijave
// (metapodaci, dinamička registracija, token s PKCE, obnova s rotacijom tokena za obnovu, opoziv). Oblik odgovora alata je kao u
// pravom TikToku (provjereno 7. 12. 2026.): tekst s JSON-om { code, message, data }, create_time u Unix sekundama, udjeli 0 do 1.
import { createHash } from 'node:crypto';

export const ORIGIN = 'https://tiktok.test';
export const MCP = `${ORIGIN}/open_mcp/organski`;
const AS = `${MCP}/oauth`;
const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Video kao u TikTokovom odgovoru. `uvidi: false` = video bez aktivnosti 7 dana (doseg, gledanje i izvori nedostaju). */
export function video(id, kadSek, { pregledi = 100, doseg = 90, uvidi = true, lajkovi = 5 } = {}) {
  return {
    item_id: String(id), media_type: 'VIDEO', create_time: String(kadSek), share_url: `https://www.tiktok.com/@piccolini.play/video/${id}`,
    caption: `Video ${id} @netko info@primjer.hr`, video_duration: 21.8, likes: lajkovi, comments: 1, shares: 0, favorites: 2,
    video_views: pregledi, reach: uvidi ? doseg : 0, total_time_watched: uvidi ? pregledi * 4 : 0, average_time_watched: uvidi ? 3.52 : 0,
    full_video_watched_rate: uvidi ? 0.0284 : 0, new_followers: 0, profile_views: 2,
    impression_sources: uvidi ? [{ impression_source: 'For You', percentage: 0.972 }, { impression_source: 'Personal Profile', percentage: 0.011 }, { impression_source: 'Search', percentage: 0 }] : [],
    video_view_retention: uvidi ? [{ second: '1', percentage: 0.66 }, { second: '0', percentage: 1 }, { second: '3', percentage: 0.25 }, { second: '2', percentage: 0.31 }] : [],
    audience_countries: uvidi ? [{ country: 'SI', percentage: 0.153 }, { country: 'HR', percentage: 0.766 }] : [],
    audience_genders: uvidi ? [{ gender: 'female_vv', percentage: 0.85 }, { gender: 'male_vv', percentage: 0.15 }] : [],
    audience_types: [{ type: 'NEW_VIEWER', percentage: 1 }],
  };
}

export function lazniTiktok() {
  const stanje = {
    klijenti: [], registracija: null, kodovi: new Map(), pristup: null, obnova: null, odbijPristup: false, odbijObnovu: false,
    alati: [], tokenPoziva: 0, obnova_poziva: 0, opozvano: 0, sesije: 0,
    korisnik: 'piccolini.play', pratitelji: 3, metrike: null, videi: [],
  };
  const odg = (status, tijelo, zaglavlja = {}) => new Response(tijelo == null ? null : typeof tijelo === 'string' ? tijelo : JSON.stringify(tijelo),
    { status, headers: { 'content-type': 'application/json', ...zaglavlja } });
  const izdaj = (scope) => {
    stanje.pristup = `pristup-${Math.random().toString(36).slice(2)}`; stanje.obnova = `obnova-${Math.random().toString(36).slice(2)}`;
    return { access_token: stanje.pristup, refresh_token: stanje.obnova, token_type: 'Bearer', expires_in: 86400, refresh_expires_in: 31536000, scope };
  };
  /** Dnevne metrike za 60 dana unatrag do jučer (UTC), nesortirane kao u pravom TikToku. */
  const metrike = (start, end) => {
    if (stanje.metrike) return stanje.metrike;
    const l = [];
    for (let d = Date.parse(`${start}T00:00:00Z`); d <= Date.parse(`${end}T00:00:00Z`); d += 86400000) {
      const datum = new Date(d).toISOString().slice(0, 10), n = new Date(d).getUTCDate();
      l.push({ date: datum, video_views: 10 + n, unique_video_views: 8 + n, profile_views: 1, likes: 2, comments: 0, shares: 1,
        followers_count: stanje.pratitelji, daily_new_followers: 0, daily_lost_followers: 0, daily_total_followers: stanje.pratitelji, bio_link_clicks: 0 });
    }
    return l.reverse();
  };

  const fetchFn = async (url, opts = {}) => {
    const u = new URL(url), metoda = opts.method || 'GET', auth = opts.headers?.authorization || opts.headers?.Authorization;
    if (u.origin !== ORIGIN) return odg(404, { error: 'nepoznat poslužitelj' });
    // ---- metapodaci ----
    if (metoda === 'GET' && u.pathname === `/.well-known/oauth-protected-resource${new URL(MCP).pathname}`)
      return odg(200, { resource: MCP, authorization_servers: [AS], bearer_methods_supported: ['header'] });
    if (metoda === 'GET' && u.pathname === `/.well-known/oauth-authorization-server${new URL(AS).pathname}`)
      return odg(200, { issuer: AS, authorization_endpoint: `${AS}/tiktok/authorize`, token_endpoint: `${AS}/tiktok/token`, registration_endpoint: `${AS}/tiktok/register`,
        revocation_endpoint: `${AS}/tiktok/revoke`, code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'] });
    // ---- registracija ----
    if (metoda === 'POST' && u.href === `${AS}/tiktok/register`) {
      const b = JSON.parse(opts.body);
      stanje.registracija = b;
      const k = { client_id: `klijent-${stanje.klijenti.length + 1}`, redirect_uris: b.redirect_uris };
      stanje.klijenti.push(k);
      return odg(201, k);
    }
    // ---- token ----
    if (metoda === 'POST' && u.href === `${AS}/tiktok/token`) {
      stanje.tokenPoziva++;
      const p = new URLSearchParams(opts.body);
      if (p.get('grant_type') === 'authorization_code') {
        const k = stanje.kodovi.get(p.get('code'));
        stanje.kodovi.delete(p.get('code'));
        if (!k || k.client_id !== p.get('client_id') || k.redirect_uri !== p.get('redirect_uri')) return odg(400, { error: 'invalid_grant' });
        if (b64u(createHash('sha256').update(p.get('code_verifier') || '').digest()) !== k.challenge) return odg(400, { error: 'invalid_grant', error_description: 'PKCE' });
        return odg(200, izdaj(k.scope));
      }
      if (p.get('grant_type') === 'refresh_token') {
        stanje.obnova_poziva++;
        if (stanje.odbijObnovu || p.get('refresh_token') !== stanje.obnova) return odg(400, { error: 'invalid_grant' });
        return odg(200, izdaj('user.info.basic video.list'));
      }
      return odg(400, { error: 'unsupported_grant_type' });
    }
    if (metoda === 'POST' && u.href === `${AS}/tiktok/revoke`) { stanje.opozvano++; stanje.obnova = null; stanje.pristup = null; return odg(200, {}); }
    // ---- MCP ----
    if (u.href === MCP && metoda === 'POST') {
      if (!stanje.pristup || stanje.odbijPristup || auth !== `Bearer ${stanje.pristup}`) return odg(401, { error: 'invalid_token' }, { 'www-authenticate': 'Bearer' });
      const z = JSON.parse(opts.body);
      if (z.method === 'initialize') { stanje.sesije++; return odg(200, { jsonrpc: '2.0', id: z.id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'lazni' } } }, { 'mcp-session-id': `s${stanje.sesije}` }); }
      if (z.method === 'notifications/initialized') return new Response(null, { status: 202 });
      if (z.method !== 'tools/call') return odg(200, { jsonrpc: '2.0', id: z.id, error: { code: -32601, message: 'nepoznata metoda' } });
      const { name, arguments: a = {} } = z.params;
      stanje.alati.push(name);
      let data;
      if (name === 'account_user_get') {
        data = { username: stanje.korisnik, display_name: 'Piccolini Play', followers_count: stanje.pratitelji, total_likes: 11, videos_count: stanje.videi.length,
          is_business_account: true, metrics: metrike(a.start_date, a.end_date) };
      } else if (name === 'account_user_post_list_get') {
        const sort = [...stanje.videi].sort((x, y) => +y.create_time - +x.create_time);
        const prije = a.cursor ? sort.filter((x) => +x.create_time * 1000 < a.cursor) : sort;
        const str = prije.slice(0, a.max_count || 10);
        const vise = prije.length > str.length;
        data = { videos: str, has_more: vise, cursor: str.length ? +str[str.length - 1].create_time * 1000 : a.cursor };
      } else {
        return odg(200, { jsonrpc: '2.0', id: z.id, result: { isError: true, content: [{ type: 'text', text: `alat ${name} nije dopušten u testu` }] } });
      }
      // Alati odgovaraju kao SSE (kao pravi poslužitelji koji streamaju), da se provjeri čitanje tog oblika.
      const tijelo = `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: z.id, result: { content: [{ type: 'text', text: JSON.stringify({ code: 0, message: 'OK', data }) }] } })}\n\n`;
      return new Response(tijelo, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    return odg(404, { error: `nepoznato: ${metoda} ${u.pathname}` });
  };

  /** Vlasnik se prijavi i dopusti pristup: iz adrese prijave izdaje kod za povratak. */
  const prijava = (adresa) => {
    const u = new URL(adresa);
    const kod = `kod-${Math.random().toString(36).slice(2)}`;
    stanje.kodovi.set(kod, { client_id: u.searchParams.get('client_id'), redirect_uri: u.searchParams.get('redirect_uri'),
      challenge: u.searchParams.get('code_challenge'), scope: u.searchParams.get('scope') });
    return { kod, stanje: u.searchParams.get('state') };
  };
  return { fetchFn, stanje, prijava };
}
