/* API ploče v3: leadovi, zakazano i obveze, web i pull requestovi, cjenik, kampanje, konekcije. Sve piše čovjek. */
import { pregledLeadova, detaljLeada, rucniLead, urediLead, uskladiLeadove } from '../../../packages/poslovanje/leadovi.js';
import { pregledZakazanog, pregledObveza, urediObvezu, zakazi, otkaziZakazano } from '../../../packages/poslovanje/zakazano.js';
import { pregledWebova, spremiWeb, osvjeziWebove } from '../../../packages/poslovanje/webstranice.js';
import { spojiPr, vratiPr, sinkronizirajPr, githubPodesen } from '../../../packages/poslovanje/github.js';
import { pregledCjenika, spremiStavku, uvezi, zadatakObjave, parraCsv } from '../../../packages/poslovanje/cjenik.js';
import { pregledNabave, dodajStranicu, ukloniStranicu, stanjeNovosti } from '../../../packages/poslovanje/nabava.js';
import { knjiziRacun, odbaciRacun } from '../../../packages/poslovanje/racun-nabave.js';
import { provjeriSpajanja } from '../../../packages/poslovanje/oglasni-kanali.js';
import { postaviBudzet, zaustaviSve, odluciZahtjev, rucniRezultati, vodiKampanje, pregledKampanja, predloziKampanju, odluciKampanju, pokreniKampanju, pauzirajKampanju, osvjeziKampanje, javiKonverzije, googleCsv, oglasiPodeseni } from '../../../packages/poslovanje/kampanje.js';
import { zadnjiPregledi, pregledKonkurencije, postaviStanje, dodajKonkurenta, VRSTE as VRSTE_PREGLEDA } from '../../../packages/poslovanje/pregledi.js';
import { citajUpute, spremiUputu } from '../../../packages/poslovanje/upute.js';
import { obrisiStare } from '../../../packages/poslovanje/upiti.js';
import { konekcije } from '../../../packages/poslovanje/konekcije.js';
import { datumZagreb } from '../../../packages/poslovanje/index.js';

const csv = (ime, tijelo) => new Response(`﻿${tijelo}`, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${ime}"`, 'cache-control': 'no-store' } });

/** Novi zadatak s ploče: odmah ga preuzme izvršitelj. Vlasnik ga vidi i ako izvršitelj ne radi. */
export async function zadajIPokreni({ env, u, tenant, agent, opis, rok = null, h, zovi }) {
  const id = h.novi();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO zadaci (id, tenant_id, opis, agent, rok, status, kreirano) VALUES (?, ?, ?, ?, ?, 'novo', ?)`).bind(id, tenant, opis, agent, rok, h.sada()),
    h.audit(env, u, tenant, 'novi_zadatak', 'zadaci', id, null, { agent, opis: opis.slice(0, 300) }),
    h.dnevnik(env, tenant, `Novi zadatak za ${agent}: ${opis.slice(0, 120)}`),
  ]);
  const x = await zovi('/zadatak', { zadatak_id: id });
  return { id, pokrenuto: !!x.ok, pokretanje_id: x.pokretanje_id ?? null, greska: x.ok ? null : x.greska };
}

export async function apiV3(request, env, u, tenant, putanja, body, h) {
  const { json, greska, audit, dnevnik } = h;
  const m = request.method;
  const q = new URL(request.url).searchParams;
  const zapis = (akcija, entitet, id, poslije) => env.DB.batch([audit(env, u, tenant, akcija, entitet, String(id), null, poslije)]);
  const zovi = h.zoviIzvrsitelj;
  let r;

  // ---- Leadovi ----
  if (m === 'GET' && putanja === '/api/leadovi') {
    await uskladiLeadove(env, tenant);
    return json(await pregledLeadova(env, tenant, { od: q.get('od'), do: q.get('do') }));
  }
  if (m === 'GET' && (r = /^\/api\/leadovi\/(L-\d+)$/.exec(putanja))) {
    const d = await detaljLeada(env, tenant, r[1]);
    return d ? json(d) : greska('Lead ne postoji', 404);
  }
  if (m === 'POST' && putanja === '/api/leadovi') {
    const x = await rucniLead(env, tenant, body, u.id);
    await zapis('lead_novi', 'leadovi', x?.id ?? '', { kanal: body.kanal, usluga: body.usluga });
    return json({ ok: true, ...x });
  }
  if (m === 'PUT' && (r = /^\/api\/leadovi\/(L-\d+)$/.exec(putanja))) {
    const { prije, poslije } = await urediLead(env, tenant, r[1], body, u.id);
    await env.DB.batch([audit(env, u, tenant, 'lead_izmjena', 'leadovi', r[1], { stadij: prije.stadij, vrijednost: prije.vrijednost }, poslije)]);
    return json({ ok: true });
  }

  // ---- Zakazano i obveze ----
  if (m === 'GET' && putanja === '/api/zakazano') return json(await pregledZakazanog(env, tenant, datumZagreb()));
  if (m === 'POST' && putanja === '/api/zakazano') {
    const x = await zakazi(env, tenant, body, 'ti');
    await zapis('zakazi', 'zakazano', x.id, { vrsta: body.vrsta, agent: body.agent, kad: body.kad });
    return json(x);
  }
  if (m === 'POST' && (r = /^\/api\/zakazano\/([\w-]+)\/otkazi$/.exec(putanja))) {
    await otkaziZakazano(env, tenant, r[1]);
    await zapis('otkazi_zakazano', 'zakazano', r[1], null);
    return json({ ok: true });
  }
  if (m === 'GET' && putanja === '/api/obveze') return json(await pregledObveza(env, tenant, datumZagreb()));
  if (m === 'POST' && (r = /^\/api\/obveze\/([\w-]+)$/.exec(putanja))) {
    const n = await urediObvezu(env, tenant, r[1], body, datumZagreb());
    await zapis('obveza', 'obveze', r[1], n);
    return json({ ok: true });
  }

  // ---- Web stranice i pull requestovi ----
  if (m === 'GET' && putanja === '/api/webovi') return json({ github: githubPodesen(env), ...(await pregledWebova(env, tenant)) });
  if (m === 'POST' && putanja === '/api/webovi') {
    const x = await spremiWeb(env, tenant, body);
    await zapis('web_spremljen', 'webovi', x.id, body);
    return json(x);
  }
  if (m === 'POST' && putanja === '/api/webovi/osvjezi') {
    const n = await osvjeziWebove(env, tenant, { prisilno: true, najvise: 6 });
    if (githubPodesen(env)) await sinkronizirajPr(env, tenant);
    return json({ ok: true, citanja: n });
  }
  if (m === 'POST' && (r = /^\/api\/pr\/([\w-]+)\/(\d+)\/(spoji|vrati|zatvori)$/.exec(putanja))) {
    const [, web, br, radnja] = r;
    if (radnja === 'spoji') {
      await spojiPr(env, tenant, web, +br);
      await env.DB.batch([audit(env, u, tenant, 'pr_spojen', 'pull_requesti', br, null, { web }), dnevnik(env, tenant, `Objavljeno na webu: prijedlog #${br}`)]);
      return json({ ok: true });
    }
    await vratiPr(env, tenant, web, +br, body.komentar, radnja === 'zatvori');
    await zapis(`pr_${radnja}`, 'pull_requesti', br, { web, komentar: body.komentar });
    if (radnja === 'vrati') {
      const t = await zadajIPokreni({ env, u, tenant, agent: 'web', h, zovi,
        opis: `Vlasnik je vratio pull request #${br} (web ${web}) s komentarom: ${String(body.komentar).slice(0, 1200)}\nPročitaj prijedlog i ispravi ga na istoj grani (predlozi_izmjenu_stranice s broj=${br}).` });
      return json({ ok: true, zadatak: t });
    }
    return json({ ok: true });
  }

  // ---- Cjenik ----
  if (m === 'GET' && putanja === '/api/cjenik') return json(await pregledCjenika(env, tenant));
  if (m === 'POST' && putanja === '/api/cjenik') {
    const x = await spremiStavku(env, tenant, body);
    await env.DB.batch([audit(env, u, tenant, 'cjenik', 'cjenik', x.id, x.prije ?? null, { naziv: body.naziv, cijena: body.cijena })]);
    return json({ ok: true, id: x.id });
  }
  if (m === 'POST' && putanja === '/api/cjenik/uvezi') {
    const domena = (await env.DB.prepare(`SELECT domena FROM webovi WHERE tenant_id = ? ORDER BY id = 'glavna' DESC LIMIT 1`).bind(tenant).first())?.domena || env.WEB_DOMENA;
    if (!domena) return greska('Domena stranice nije upisana');
    const n = await uvezi(env, tenant, domena);
    await zapis('cjenik_uvoz', 'cjenik', 'uvoz', { stavki: n });
    return json({ ok: true, stavki: n });
  }
  if (m === 'POST' && putanja === '/api/cjenik/objavi') {
    const t = await zadajIPokreni({ env, u, tenant, agent: 'web', h, zovi, opis: await zadatakObjave(env, tenant) });
    return json({ ok: true, zadatak: t });
  }
  if (m === 'GET' && putanja === '/api/cjenik/parra.csv') return csv('parra-stavke.csv', parraCsv((await pregledCjenika(env, tenant)).stavke));

  // ---- Kampanje ----
  if (m === 'GET' && putanja === '/api/kampanje') return json(await pregledKampanja(env, tenant));
  if (m === 'POST' && putanja === '/api/kampanje') {
    const x = await predloziKampanju(env, tenant, body, 'ti');
    await zapis('kampanja_prijedlog', 'kampanje', x.id, { naziv: body.naziv, strop: body.strop });
    return json(x);
  }
  if (m === 'POST' && (r = /^\/api\/kampanje\/([\w-]+)\/(odluka|pokreni|pauziraj)$/.exec(putanja))) {
    const [, id, radnja] = r;
    if (radnja === 'pokreni') { await pokreniKampanju(env, tenant, id); await zapis('kampanja_pokrenuta', 'kampanje', id, null); return json({ ok: true }); }
    if (radnja === 'pauziraj') { await pauzirajKampanju(env, tenant, id); await zapis('kampanja_pauzirana', 'kampanje', id, null); return json({ ok: true }); }
    const x = await odluciKampanju(env, tenant, id, body, u.id);
    await env.DB.batch([audit(env, u, tenant, `kampanja_${body.odluka}`, 'kampanje', id, { status: x.prije }, { status: x.status, komentar: body.komentar, strop: body.strop })]);
    if (body.odluka === 'vrati') {
      const t = await zadajIPokreni({ env, u, tenant, agent: 'marketing', h, zovi,
        opis: `Vlasnik je vratio prijedlog kampanje ${id} s komentarom: ${String(body.komentar).slice(0, 1200)}\nPročitaj kampanju (dohvati_kampanje) i predloži novu, poboljšanu; staru ne mijenjaj.` });
      return json({ ok: true, zadatak: t });
    }
    return json({ ok: true });
  }
  if (m === 'POST' && putanja === '/api/oglasi/budzet') {
    const x = await postaviBudzet(env, tenant, body || {});
    await env.DB.batch([audit(env, u, tenant, 'oglasni_budzet', 'oglasni_budzet', tenant, x.prije, x.poslije)]);
    return json({ ok: true, ...x.poslije });
  }
  if (m === 'POST' && putanja === '/api/oglasi/provjeri') return json({ kanali: await provjeriSpajanja(env) });
  if (m === 'POST' && putanja === '/api/oglasi/zaustavi') {
    const x = await zaustaviSve(env, tenant);
    await zapis('oglasi_zaustavljeni', 'kampanje', tenant, x);
    return json({ ok: true, ...x });
  }
  if (m === 'POST' && (r = /^\/api\/kampanje\/([\w-]+)\/(zahtjev|rucno)$/.exec(putanja))) {
    if (r[2] === 'zahtjev') { await odluciZahtjev(env, tenant, r[1], !!body?.prihvati); await zapis(body?.prihvati ? 'kampanja_zahtjev_prihvacen' : 'kampanja_zahtjev_odbacen', 'kampanje', r[1], null); }
    else { await rucniRezultati(env, tenant, r[1], body || {}); await zapis('kampanja_rucni_rezultati', 'kampanje', r[1], { status: body?.status, potroseno: body?.potroseno }); }
    return json({ ok: true });
  }
  if (m === 'POST' && putanja === '/api/kampanje/osvjezi') { const n = await osvjeziKampanje(env, tenant); return json({ ok: true, kampanja: n, podeseno: oglasiPodeseni(env) }); }
  if (m === 'GET' && putanja === '/api/kampanje/google.csv') return csv('google-ads-konverzije.csv', await googleCsv(env, tenant));

  // ---- Izvještaji agenata ----
  if (m === 'GET' && putanja === '/api/izvjestaji') {
    const agent = q.get('agent');
    const sql = `SELECT id, agent, kad, naslov FROM izvjestaji WHERE tenant_id = ?${agent ? ' AND agent = ?' : ''} ORDER BY kad DESC LIMIT 100`;
    const { results } = await env.DB.prepare(sql).bind(...(agent ? [tenant, agent] : [tenant])).all();
    return json({ izvjestaji: results });
  }

  // ---- Pregledi vođeni zaključcima i konkurencija ----
  if (m === 'GET' && putanja === '/api/pregledi') {
    const vrsta = q.get('vrsta') || 'tjedni';
    if (!VRSTE_PREGLEDA.includes(vrsta)) return greska('Nepoznata vrsta pregleda', 400);
    return json({ vrsta, pregledi: await zadnjiPregledi(env, tenant, vrsta, 2) });
  }
  // ---- Nabava: stranice dobavljača koje agent dnevno provjerava ----
  if (m === 'GET' && putanja === '/api/nabava') return json(await pregledNabave(env, tenant));
  if (m === 'POST' && putanja === '/api/nabava/stranice') {
    const x = await dodajStranicu(env, tenant, body);
    await zapis('nabava_stranica_dodana', 'nabava_stranice', x.id, { naziv: x.naziv, url: x.url });
    return json(x);
  }
  if (m === 'POST' && (r = /^\/api\/nabava\/stranice\/([\w-]+)\/ukloni$/.exec(putanja))) {
    const x = await ukloniStranicu(env, tenant, r[1]);
    await zapis('nabava_stranica_uklonjena', 'nabava_stranice', r[1], x);
    return json({ ok: true });
  }
  if (m === 'POST' && (r = /^\/api\/nabava\/novosti\/([\w-]+)$/.exec(putanja))) return json(await stanjeNovosti(env, tenant, r[1], body?.stanje));
  // Račun dobavljača: izvršitelj ga pročita i predloži ulaze; skladište se mijenja tek kad vlasnik potvrdi.
  if (m === 'POST' && putanja === '/api/nabava/racun') {
    if (!env.EXEC || !env.INTERNI_KLJUC) return greska('Izvršitelj nije spojen.', 503);
    if (JSON.stringify(body || {}).length > 4 * 1024 * 1024) return greska('Datoteka je prevelika', 413);
    const odg = await env.EXEC.fetch('https://izvrsitelj/racun', { method: 'POST', headers: { 'content-type': 'application/json', 'x-interni-kljuc': env.INTERNI_KLJUC },
      body: JSON.stringify({ tenant, data: body?.data, tip: body?.tip }) });
    const d = await odg.json().catch(() => ({}));
    if (!odg.ok) return greska(d.greska || `Izvršitelj: greška ${odg.status}`, odg.status === 403 ? 502 : odg.status);
    if (d.status === 'ceka') await zapis('nabava_racun_ucitan', 'nabava_racuni', d.id, { stavki: d.stavki });
    return json(d);
  }
  if (m === 'POST' && (r = /^\/api\/nabava\/racuni\/([\w-]+)\/(knjizi|odbaci)$/.exec(putanja))) {
    const tko = `user:${u.id}`;
    const x = r[2] === 'knjizi' ? await knjiziRacun(env, tenant, r[1], body?.stavke, tko) : await odbaciRacun(env, tenant, r[1], tko);
    await zapis(r[2] === 'knjizi' ? 'nabava_racun_knjizen' : 'nabava_racun_odbacen', 'nabava_racuni', r[1], r[2] === 'knjizi' ? { upisano: x.upisano } : null);
    return json(x);
  }
  if (m === 'POST' && putanja === '/api/nabava/provjeri') {
    const x = await zovi('/nabava', {});
    if (!x.ok) return greska(x.greska, x.status || 502);
    await zapis('nabava_provjera_zatrazena', 'nabava_stranice', tenant, null);
    return json({ ok: true, pokretanje_id: x.pokretanje_id });
  }
  if (m === 'GET' && putanja === '/api/konkurencija') return json(await pregledKonkurencije(env, tenant));
  if (m === 'POST' && putanja === '/api/konkurencija') {
    const x = await dodajKonkurenta(env, tenant, body);
    await zapis('konkurent_dodan', 'konkurenti', x.id, { naziv: String(body.naziv).slice(0, 120) });
    return json(x);
  }
  if (m === 'POST' && (r = /^\/api\/konkurencija\/([\w-]+)$/.exec(putanja))) {
    const x = await postaviStanje(env, tenant, r[1], body?.stanje);
    await zapis('konkurent_stanje', 'konkurenti', x.id, { prije: x.prije, stanje: x.stanje });
    return json(x);
  }

  // ---- Dopune uputa agentima (temelj ostaje u repozitoriju) ----
  if (m === 'GET' && putanja === '/api/upute') return json(await citajUpute(env, tenant));
  if (m === 'POST' && putanja === '/api/upute') {
    const x = await spremiUputu(env, tenant, body?.agent, body?.tekst);
    await env.DB.batch([audit(env, u, tenant, 'upute_spremljene', 'upute', String(body.agent), { tekst: x.prije.slice(0, 2000) }, { tekst: x.poslije.slice(0, 2000) })]);
    return json({ ok: true });
  }

  // ---- Konekcije i prekidači ----
  if (m === 'GET' && putanja === '/api/konekcije') return json(await konekcije(env, tenant));
  if (m === 'POST' && putanja === '/api/postavke') {
    const dopustene = { nacrti: 'boolean', raspored: 'boolean', limit_usd: 'number' };
    const red = await env.DB.prepare(`SELECT postavke_json FROM tenants WHERE id = ?`).bind(tenant).first();
    let p = {};
    try { p = JSON.parse(red?.postavke_json || '{}'); } catch { p = {}; }
    const prije = {};
    for (const [k, v] of Object.entries(body)) {
      if (typeof v !== dopustene[k]) return greska(`Nepoznata postavka: ${k}`);
      if (k === 'limit_usd' && !(v >= 0 && v <= 500)) return greska('Limit: 0 do 500 USD');
      prije[k] = p[k] ?? null; p[k] = v;
    }
    await env.DB.batch([
      env.DB.prepare(`UPDATE tenants SET postavke_json = ? WHERE id = ?`).bind(JSON.stringify(p), tenant),
      audit(env, u, tenant, 'postavke', 'tenants', tenant, prije, body),
    ]);
    return json({ ok: true });
  }
  if (m === 'POST' && putanja === '/api/upiti/nacrti') {
    const x = await zovi('/nacrti', {});
    return x.ok ? json({ ok: true }) : greska(x.greska, x.status);
  }
  return null;
}

/** Cron 7,37: leadovi, prijedlozi stranica, kampanje, brojke o webu, konverzije i čišćenje starih upita. */
export async function cronV3(env) {
  const tenant = env.WEB_ZAKUPAC || env.PARRA_ZAKUPAC || 'piccolini';
  const korak = async (ime, fn) => { try { await fn(); } catch (e) { console.error(ime, String(e.message || e)); } };
  await korak('leadovi', () => uskladiLeadove(env, tenant));
  await korak('stari upiti', () => obrisiStare(env, tenant));
  if (githubPodesen(env)) await korak('pr', () => sinkronizirajPr(env, tenant));
  await korak('kampanje', () => osvjeziKampanje(env, tenant));
  await korak('vođenje oglasa', () => vodiKampanje(env, tenant));
  await korak('web', () => osvjeziWebove(env, tenant, { najvise: 2 }));
  await korak('konverzije', () => javiKonverzije(env, tenant));
}
