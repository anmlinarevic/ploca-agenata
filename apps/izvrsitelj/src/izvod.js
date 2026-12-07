/* Primanje PDF izvoda (Google Apps Script u vlasnikovom Gmailu) i upis mjesečnih zbrojeva.
 * Zaštita: secret IZVOD_KLJUC; zakupac je IZVOD_ZAKUPAC, a računi su u tenants.postavke_json.izvodi
 * ({ "ziro": "1234", "tekuci": "5678", "od": "2026-01" }: zadnje znamenke IBAN-a i prvi mjesec poslovanja).
 * PDF se ne sprema. HTTP 200 znači „ovaj mail je obrađen”; 4xx/5xx znači da ga skripta smije poslati ponovno. */
import Anthropic from '@anthropic-ai/sdk';
import { cijene, dodaj, prazanZbroj, usd } from './trosak.js';
import { SHEMA, uputa, razvrstaj } from '../../../packages/poslovanje/izvod-citanje.js';
import { datumZagreb } from '../../../packages/poslovanje/index.js';
import { pripremiStavke, pravilaZakupca, upisStavki } from '../../../packages/poslovanje/troskovi.js';

const MAX_BASE64 = 3 * 1024 * 1024;
const MJESEC = /^\d{4}-(0[1-9]|1[0-2])$/;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const sada = () => new Date().toISOString();
const novi = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12);

async function istiKljuc(a, b) {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))));
  const u = new Uint8Array(x), v = new Uint8Array(y);
  return u.reduce((razlika, bajt, i) => razlika | (bajt ^ v[i]), 0) === 0;
}

const upisan = (env, tenant, mjesec) => env.DB.prepare(`SELECT stanje_kraj FROM izvodi_mjesecno WHERE tenant_id = ? AND mjesec = ?`).bind(tenant, mjesec).first();
const mjesecPrije = (m) => { const [g, mj] = m.split('-').map(Number); return new Date(Date.UTC(g, mj - 2, 1)).toISOString().slice(0, 7); };

/** Stavka „Čeka tebe” na ploči kad se izvod ne da upisati. */
const zadatakVlasniku = (env, tenant, mjesec, razlog) => env.DB.prepare(
  `INSERT INTO odluke (id, tenant_id, naslov, agent, razlog, status, kreirano, ceka_tebe) VALUES (?, ?, ?, 'financije', ?, 'u_izradi', ?, ?)`,
).bind(novi(), tenant, `Izvod${mjesec ? ` za ${mjesec}` : ''} nije upisan`, razlog, sada(),
  'Provjeri izvod i zatraži upis u Claude Codeu (agent financije).').run();

export async function primiIzvod(request, env, { postavke, potroseno }) {
  if (request.method !== 'POST') return json({ greska: 'Samo POST' }, 405);
  const m = /^Bearer (.+)$/.exec(request.headers.get('authorization') || '');
  if (!env.IZVOD_KLJUC || !m || !(await istiKljuc(m[1], env.IZVOD_KLJUC))) return json({ greska: 'Zabranjeno' }, 401);
  if (Number(request.headers.get('content-length') || 0) > MAX_BASE64 + 1024) return json({ greska: 'Prevelik PDF' }, 413);
  const b = await request.json().catch(() => null);
  const pdf = typeof b?.pdf === 'string' ? b.pdf.replace(/\s+/g, '') : '';
  if (!pdf.startsWith('JVBER') || pdf.length > MAX_BASE64) return json({ greska: 'Očekujem PDF (base64) do 2 MB' }, 400);

  const tenant = env.IZVOD_ZAKUPAC;
  const red = tenant && await env.DB.prepare(`SELECT postavke_json FROM tenants WHERE id = ?`).bind(tenant).first();
  let p = null;
  try { p = JSON.parse(red?.postavke_json || '{}').izvodi; } catch { /* neispravne postavke */ }
  if (!/^\d{4,}$/.test(p?.ziro || '') || !/^\d{4,}$/.test(p?.tekuci || '')) return json({ greska: 'Računi nisu podešeni (postavke_json.izvodi)' }, 503);

  // Mjesec iz teksta maila: da se za već upisan ili prerani mjesec ne troši API.
  const najava = MJESEC.test(b.mjesec || '') ? b.mjesec : null;
  const proba = b.proba === true; // pročitaj i vrati zbrojeve, ništa ne upisuj
  if (!proba && najava && p.od && najava < p.od) return json({ status: 'preskoceno', mjesec: najava });
  if (!proba && najava && await upisan(env, tenant, najava)) return json({ status: 'vec_upisan', mjesec: najava });

  if (!env.ANTHROPIC_API_KEY) return json({ greska: 'ANTHROPIC_API_KEY nije postavljen' }, 503);
  const post = await postavke(env, tenant);
  if (post.limitUsd - (await potroseno(env, tenant)) <= 0) return json({ greska: 'Mjesečni limit potrošnje je dosegnut' }, 503);

  const model = env.MODEL || 'claude-sonnet-5-5';
  const zbroj = prazanZbroj();
  const id = novi();
  await env.DB.prepare(`INSERT INTO pokretanja (id, tenant_id, agent, status, kreirano, pocetak, vrsta, opis) VALUES (?, ?, 'financije', 'radi', ?, ?, 'izvod', ?)`)
    .bind(id, tenant, sada(), sada(), `Izvod${najava ? ` za ${najava}` : ''}`).run();
  const kraj = (status, rezultat, greska) => env.DB.prepare(
    `UPDATE pokretanja SET status = ?, kraj = ?, rezultat = ?, greska = ?, model = ?, koraka = 1, tokeni_ulaz = ?, tokeni_izlaz = ?, trosak_usd = ? WHERE tenant_id = ? AND id = ?`,
  ).bind(status, sada(), rezultat, greska, model, zbroj.ulaz, zbroj.izlaz, usd(zbroj, cijene(env, model)), tenant, id).run();

  let odgovor;
  try {
    const klijent = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined, maxRetries: 1 });
    odgovor = await klijent.beta.messages.create({
      model,
      max_tokens: 16000,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SHEMA } },
      messages: [{ role: 'user', content: [
        { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf } },
        { type: 'text', text: uputa(p.ziro, p.djelatnost) },
      ] }],
      ...(env.FALLBACKS === 'ne' ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }),
    });
  } catch (e) {
    const poruka = (e instanceof Anthropic.APIError ? `API ${e.status ?? ''}: ${e.message}` : String(e.message || e)).slice(0, 500);
    await kraj('greska', null, poruka);
    return json({ greska: poruka }, 502);
  }
  dodaj(zbroj, odgovor.usage);

  let izvod, stavke;
  try {
    if (odgovor.stop_reason !== 'end_turn') throw new Error(`Čitanje je prekinuto (${odgovor.stop_reason}).`);
    const prijepis = JSON.parse(odgovor.content.filter((x) => x.type === 'text').map((x) => x.text).join(''));
    ({ izvod, stavke } = razvrstaj(prijepis, p, datumZagreb(new Date())));
    if (proba) {
      await kraj('uspjeh', `Proba za ${izvod.mjesec}, ništa nije upisano.`, null);
      const { kategorije_json, ...zbrojevi } = izvod;
      return json({ status: 'proba', ...zbrojevi, kategorije: JSON.parse(kategorije_json || '{}'), stavke });
    }
    if (p.od && izvod.mjesec < p.od) { await kraj('uspjeh', `Mjesec ${izvod.mjesec} je prije početka poslovanja.`, null); return json({ status: 'preskoceno', mjesec: izvod.mjesec }); }
    if (await upisan(env, tenant, izvod.mjesec)) { await kraj('uspjeh', `Mjesec ${izvod.mjesec} je već upisan.`, null); return json({ status: 'vec_upisan', mjesec: izvod.mjesec }); }
    const prije = await upisan(env, tenant, mjesecPrije(izvod.mjesec));
    if (prije && Math.round(prije.stanje_kraj * 100) !== Math.round(izvod.stanje_pocetak * 100))
      throw new Error(`Početno stanje ${izvod.stanje_pocetak.toFixed(2)} € ne nastavlja prethodni mjesec (${prije.stanje_kraj.toFixed(2)} €).`);
  } catch (e) {
    const razlog = String(e.message || e).slice(0, 400);
    await kraj('greska', null, razlog);
    if (!proba) await zadatakVlasniku(env, tenant, najava, razlog);
    return json({ status: 'nije_upisan', razlog });
  }

  const redovi = await pripremiStavke(izvod.mjesec, stavke, await pravilaZakupca(env, tenant));
  await env.DB.batch([
    ...upisStavki(env, tenant, redovi, sada()),
    env.DB.prepare(`INSERT INTO izvodi_mjesecno (tenant_id, mjesec, stanje_pocetak, uplate, troskovi, stednja, privatno, stanje_kraj, kategorije_json, azurirano) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(tenant, izvod.mjesec, izvod.stanje_pocetak, izvod.uplate, izvod.troskovi, izvod.stednja, izvod.privatno, izvod.stanje_kraj, izvod.kategorije_json, sada()),
    env.DB.prepare(`INSERT INTO audit_log (tenant_id, kad, akter, akcija, entitet, entitet_id, poslije_json) VALUES (?, ?, 'izvrsitelj', 'upisi_izvod', 'izvodi_mjesecno', ?, ?)`)
      .bind(tenant, sada(), izvod.mjesec, JSON.stringify(izvod)),
  ]);
  await kraj('uspjeh', `Upisan izvod za ${izvod.mjesec}.`, null);
  return json({ status: 'upisan', mjesec: izvod.mjesec });
}
