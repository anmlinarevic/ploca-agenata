/* Leadovi: svaki upit ili poruka od prvog klika do uplate. Lead nema imena, e-maila ni telefona: kontakt ostaje u
 * kanalu (Gmail, Instagram…), a ovdje su broj L-xxxx, kanal, izvor, stadij i iznosi. Sve su pravila, bez AI-ja. */

export const KANALI = ['web', 'email', 'instagram', 'facebook', 'whatsapp', 'tiktok', 'telefon', 'osobno', 'ostalo'];
export const STADIJI = ['novo', 'odgovoreno', 'ponuda', 'prihvaceno', 'placeno', 'izgubljen'];
export const RAZLOZI = ['cijena', 'termin', 'nema_odgovora', 'drugi_ponudac', 'ne_radimo', 'ostalo'];
const RANG = { novo: 0, odgovoreno: 1, ponuda: 2, prihvaceno: 3, placeno: 4 };
const ATR_POLJA = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid', 'ttclid', 'ad_id', 'referrer', 'landing'];

const sada = () => new Date().toISOString();
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
const parse = (s) => { try { return s == null ? null : JSON.parse(s); } catch { return null; } };

/** Propušta samo poznata polja atribucije (bez osobnih podataka), skraćena. */
export function cistaAtribucija(a, dubina = 0) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) return {};
  const out = {};
  for (const k of ATR_POLJA) {
    let v = a[k];
    if (typeof v !== 'string' || !v) continue;
    v = v.trim().slice(0, 200);
    // Identifikatori klika dolaze iz adrese koju posjetitelj može upisati sam: samo njihovi znakovi (idu i u CSV i Meti).
    if (['gclid', 'fbclid', 'ttclid', 'ad_id'].includes(k) && !/^[\w-]+$/.test(v)) continue;
    if (k === 'referrer') { try { v = new URL(v).hostname; } catch { v = v.replace(/[^a-z0-9.-]/gi, '').slice(0, 100); } }
    if (k === 'landing') { try { v = new URL(v, 'https://x.invalid').pathname; } catch { v = '/'; } }
    if (/@|\+?\d[\d\s/-]{8,}\d/.test(v) && !['gclid', 'fbclid', 'ttclid', 'ad_id'].includes(k)) continue;
    if (v) out[k] = v;
  }
  if (dubina === 0 && a.prvi && typeof a.prvi === 'object') {
    const p = cistaAtribucija(a.prvi, 1);
    if (Object.keys(p).length) out.prvi = p;
  }
  return out;
}

/** Kratka oznaka izvora iz atribucije: oglas ima prednost, zatim utm_source, zatim s koje je stranice došao. */
export function izvorIz(a = {}) {
  const x = { ...(a.prvi || {}), ...a };
  const placeno = /^(paid|cpc|ppc|ads?|paid_social)$/i.test(x.utm_medium || '');
  if (x.gclid) return 'google-oglas';
  if (x.ad_id || (placeno && /meta|facebook|instagram|fb|ig/i.test(x.utm_source || ''))) return 'meta-oglas';
  if (placeno && x.utm_source) return `${x.utm_source.toLowerCase()}-oglas`;
  if (x.utm_source) return x.utm_source.toLowerCase().slice(0, 40);
  const r = (x.referrer || '').toLowerCase();
  if (/(^|\.)google\./.test(r)) return 'google';
  if (/instagram/.test(r)) return 'instagram';
  if (/facebook|fb\.me/.test(r)) return 'facebook';
  if (/tiktok/.test(r)) return 'tiktok';
  if (/chatgpt|openai|perplexity|claude\.ai|gemini|copilot/.test(r)) return 'ai-asistent';
  if (r && !/piccoliniplay\.hr$/.test(r)) return r.slice(0, 40);
  if (x.fbclid) return 'facebook';
  if (x.ttclid) return 'tiktok';
  return 'izravno';
}

async function sljedeciBroj(env, tenant) {
  const r = await one(env, `SELECT id FROM leadovi WHERE tenant_id = ? ORDER BY length(id) DESC, id DESC LIMIT 1`, tenant);
  return `L-${String(r ? parseInt(r.id.slice(2), 10) + 1 : 1).padStart(4, '0')}`;
}

/** Kampanja po ad_id (Meta) ili utm_campaign. */
async function nadiKampanju(env, tenant, a) {
  const x = { ...(a.prvi || {}), ...a };
  if (x.ad_id) {
    const r = await one(env, `SELECT id FROM kampanje WHERE tenant_id = ? AND json_extract(meta_json, '$.ad') = ?`, tenant, x.ad_id);
    if (r) return r.id;
  }
  if (x.utm_campaign) return (await one(env, `SELECT id FROM kampanje WHERE tenant_id = ? AND utm_campaign = ?`, tenant, x.utm_campaign))?.id ?? null;
  return null;
}

const dogadaj = (env, tenant, id, sto, tko = 'sustav', kad = sada()) =>
  env.DB.prepare(`INSERT INTO lead_dogadaji (tenant_id, lead_id, kad, sto, tko) VALUES (?, ?, ?, ?, ?)`).bind(tenant, id, kad, sto.slice(0, 300), tko);

export async function napraviLead(env, tenant, { kanal, usluga = 'ostalo', upitId = null, atribucija = {}, kreirano = sada(), tko = 'sustav', izvor = null }) {
  if (!KANALI.includes(kanal)) throw new Error('Nepoznat kanal');
  const a = cistaAtribucija(atribucija);
  const iz = izvor || (Object.keys(a).length ? izvorIz(a) : kanal);
  const kampanja = await nadiKampanju(env, tenant, a);
  const id = await sljedeciBroj(env, tenant);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO leadovi (tenant_id, id, kanal, usluga, stadij, izvor, atribucija_json, kampanja_id, upit_id, stadij_at, kreirano, azurirano)
      VALUES (?, ?, ?, ?, 'novo', ?, ?, ?, ?, ?, ?, ?)`).bind(tenant, id, kanal, ['igraonica', 'sivanje'].includes(usluga) ? usluga : 'ostalo', iz,
      Object.keys(a).length ? JSON.stringify(a) : null, kampanja, upitId, kreirano, kreirano, sada()),
    dogadaj(env, tenant, id, `Novi lead: ${kanal}, izvor ${iz}`, tko, kreirano),
  ]);
  return id;
}

/** Stranica upit šalje s retkom "Atribucija: utm_source=meta; fbclid=…" i "Kako ste saznali za nas: …". */
export function atribucijaIzTeksta(t) {
  const redak = /^Atribucija:\s*(.+)$/m.exec(t || '')?.[1];
  const a = {};
  if (redak) for (const dio of redak.split(';')) {
    const i = dio.indexOf('=');
    if (i <= 0) continue;
    const k = dio.slice(0, i).trim(), v = dio.slice(i + 1).trim();
    if (k.startsWith('prvi_')) (a.prvi ||= {})[k.slice(5)] = v; else a[k] = v;
  }
  const rekao = /^Kako ste saznali za nas:\s*(.+)$/m.exec(t || '')?.[1]?.trim();
  const prema = { instagram: 'instagram', facebook: 'facebook', 'google pretraga': 'google', preporuka: 'preporuka', ostalo: null };
  const izRijeci = rekao ? (/asistent/i.test(rekao) ? 'ai-asistent' : prema[rekao.toLowerCase()] ?? null) : null;
  return { atribucija: cistaAtribucija(a), rekao: izRijeci };
}

const PONUDA = /^ponuda[\s_-]*(?:br\.?[\s_-]*)?([0-9]+(?:[-/.][0-9]+)*)/i;
const norm = (s) => String(s || '').replace(/[/._\s]+/g, '-');

/** Novi stadij iz svega što znamo; ručno postavljen stadij se ne vraća unatrag. Čista funkcija. */
export function izracunajStadij({ lead, oznaka = null, poruke = [], ponuda = null }) {
  const nase = poruke.filter((p) => p.od === 'mi');
  const prilog = (p, re) => (p.prilozi || []).some((x) => re.test(x));
  let s = 'novo';
  if (nase.length) s = 'odgovoreno';
  if (ponuda || nase.some((p) => prilog(p, /^ponuda/i))) s = 'ponuda';
  if (oznaka === 'dogovoreno' || nase.some((p) => prilog(p, /^ra[cč]un/i)) || ponuda?.status === 'Accepted' || ponuda?.racuni) s = 'prihvaceno';
  if (oznaka === 'uplaceno' || (ponuda?.placeno ?? 0) > 0) s = 'placeno';
  const otpalo = oznaka === 'otpalo' || (['Denied', 'Expired'].includes(ponuda?.status) && s !== 'placeno');
  if (otpalo) return 'izgubljen';
  if (lead.rucni_stadij) {
    if (lead.stadij === 'izgubljen') return (RANG[s] ?? 0) >= RANG.prihvaceno ? s : 'izgubljen';
    return RANG[s] > RANG[lead.stadij] ? s : lead.stadij;
  }
  return s;
}

/** Stvara leadove za nove upite i osvježava stadije. Poziva se nakon Gmaila, Parre i pri otvaranju stranice. */
export async function uskladiLeadove(env, tenant) {
  const [upiti, poruke, leadovi, ponude] = await Promise.all([
    all(env, `SELECT id, usluga, oznaka, kanal, zadnja_aktivnost FROM upiti WHERE tenant_id = ? AND obrisan IS NULL`, tenant),
    all(env, `SELECT upit_id, od, kad, tekst, prilozi_json FROM upit_poruke WHERE tenant_id = ? ORDER BY kad`, tenant),
    all(env, `SELECT * FROM leadovi WHERE tenant_id = ?`, tenant),
    all(env, `SELECT broj, status, iznos, placeno, racuni_json FROM parra_ponude WHERE tenant_id = ?`, tenant),
  ]);
  const poUpitu = new Map();
  for (const p of poruke) poUpitu.set(p.upit_id, [...(poUpitu.get(p.upit_id) || []), { ...p, prilozi: parse(p.prilozi_json) || [] }]);
  const ponudaPoBroju = new Map(ponude.map((p) => [norm(p.broj), { ...p, racuni: (parse(p.racuni_json) || []).length }]));
  const leadPoUpitu = new Map(leadovi.filter((l) => l.upit_id).map((l) => [l.upit_id, l]));
  let novih = 0, promjena = 0;

  for (const u of upiti) {
    const pp = poUpitu.get(u.id) || [];
    if (!pp.length) continue;
    let lead = leadPoUpitu.get(u.id);
    if (u.oznaka === 'nije_upit') {
      if (lead) await env.DB.batch([
        env.DB.prepare(`DELETE FROM lead_dogadaji WHERE tenant_id = ? AND lead_id = ?`).bind(tenant, lead.id),
        env.DB.prepare(`DELETE FROM leadovi WHERE tenant_id = ? AND id = ?`).bind(tenant, lead.id),
      ]);
      continue;
    }
    const obrazac = pp.find((p) => p.od === 'obrazac');
    const web = obrazac ? atribucijaIzTeksta(obrazac.tekst) : null;
    if (!lead) {
      const kanal = u.kanal && u.kanal !== 'email' ? u.kanal : obrazac ? 'web' : 'email';
      const ima = web && Object.keys(web.atribucija).length;
      const id = await napraviLead(env, tenant, { kanal, usluga: u.usluga, upitId: u.id, atribucija: web?.atribucija, kreirano: pp[0].kad, izvor: ima ? null : web?.rekao ?? null });
      lead = await one(env, `SELECT * FROM leadovi WHERE tenant_id = ? AND id = ?`, tenant, id);
      novih++;
    }
    let broj = lead.ponuda_broj;
    if (!broj) {
      for (const p of pp.filter((x) => x.od === 'mi')) {
        const m = p.prilozi.map((n) => PONUDA.exec(n)).find(Boolean);
        if (m) { const b = norm(m[1]); broj = ponudaPoBroju.has(b) ? ponudaPoBroju.get(b).broj : m[1]; break; }
      }
    }
    const ponuda = broj ? ponudaPoBroju.get(norm(broj)) ?? null : null;
    const prviNas = pp.find((p) => p.od === 'mi');
    promjena += await primijeni(env, tenant, lead, {
      stadij: izracunajStadij({ lead, oznaka: u.oznaka, poruke: pp, ponuda }),
      ponuda_broj: broj ?? null,
      vrijednost: ponuda?.iznos ?? lead.vrijednost,
      placeno: ponuda?.placeno ?? lead.placeno,
      prvi_odgovor_at: lead.prvi_odgovor_at ?? prviNas?.kad ?? null,
    });
  }

  // Leadovi bez upita (ručni) prate samo povezanu ponudu.
  for (const lead of leadovi.filter((l) => !l.upit_id && l.ponuda_broj)) {
    const ponuda = ponudaPoBroju.get(norm(lead.ponuda_broj));
    if (!ponuda) continue;
    promjena += await primijeni(env, tenant, lead, {
      stadij: izracunajStadij({ lead, ponuda }), vrijednost: ponuda.iznos ?? lead.vrijednost, placeno: ponuda.placeno ?? lead.placeno,
    });
  }
  return { novih, promjena };
}

async function primijeni(env, tenant, lead, n) {
  const polja = Object.entries(n).filter(([k, v]) => (v ?? null) !== (lead[k] ?? null));
  if (!polja.length) return 0;
  const naredbe = [env.DB.prepare(`UPDATE leadovi SET ${polja.map(([k]) => `${k} = ?`).join(', ')}, azurirano = ?${n.stadij !== lead.stadij ? ', stadij_at = ?' : ''} WHERE tenant_id = ? AND id = ?`)
    .bind(...polja.map(([, v]) => v ?? null), sada(), ...(n.stadij !== lead.stadij ? [sada()] : []), tenant, lead.id)];
  if (n.stadij && n.stadij !== lead.stadij) naredbe.push(dogadaj(env, tenant, lead.id, `Stadij: ${lead.stadij} → ${n.stadij}`));
  await env.DB.batch(naredbe);
  return n.stadij && n.stadij !== lead.stadij ? 1 : 0;
}

export async function rucniLead(env, tenant, tijelo, userId) {
  const kanal = tijelo.kanal;
  if (!['tiktok', 'telefon', 'osobno', 'instagram', 'facebook', 'whatsapp', 'email', 'ostalo'].includes(kanal)) throw new Error('Nepoznat kanal');
  const izvor = tijelo.izvor ? String(tijelo.izvor).toLowerCase().replace(/[^a-z0-9čćžšđ -]/g, '').slice(0, 40) : null;
  return napraviLead(env, tenant, { kanal, usluga: tijelo.usluga, izvor, tko: `user:${userId}` });
}

export async function urediLead(env, tenant, id, tijelo, userId) {
  const lead = await one(env, `SELECT * FROM leadovi WHERE tenant_id = ? AND id = ?`, tenant, id);
  if (!lead) throw new Error('Lead ne postoji');
  const n = {};
  if ('stadij' in tijelo) {
    if (!STADIJI.includes(tijelo.stadij)) throw new Error('Nepoznat stadij');
    n.stadij = tijelo.stadij; n.rucni_stadij = 1;
    if (tijelo.stadij === 'izgubljen') {
      if (!RAZLOZI.includes(tijelo.razlog)) throw new Error(`Razlog: ${RAZLOZI.join(', ')}`);
      n.razlog_gubitka = tijelo.razlog;
    } else n.razlog_gubitka = null;
  }
  if ('ponuda_broj' in tijelo) {
    const b = String(tijelo.ponuda_broj || '').trim().slice(0, 30);
    if (b && !/^[0-9]+([-/.][0-9]+)*$/.test(b)) throw new Error('Broj ponude: npr. 12-1-1');
    n.ponuda_broj = b || null;
  }
  for (const k of ['vrijednost', 'placeno']) {
    if (!(k in tijelo)) continue;
    const v = tijelo[k] === '' || tijelo[k] == null ? null : +tijelo[k];
    if (v != null && !(v >= 0 && v < 100000)) throw new Error(`${k}: broj od 0`);
    n[k] = v;
  }
  if (!Object.keys(n).length) throw new Error('Nema promjena');
  await env.DB.batch([
    env.DB.prepare(`UPDATE leadovi SET ${Object.keys(n).map((k) => `${k} = ?`).join(', ')}, azurirano = ?, stadij_at = CASE WHEN ? IS NOT NULL THEN ? ELSE stadij_at END WHERE tenant_id = ? AND id = ?`)
      .bind(...Object.values(n), sada(), n.stadij ?? null, sada(), tenant, id),
    dogadaj(env, tenant, id, n.stadij ? `Stadij ručno: ${n.stadij}${n.razlog_gubitka ? ` (${n.razlog_gubitka})` : ''}` : 'Ručna izmjena', `user:${userId}`),
  ]);
  return { prije: lead, poslije: n };
}

/** Sve za stranicu Leadovi (i za agente, jer nema osobnih podataka). */
export async function pregledLeadova(env, tenant, { od = null, do: doD = null, limit = 300 } = {}) {
  const uvjeti = ['l.tenant_id = ?'], args = [tenant];
  if (od) { uvjeti.push('l.kreirano >= ?'); args.push(`${od}T00:00:00.000Z`); }
  if (doD) { uvjeti.push('l.kreirano <= ?'); args.push(`${doD}T23:59:59.999Z`); }
  const redovi = await all(env, `SELECT l.id, l.kanal, l.usluga, l.stadij, l.razlog_gubitka, l.izvor, l.kampanja_id, l.upit_id, l.ponuda_broj,
      l.vrijednost, l.placeno, l.prvi_odgovor_at, l.stadij_at, l.kreirano, k.naziv AS kampanja
    FROM leadovi l LEFT JOIN kampanje k ON k.tenant_id = l.tenant_id AND k.id = l.kampanja_id
    WHERE ${uvjeti.join(' AND ')} ORDER BY l.kreirano DESC`, ...args);
  const troskovi = new Map((await all(env, `SELECT id, potroseno FROM kampanje WHERE tenant_id = ?`, tenant)).map((r) => [r.id, r.potroseno]));
  const zbroji = (kljuc) => {
    const m = new Map();
    for (const l of redovi) {
      const k = l[kljuc] || '—';
      const x = m.get(k) || { [kljuc]: k, leadova: 0, placenih: 0, prihod: 0 };
      x.leadova++;
      if (l.stadij === 'placeno') { x.placenih++; x.prihod += l.placeno || l.vrijednost || 0; }
      m.set(k, x);
    }
    return [...m.values()].sort((a, b) => b.leadova - a.leadova);
  };
  const kampanje = zbroji('kampanja_id').filter((x) => x.kampanja_id !== '—')
    .map((x) => ({ ...x, naziv: redovi.find((l) => l.kampanja_id === x.kampanja_id)?.kampanja, trosak: troskovi.get(x.kampanja_id) ?? 0 }));
  // Lijevak: koliko je leadova barem došlo do svakog stadija (izgubljeni broje do zadnjeg poznatog).
  const dosegao = (s) => redovi.filter((l) => (l.stadij === 'izgubljen' ? (s === 'novo' || (s === 'odgovoreno' && l.prvi_odgovor_at) || (s === 'ponuda' && l.ponuda_broj)) : RANG[l.stadij] >= RANG[s])).length;
  const odgovori = redovi.filter((l) => l.prvi_odgovor_at).map((l) => (Date.parse(l.prvi_odgovor_at) - Date.parse(l.kreirano)) / 3600000).filter((h) => h >= 0).sort((a, b) => a - b);
  return {
    ukupno: redovi.length,
    lijevak: Object.keys(RANG).map((s) => ({ stadij: s, broj: dosegao(s) })),
    izgubljeno: redovi.filter((l) => l.stadij === 'izgubljen').length,
    prihod: redovi.filter((l) => l.stadij === 'placeno').reduce((s, l) => s + (l.placeno || l.vrijednost || 0), 0),
    medijanOdgovoraSati: odgovori.length ? Math.round(odgovori[Math.floor((odgovori.length - 1) / 2)] * 10) / 10 : null,
    poIzvoru: zbroji('izvor'),
    poKanalu: zbroji('kanal'),
    poKampanji: kampanje,
    leadovi: redovi.slice(0, limit),
  };
}

export async function detaljLeada(env, tenant, id) {
  const l = await one(env, `SELECT * FROM leadovi WHERE tenant_id = ? AND id = ?`, tenant, id);
  if (!l) return null;
  const dogadaji = await all(env, `SELECT kad, sto, tko FROM lead_dogadaji WHERE tenant_id = ? AND lead_id = ? ORDER BY kad`, tenant, id);
  const ponuda = l.ponuda_broj ? await one(env, `SELECT broj, status, iznos, placeno, datum_ponude, isporuka_od FROM parra_ponude WHERE tenant_id = ? AND broj = ?`, tenant, l.ponuda_broj) : null;
  const { tenant_id, atribucija_json, ...ostalo } = l;
  return { ...ostalo, atribucija: parse(atribucija_json), dogadaji, ponuda };
}
