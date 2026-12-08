/* POST /upiti: Google Apps Script u Gmailu obrta šalje niti upita i preuzima poruke koje je čovjek poslao s ploče.
 * Zaštita: secret UPITI_KLJUC; zakupac je UPITI_ZAKUPAC. Ovo nije MCP alat, agenti ovamo nemaju pristup. */
import { sinkroniziraj } from '../../../packages/poslovanje/upiti.js';

const MAX_BAJTOVA = 2 * 1024 * 1024;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

async function istiKljuc(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
  const u = new Uint8Array(x), v = new Uint8Array(y);
  return u.reduce((razlika, bajt, i) => razlika | (bajt ^ v[i]), 0) === 0;
}

export async function primiUpite(request, env) {
  if (request.method !== 'POST') return json({ greska: 'Samo POST' }, 405);
  const m = /^Bearer (.+)$/.exec(request.headers.get('authorization') || '');
  if (!env.UPITI_KLJUC || !m || !(await istiKljuc(m[1], env.UPITI_KLJUC))) return json({ greska: 'Zabranjeno' }, 401);
  if (!env.UPITI_ZAKUPAC) return json({ greska: 'UPITI_ZAKUPAC nije postavljen' }, 503);
  if (Number(request.headers.get('content-length') || 0) > MAX_BAJTOVA) return json({ greska: 'Preveliko' }, 413);
  const tijelo = await request.json().catch(() => null);
  if (!tijelo || typeof tijelo !== 'object') return json({ greska: 'Neispravan JSON' }, 400);
  return json(await sinkroniziraj(env, env.UPITI_ZAKUPAC, tijelo));
}
