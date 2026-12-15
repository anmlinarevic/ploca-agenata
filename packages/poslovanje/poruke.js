/* Upiti s Instagrama, Messengera i WhatsAppa: primanje (webhook), slanje odgovora na klik vlasnika i nacrti.
 * Poruke ulaze u iste tablice kao i mail (upiti, upit_poruke); lead se stvara odmah, s oglasom ako je stigao referral. */
import { napraviLead } from './leadovi.js';

export const ROK_ODGOVORA_MS = 24 * 3600000;       // Meta: odgovor slobodnim tekstom samo 24 h od zadnje poruke kupca
const OSNOVA = 'https://graph.facebook.com';
const VERZIJA = 'v25.0';
const sada = () => new Date().toISOString();
const rez = (s, n) => String(s ?? '').slice(0, n);
const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
const osnova = (env) => `${(env.META_URL || OSNOVA).replace(/\/$/, '')}/${env.META_VERZIJA || VERZIJA}`;

export class GreskaPoruke extends Error {}

/** Kratak, siguran id (slova, brojke, _ i -) iz proizvoljnog id-a mreže. */
export async function kratkiId(predmetak, s) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s)));
  return `${predmetak}-${[...new Uint8Array(h)].slice(0, 14).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export const uslugaIzTeksta = (t) => {
  const s = String(t || '').toLowerCase();
  if (/igraonic|softplay|soft play|proslav|rođendan|rodjendan|krštenj|krstenj|najam/.test(s)) return 'igraonica';
  if (/banner|banere|girland|jastu|šiv|siv|\bslova\b|imenom/.test(s)) return 'sivanje';
  return 'ostalo';
};

/** Potpis Metinog webhooka: sha256 HMAC sirovog tijela s tajnom aplikacije. */
export async function provjeriPotpis(tijelo, zaglavlje, tajna) {
  if (!tajna || !zaglavlje?.startsWith('sha256=')) return false;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(tajna), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = [...new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(tijelo)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const a = sig, b = zaglavlje.slice(7);
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const atributi = (referral) => (referral?.ad_id || referral?.source_id
  ? { utm_source: 'meta', utm_medium: 'paid', ad_id: String(referral.ad_id || referral.source_id) } : {});

/** Pretvara Metin webhook u jedinstvene događaje. Čista funkcija. */
export function dogadajiWebhooka(tijelo) {
  const out = [];
  const objekt = tijelo?.object;
  for (const e of Array.isArray(tijelo?.entry) ? tijelo.entry : []) {
    if (objekt === 'page' || objekt === 'instagram') {
      const kanal = objekt === 'page' ? 'facebook' : 'instagram';
      for (const m of [...(e.messaging || []), ...(e.standby || [])]) {
        const nas = !!m.message?.is_echo;
        const drugi = nas ? m.recipient?.id : m.sender?.id;
        if (!drugi) continue;
        const referral = m.referral || m.message?.referral || m.postback?.referral || null;
        const tekst = m.message?.text || (m.message?.attachments?.length ? '[privitak]' : m.postback?.title || '');
        if (!tekst && !referral) continue;
        out.push({ kanal, stranica: String(e.id), sugovornik: String(drugi), od: nas ? 'mi' : 'kupac', tekst, mid: m.message?.mid || `${m.timestamp}-${drugi}`, kad: new Date(Number(m.timestamp) || Date.now()).toISOString(), referral });
      }
    } else if (objekt === 'whatsapp_business_account') {
      for (const ch of e.changes || []) {
        const v = ch.value || {};
        const telefonId = v.metadata?.phone_number_id;
        for (const p of v.messages || []) {
          out.push({ kanal: 'whatsapp', stranica: String(telefonId), sugovornik: String(p.from), od: 'kupac', tekst: p.text?.body || `[${p.type || 'poruka'}]`, mid: p.id, kad: new Date(Number(p.timestamp) * 1000 || Date.now()).toISOString(), referral: p.referral || null });
        }
        for (const p of v.message_echoes || []) {
          out.push({ kanal: 'whatsapp', stranica: String(telefonId), sugovornik: String(p.to), od: 'mi', tekst: p.text?.body || `[${p.type || 'poruka'}]`, mid: p.id, kad: new Date(Number(p.timestamp) * 1000 || Date.now()).toISOString(), referral: null });
        }
      }
    }
  }
  return out;
}

const NAZIV = { instagram: 'Instagram poruka', facebook: 'Messenger poruka', whatsapp: 'WhatsApp poruka' };

/** Upis događaja u upite; vraća broj novih poruka. */
export async function primiDogadaje(env, tenant, dogadaji) {
  let n = 0;
  for (const d of dogadaji.slice(0, 100)) {
    const id = await kratkiId(d.kanal.slice(0, 2), `${d.stranica}:${d.sugovornik}`);
    const stari = await one(env, `SELECT obrisan, usluga FROM upiti WHERE tenant_id = ? AND id = ?`, tenant, id);
    if (stari?.obrisan) continue;
    const u = uslugaIzTeksta(d.tekst);
    const usluga = stari && stari.usluga !== 'ostalo' ? stari.usluga : u;
    await env.DB.prepare(
      `INSERT INTO upiti (tenant_id, id, predmet, usluga, telefon, zadnja_aktivnost, kanal, vanjski_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (tenant_id, id) DO UPDATE SET usluga = excluded.usluga, zadnja_aktivnost = max(zadnja_aktivnost, excluded.zadnja_aktivnost)`,
    ).bind(tenant, id, NAZIV[d.kanal], usluga, d.kanal === 'whatsapp' ? `+${d.sugovornik}`.slice(0, 20) : null, d.kad, d.kanal, `${d.stranica}:${d.sugovornik}`).run();
    if (d.tekst) {
      const r = await env.DB.prepare(`INSERT OR IGNORE INTO upit_poruke (tenant_id, id, upit_id, od, kad, tekst, prilozi_json) VALUES (?, ?, ?, ?, ?, ?, '[]')`)
        .bind(tenant, await kratkiId('m', d.mid), id, d.od, d.kad, rez(d.tekst, 4000)).run();
      n += r.meta.changes || 0;
    }
    // Lead odmah: s referralom oglasa, ako postoji. Ponovna poruka ne stvara novi.
    if (d.od === 'kupac' && !(await one(env, `SELECT 1 AS x FROM leadovi WHERE tenant_id = ? AND upit_id = ?`, tenant, id))) {
      await napraviLead(env, tenant, { kanal: d.kanal, usluga, upitId: id, atribucija: atributi(d.referral), kreirano: d.kad });
    }
  }
  return n;
}

async function zovi(env, url, opcije) {
  const r = await fetch(url, opcije);
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) throw new GreskaPoruke(`Meta: ${d.error?.message || `greška ${r.status}`}`.slice(0, 300));
  return d;
}

/** Token stranice preko tokena korisnika sustava; za Instagram se prvo nađe stranica povezana s IG računom. */
async function stranicaZa(env, kanal, id) {
  const zag = { headers: { authorization: `Bearer ${env.META_TOKEN}` } };
  if (kanal === 'facebook') return { id, token: (await zovi(env, `${osnova(env)}/${id}?fields=access_token`, zag)).access_token };
  const popis = await zovi(env, `${osnova(env)}/me/accounts?fields=id,access_token,instagram_business_account&limit=100`, zag);
  const s = (popis.data || []).find((x) => String(x.instagram_business_account?.id) === String(id));
  if (!s) throw new GreskaPoruke('Nema stranice povezane s ovim Instagram računom.');
  return { id: s.id, token: s.access_token };
}

export function slanjePodeseno(env, kanal) {
  return kanal === 'whatsapp' ? !!env.WHATSAPP_TOKEN : !!env.META_TOKEN;
}

/** Vlasnik je kliknuo „Pošalji”. Zapisuje ishod u upit_slanja i poruku u nit. */
export async function posaljiPoruku(env, tenant, upitId, userId, tekst) {
  const t = String(tekst || '').trim();
  if (t.length < 2 || t.length > 1000) throw new GreskaPoruke('Poruka: od 2 do 1000 znakova');
  const u = await one(env, `SELECT * FROM upiti WHERE tenant_id = ? AND id = ? AND obrisan IS NULL`, tenant, upitId);
  if (!u) throw new GreskaPoruke('Upit ne postoji');
  if (!['instagram', 'facebook', 'whatsapp'].includes(u.kanal)) throw new GreskaPoruke('Ovaj upit nije s mreže.');
  const zadnjaKupca = await one(env, `SELECT kad FROM upit_poruke WHERE tenant_id = ? AND upit_id = ? AND od = 'kupac' ORDER BY kad DESC LIMIT 1`, tenant, upitId);
  if (!zadnjaKupca || Date.now() - Date.parse(zadnjaKupca.kad) > ROK_ODGOVORA_MS) {
    throw new GreskaPoruke('Prošlo je više od 24 sata od kupčeve poruke, pa Meta ne dopušta slanje. Kopiraj tekst i pošalji iz aplikacije.');
  }
  if (!slanjePodeseno(env, u.kanal)) throw new GreskaPoruke('Slanje nije spojeno (docs/UPUTE-V3.md). Kopiraj tekst i pošalji iz aplikacije.');
  const [izvor, sugovornik] = String(u.vanjski_id).split(':');
  const id = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  const zadnja = await one(env, `SELECT id FROM upit_poruke WHERE tenant_id = ? AND upit_id = ? ORDER BY kad DESC LIMIT 1`, tenant, upitId);
  let greska = null, mid = null;
  try {
    if (u.kanal === 'whatsapp') {
      const d = await zovi(env, `${osnova(env)}/${izvor}/messages`, { method: 'POST', headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'content-type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: sugovornik, type: 'text', text: { body: t } }) });
      mid = d.messages?.[0]?.id;
    } else {
      const s = await stranicaZa(env, u.kanal, izvor);
      const d = await zovi(env, `${osnova(env)}/${s.id}/messages`, { method: 'POST', headers: { authorization: `Bearer ${s.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ recipient: { id: sugovornik }, messaging_type: 'RESPONSE', message: { text: t } }) });
      mid = d.message_id;
    }
  } catch (e) {
    greska = String(e.message || e).slice(0, 300);
  }
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO upit_slanja (tenant_id, id, upit_id, vrsta, prima, predmet, tekst, zadnja_poruka, status, user_id, kreirano, zavrseno, greska) VALUES (?, ?, ?, 'odgovor', ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(tenant, id, upitId, u.kanal, u.predmet || '', t, zadnja?.id || '', greska ? 'greska' : 'poslano', userId, sada(), sada(), greska),
    ...(greska ? [] : [
      env.DB.prepare(`INSERT OR IGNORE INTO upit_poruke (tenant_id, id, upit_id, od, kad, tekst, prilozi_json) VALUES (?, ?, ?, 'mi', ?, ?, '[]')`).bind(tenant, await kratkiId('m', mid || id), upitId, sada(), t),
      env.DB.prepare(`UPDATE upiti SET nacrt = NULL, nacrt_za = NULL, zadnja_aktivnost = ? WHERE tenant_id = ? AND id = ?`).bind(sada(), tenant, upitId),
    ]),
  ]);
  if (greska) throw new GreskaPoruke(greska);
  return { id };
}

/* ---- Nacrti odgovora (agent Upiti) ---- */

const bezKontakata = (s) => String(s || '').replace(/\S+@\S+\.\S+/g, '[e-mail]').replace(/\+?\d[\d\s/().-]{7,}\d/g, '[telefon]');

/** Upiti koji čekaju naš odgovor i nemaju nacrt za zadnju poruku. Bez imena i kontakata. */
export async function upitiZaNacrt(env, tenant, limit = 5) {
  const r = (await env.DB.prepare(
    `SELECT u.id, u.usluga, u.termin, u.kanal, u.ime, p.id AS zadnja, p.kad
     FROM upiti u JOIN upit_poruke p ON p.tenant_id = u.tenant_id AND p.upit_id = u.id
     WHERE u.tenant_id = ? AND u.obrisan IS NULL AND (u.oznaka IS NULL OR u.oznaka NOT IN ('nije_upit', 'otpalo'))
       AND p.kad = (SELECT MAX(kad) FROM upit_poruke WHERE tenant_id = u.tenant_id AND upit_id = u.id)
       AND p.od != 'mi' AND (u.nacrt_za IS NULL OR u.nacrt_za != p.id) AND p.kad >= ?
     ORDER BY p.kad DESC LIMIT ?`,
  ).bind(tenant, new Date(Date.now() - 14 * 86400000).toISOString(), limit).all()).results;
  const out = [];
  for (const u of r) {
    const poruke = (await env.DB.prepare(`SELECT od, kad, tekst FROM upit_poruke WHERE tenant_id = ? AND upit_id = ? ORDER BY kad DESC LIMIT 8`).bind(tenant, u.id).all()).results.reverse();
    const ime = u.ime ? u.ime.split(/\s+/) : [];
    const sakrij = (t) => ime.filter((x) => x.length > 2).reduce((a, x) => a.replaceAll(x, '[ime]'), bezKontakata(t));
    out.push({ id: u.id, usluga: u.usluga, termin: u.termin, kanal: u.kanal, poruke: poruke.map((p) => ({ od: p.od, kad: p.kad, tekst: sakrij(p.tekst).slice(0, 1500) })) });
  }
  return out;
}

export async function spremiNacrt(env, tenant, upitId, tekst) {
  const t = String(tekst || '').trim();
  if (t.length < 10 || t.length > 2000) throw new Error('Nacrt: od 10 do 2000 znakova');
  const zadnja = await one(env, `SELECT id FROM upit_poruke WHERE tenant_id = ? AND upit_id = ? ORDER BY kad DESC LIMIT 1`, tenant, upitId);
  if (!zadnja) throw new Error('Upit ne postoji');
  const r = await env.DB.prepare(`UPDATE upiti SET nacrt = ?, nacrt_za = ? WHERE tenant_id = ? AND id = ? AND obrisan IS NULL`).bind(t, zadnja.id, tenant, upitId).run();
  if (!r.meta.changes) throw new Error('Upit ne postoji');
}
