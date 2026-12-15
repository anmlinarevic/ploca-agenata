/* Čitanje računa dobavljača (PDF ili slika): s ploče (Proizvodnja → Učitaj račun) i iz Gmaila (Apps Script, isti ključ kao za izvode).
 * Model samo prepisuje račun; rezultat je prijedlog ulaza koji vlasnik potvrđuje na Proizvodnji. Datoteka se ne sprema. */
import Anthropic from '@anthropic-ai/sdk';
import { cijene, dodaj, prazanZbroj, usd } from './trosak.js';
import { SHEMA, uputa, sastavi, spremiPrijedlog } from '../../../packages/poslovanje/racun-nabave.js';

export const MAX_BASE64 = 3 * 1024 * 1024;
const TIPOVI = { 'application/pdf': 'JVBER', 'image/jpeg': '/9j/', 'image/png': 'iVBOR', 'image/webp': 'UklGR' };
const DNEVNO = { ploca: 30, mail: 12 }; // najviše čitanja na dan (zaštita od troška)
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const sada = () => new Date().toISOString();
const novi = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12);

export async function istiKljuc(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
  const u = new Uint8Array(x), v = new Uint8Array(y);
  return u.reduce((razlika, bajt, i) => razlika | (bajt ^ v[i]), 0) === 0;
}

/** `b`: { data (base64), tip }. Vraća Response s JSON-om (status: ceka | nije_racun | vec_poznat). */
export async function citajRacun(env, tenant, b, izvor, { postavke, potroseno }) {
  const tip = String(b?.tip || (String(b?.data || b?.pdf || '').startsWith('JVBER') ? 'application/pdf' : ''));
  const data = String(b?.data || b?.pdf || '').replace(/\s+/g, '');
  if (!TIPOVI[tip] || !data.startsWith(TIPOVI[tip]) || data.length > MAX_BASE64) return json({ greska: 'Očekujem PDF ili sliku (JPEG, PNG, WebP) do oko 2 MB' }, 400);
  if (!env.ANTHROPIC_API_KEY) return json({ greska: 'ANTHROPIC_API_KEY nije postavljen' }, 503);
  const post = await postavke(env, tenant);
  if (!post) return json({ greska: 'Zakupac ne postoji' }, 404);
  if (post.limitUsd - (await potroseno(env, tenant)) <= 0) return json({ greska: 'Mjesečni limit potrošnje je dosegnut' }, 503);
  const danas = await env.DB.prepare(`SELECT COUNT(*) AS n FROM pokretanja WHERE tenant_id = ? AND vrsta = 'racun' AND opis = ? AND kreirano >= ?`)
    .bind(tenant, izvor, new Date(Date.now() - 86400000).toISOString()).first();
  if (danas.n >= DNEVNO[izvor]) return json({ greska: `Dosegnut je dnevni broj čitanja računa (${DNEVNO[izvor]})` }, 429);

  const { results: artikli } = await env.DB.prepare(`SELECT id, naziv, jedinica, izvor FROM artikli WHERE tenant_id = ? AND aktivno = 1 ORDER BY red, id`).bind(tenant).all();
  const model = env.MODEL || 'claude-sonnet-5-5';
  const zbroj = prazanZbroj();
  const id = novi();
  await env.DB.prepare(`INSERT INTO pokretanja (id, tenant_id, agent, status, kreirano, pocetak, vrsta, opis) VALUES (?, ?, 'materijal', 'radi', ?, ?, 'racun', ?)`)
    .bind(id, tenant, sada(), sada(), izvor).run();
  const kraj = (status, rezultat, greska) => env.DB.prepare(
    `UPDATE pokretanja SET status = ?, kraj = ?, rezultat = ?, greska = ?, model = ?, koraka = 1, tokeni_ulaz = ?, tokeni_izlaz = ?, trosak_usd = ? WHERE tenant_id = ? AND id = ?`,
  ).bind(status, sada(), rezultat, greska, model, zbroj.ulaz, zbroj.izlaz, usd(zbroj, cijene(env, model)), tenant, id).run();

  let odgovor;
  try {
    const klijent = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined, maxRetries: 1 });
    odgovor = await klijent.beta.messages.create({
      model,
      max_tokens: 8000,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SHEMA } },
      messages: [{ role: 'user', content: [
        tip === 'application/pdf' ? { type: 'document', source: { type: 'base64', media_type: tip, data } } : { type: 'image', source: { type: 'base64', media_type: tip, data } },
        { type: 'text', text: uputa(artikli) },
      ] }],
      ...(env.FALLBACKS === 'ne' ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
    });
  } catch (e) {
    const poruka = (e instanceof Anthropic.APIError ? `API ${e.status ?? ''}: ${e.message}` : String(e.message || e)).slice(0, 500);
    await kraj('greska', null, poruka);
    return json({ greska: poruka }, 502);
  }
  dodaj(zbroj, odgovor.usage);
  try {
    if (odgovor.stop_reason !== 'end_turn') throw new Error(`Čitanje je prekinuto (${odgovor.stop_reason}).`);
    const prijepis = JSON.parse(odgovor.content.filter((x) => x.type === 'text').map((x) => x.text).join(''));
    const s = await sastavi(prijepis, artikli);
    if (s.status === 'nije_racun') { await kraj('uspjeh', 'Nije račun dobavljača.', null); return json({ status: 'nije_racun' }); }
    const r = await spremiPrijedlog(env, tenant, s.racun, izvor);
    await kraj('uspjeh', r.status === 'ceka' ? `Račun ${s.racun.broj || ''} čeka potvrdu (${r.stavki} stavki).` : 'Račun je već predložen.', null);
    return json(r);
  } catch (e) {
    const razlog = String(e.message || e).slice(0, 400);
    await kraj('greska', null, razlog);
    return json({ greska: razlog }, 502);
  }
}

/** Račun iz Gmaila: ključ IZVOD_KLJUC i zakupac IZVOD_ZAKUPAC, kao za izvode. HTTP 200 znači „ovaj mail je obrađen”. */
export async function primiRacunIzMaila(request, env, pomocne) {
  if (request.method !== 'POST') return json({ greska: 'Samo POST' }, 405);
  const m = /^Bearer (.+)$/.exec(request.headers.get('authorization') || '');
  if (!env.IZVOD_KLJUC || !m || !(await istiKljuc(m[1], env.IZVOD_KLJUC))) return json({ greska: 'Zabranjeno' }, 401);
  if (Number(request.headers.get('content-length') || 0) > MAX_BASE64 + 2048) return json({ greska: 'Prevelika datoteka' }, 413);
  if (!env.IZVOD_ZAKUPAC) return json({ greska: 'Zakupac nije podešen' }, 503);
  const b = await request.json().catch(() => null);
  return citajRacun(env, env.IZVOD_ZAKUPAC, b, 'mail', pomocne);
}
