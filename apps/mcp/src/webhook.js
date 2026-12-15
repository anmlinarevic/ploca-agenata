/* Meta webhook. GET: Meta provjerava adresu (hub.challenge). POST: poruke, uz potpis X-Hub-Signature-256.
 * Spremanje ide nakon odgovora, jer Meta traži brz 200. */
import { provjeriPotpis, dogadajiWebhooka, primiDogadaje } from '../../../packages/poslovanje/poruke.js';

const NAJVECE = 200_000;

export async function metaWebhook(request, env, ctx) {
  const url = new URL(request.url);
  if (request.method === 'GET') {
    const ok = url.searchParams.get('hub.mode') === 'subscribe' && env.META_VERIFY_TOKEN && url.searchParams.get('hub.verify_token') === env.META_VERIFY_TOKEN;
    return ok ? new Response(url.searchParams.get('hub.challenge') || '', { status: 200 }) : new Response('Zabranjeno', { status: 403 });
  }
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  if (+request.headers.get('content-length') > NAJVECE) return new Response('Preveliko', { status: 413 });
  const tijelo = await request.text();
  if (tijelo.length > NAJVECE || !(await provjeriPotpis(tijelo, request.headers.get('x-hub-signature-256'), env.META_APP_SECRET))) {
    return new Response('Zabranjeno', { status: 403 });
  }
  let d;
  try { d = JSON.parse(tijelo); } catch { return new Response('Neispravan JSON', { status: 400 }); }
  const posao = primiDogadaje(env, env.UPITI_ZAKUPAC || 'piccolini', dogadajiWebhooka(d)).catch((e) => console.error('webhook', String(e.message || e)));
  if (ctx?.waitUntil) ctx.waitUntil(posao); else await posao;
  return new Response('EVENT_RECEIVED', { status: 200 });
}
