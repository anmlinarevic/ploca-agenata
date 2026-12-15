/* Upiti kupaca: čitanje podataka iz Gmail niti, stanje upita, prijedlog podsjetnika i red za slanje.
 * Sve su pravila, bez AI-ja i bez troška. Ploča ništa ne šalje sama: red za slanje puni samo čovjek. */
import { datumZagreb } from './index.js';

export const ROK_PODSJETNIKA_DANA = 3;
export const CUVANJE_DANA = 730; // dvije godine od zadnje poruke
const NASE_ADRESE = /@piccoliniplay\.hr$|^piccoliniplay@gmail\.com$/i;
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const sada = () => new Date().toISOString();
const novi = () => crypto.randomUUID().replaceAll('-', '').slice(0, 12);
const rez = (s, n) => String(s ?? '').slice(0, n);
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();

/** Ime, kontakt, usluga i termin iz predmeta i prve poruke (novi obrazac, stari obrazac ili izravni mail). */
export function podaciIzNiti(predmet, poruke) {
  const obrazac = poruke.find((p) => p.od === 'obrazac');
  const t = obrazac?.tekst || '';
  const out = { ime: null, email: null, telefon: null, usluga: 'ostalo', termin: null };
  const k = /^Kontakt:\s*(.+)$/m.exec(t);
  if (k) {
    const dijelovi = k[1].split('·').map((x) => x.trim()).filter(Boolean);
    out.email = dijelovi.find((x) => EMAIL.test(x)) || null;
    out.telefon = dijelovi.find((x) => /^\+?[\d\s/()-]{8,}$/.test(x)) || null;
    out.ime = dijelovi.find((x) => x !== out.email && x !== out.telefon) || null;
  } else if (t) {
    const polje = (ime) => new RegExp(`^\\s*\\*?${ime}\\*?:?\\s*\\n+\\s*([^\\n]+)`, 'mi').exec(t)?.[1]?.trim() || null;
    out.ime = polje('name'); out.email = polje('email'); out.telefon = polje('phone');
  }
  if (!out.email) {
    const kupac = poruke.find((p) => p.od === 'kupac') || poruke.find((p) => p.od === 'mi');
    const adresa = kupac?.od === 'kupac' ? kupac.posiljatelj : kupac?.prima;
    out.email = EMAIL.exec(adresa || '')?.[0] || null;
    out.ime ||= /^\s*"?([^"<]+?)"?\s*</.exec(adresa || '')?.[1] || null;
  }
  out.email = out.email ? out.email.toLowerCase() : null;
  const sve = `${predmet || ''}\n${t}`;
  out.usluga = /igraonic/i.test(sve) ? 'igraonica' : /banner|šivan|sivan|po-mjeri/i.test(sve) ? 'sivanje' : 'ostalo';
  out.termin = /(?:Termin:\s*|—\s*)(\d{4}-\d{2}-\d{2})/.exec(sve)?.[1] || null;
  return out;
}

const imaPrilog = (p, re) => (p.prilozi || []).some((x) => re.test(x));
export const jePonuda = (p) => p.od === 'mi' && imaPrilog(p, /^ponuda/i);
const jeRacun = (p) => p.od === 'mi' && imaPrilog(p, /^ra[cč]un/i);
const daniOd = (iso, danas) => Math.floor((Date.parse(`${danas}T12:00:00Z`) - Date.parse(`${datumZagreb(new Date(iso))}T12:00:00Z`)) / 86400000);

/**
 * Stanje upita. `poruke` po vremenu. Vraća {stanje, ceka, ponuda, podsjetnik}:
 * stanje: ceka_odgovor | ponuda | ceka_uplatu | potvrdjeno | u_dogovoru | proslo | otpalo | nije_upit.
 * `ceka` je broj dana od zadnje poruke; `podsjetnik` je true kad ga ima smisla ponuditi.
 */
export function stanjeUpita(u, poruke, slanja = [], danas = datumZagreb()) {
  const zadnja = poruke[poruke.length - 1];
  const ponuda = [...poruke].reverse().find(jePonuda) || null;
  const out = { ceka: zadnja ? daniOd(zadnja.kad, danas) : 0, ponuda: ponuda ? ponuda.kad : null, podsjetnik: false };
  if (u.oznaka === 'nije_upit') return { ...out, stanje: 'nije_upit' };
  // Nova poruka kupca nakon ručne oznake opet traži odgovor.
  const novaPoslije = u.oznaka && poruke.some((p) => p.od !== 'mi' && p.kad > u.oznaka_kad);
  if (u.oznaka === 'otpalo' && !novaPoslije) return { ...out, stanje: 'otpalo' };
  if (u.termin && u.termin < danas) return { ...out, stanje: 'proslo' };
  if (zadnja && zadnja.od !== 'mi') return { ...out, stanje: 'ceka_odgovor' };
  if (u.oznaka === 'uplaceno' || poruke.some(jeRacun)) return { ...out, stanje: 'potvrdjeno' };
  if (u.oznaka === 'dogovoreno') return { ...out, stanje: 'ceka_uplatu' };
  if (!ponuda || poruke.some((p) => p.od === 'kupac' && p.kad > ponuda.kad)) return { ...out, stanje: 'u_dogovoru' };
  // Jedan podsjetnik po ponudi: ništa nismo poslali nakon ponude, ni iz Gmaila ni s ploče.
  out.podsjetnik = zadnja === ponuda && daniOd(ponuda.kad, danas) > ROK_PODSJETNIKA_DANA
    && !slanja.some((s) => s.kreirano > ponuda.kad && !['greska', 'otkazano'].includes(s.status));
  return { ...out, stanje: 'ponuda' };
}

const datumHr = (iso) => { const [, m, d] = iso.split('-'); return `${+d}. ${+m}.`; };

/** Prijedlog podsjetnika; obraća se kao u ponudi. */
export function prijedlogPodsjetnika(u, poruke) {
  const ponuda = [...poruke].reverse().find(jePonuda);
  const prviRed = (ponuda?.tekst || '').trim().split('\n')[0].trim();
  const pozdrav = /^(Poštovan|Draga|Dragi|Pozdrav)[^.!?]{0,40},?$/i.test(prviRed) ? `${prviRed.replace(/,$/, '')},` : 'Pozdrav,';
  const za = u.usluga === 'igraonica' ? `za najam igraonice${u.termin ? ` ${datumHr(u.termin)}` : ''}`
    : u.usluga === 'sivanje' ? 'za naš šiveni rad' : 'koju smo Vam poslali';
  const dalje = u.usluga === 'igraonica'
    ? 'Termin je rezerviran nakon uplate akontacije od 20 eura, pa nam javite odgovara li Vam i dalje.'
    : 'Ako Vam odgovara ili želite nešto drukčije, samo nam javite.';
  return `${pozdrav}\n\njavljamo se vezano uz ponudu ${za}. Jeste li je stigli pogledati i imate li kakvih pitanja?\n\n${dalje}\n\nLijep pozdrav,\nPiccolini Play`;
}

const odgovorNa = (predmet) => (/^re:/i.test(predmet || '') ? predmet : `Re: ${predmet || 'Vaš upit'}`);

function provjeriNit(n) {
  if (!n || typeof n.id !== 'string' || !/^[\w-]{6,40}$/.test(n.id) || !Array.isArray(n.poruke)) return null;
  const poruke = n.poruke.slice(-40).filter((p) => p && /^[\w-]{6,40}$/.test(p.id || '') && ['obrazac', 'kupac', 'mi'].includes(p.od) && !Number.isNaN(Date.parse(p.kad)))
    .map((p) => ({ id: p.id, od: p.od, kad: new Date(p.kad).toISOString(), tekst: rez(p.tekst, 4000), posiljatelj: rez(p.posiljatelj, 200), prima: rez(p.prima, 300),
      prilozi: Array.isArray(p.prilozi) ? p.prilozi.slice(0, 10).map((x) => rez(x, 150)) : [] }))
    .sort((a, b) => (a.kad < b.kad ? -1 : 1));
  return poruke.length ? { id: n.id, predmet: rez(n.predmet, 200).replace(/^(re|fwd?):\s*/i, ''), poruke } : null;
}

/** Upis niti iz Gmaila. Ponovni upis iste niti ne udvostručuje poruke i ne dira ručne oznake. */
async function upisiNit(env, tenant, nit, granica) {
  const zadnja = nit.poruke[nit.poruke.length - 1].kad;
  if (zadnja < granica) return false;
  const stari = await one(env, `SELECT obrisan FROM upiti WHERE tenant_id = ? AND id = ?`, tenant, nit.id);
  if (stari?.obrisan) return false;
  const p = podaciIzNiti(nit.predmet, nit.poruke);
  if (p.email && NASE_ADRESE.test(p.email)) return false;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO upiti (tenant_id, id, predmet, usluga, termin, ime, email, telefon, zadnja_aktivnost) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (tenant_id, id) DO UPDATE SET predmet = excluded.predmet, usluga = excluded.usluga, termin = excluded.termin,
         ime = excluded.ime, email = excluded.email, telefon = excluded.telefon, zadnja_aktivnost = excluded.zadnja_aktivnost`,
    ).bind(tenant, nit.id, nit.predmet, p.usluga, p.termin, rez(p.ime, 120) || null, rez(p.email, 200) || null, rez(p.telefon, 40) || null, zadnja),
    ...nit.poruke.map((m) => env.DB.prepare(
      `INSERT OR IGNORE INTO upit_poruke (tenant_id, id, upit_id, od, kad, tekst, prilozi_json) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(tenant, m.id, nit.id, m.od, m.kad, m.tekst, JSON.stringify(m.prilozi))),
  ]);
  return true;
}

/** Brisanje upita starijih od dvije godine (po zadnjoj poruci). */
export async function obrisiStare(env, tenant, danas = new Date()) {
  const granica = new Date(danas.getTime() - CUVANJE_DANA * 86400000).toISOString();
  const staro = `SELECT id FROM upiti WHERE tenant_id = ?1 AND zadnja_aktivnost < ?2`;
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM upit_poruke WHERE tenant_id = ?1 AND upit_id IN (${staro})`).bind(tenant, granica),
    env.DB.prepare(`DELETE FROM upit_slanja WHERE tenant_id = ?1 AND upit_id IN (${staro})`).bind(tenant, granica),
    env.DB.prepare(`DELETE FROM upiti WHERE tenant_id = ?1 AND zadnja_aktivnost < ?2`).bind(tenant, granica),
  ]);
  return granica;
}

/** Jedan krug Gmail skripte: javi ishode slanja, upiše niti, preuzme ono što čeka slanje. */
export async function sinkroniziraj(env, tenant, tijelo) {
  const granica = await obrisiStare(env, tenant);
  for (const x of (Array.isArray(tijelo.poslano) ? tijelo.poslano : []).slice(0, 50)) {
    if (!x || typeof x.id !== 'string') continue;
    await env.DB.prepare(`UPDATE upit_slanja SET status = ?, zavrseno = ?, greska = ? WHERE tenant_id = ? AND id = ? AND status = 'preuzeto'`)
      .bind(x.ok === true ? 'poslano' : 'greska', sada(), x.ok === true ? null : rez(x.greska, 300) || 'Nije poslano', tenant, x.id).run();
  }
  let upisano = 0;
  for (const n of (Array.isArray(tijelo.niti) ? tijelo.niti : []).slice(0, 25)) {
    const nit = provjeriNit(n);
    if (nit && await upisiNit(env, tenant, nit, granica)) upisano++;
  }
  // Preuzeto se ne izdaje ponovno: bolje da čovjek provjeri nego da kupac dobije dvije iste poruke.
  let zaSlanje = [];
  if (tijelo.preuzmi === true) {
    zaSlanje = await all(env, `SELECT s.id, s.upit_id AS nit, s.prima, s.predmet, s.tekst, s.zadnja_poruka AS zadnjaPoruka FROM upit_slanja s
      JOIN upiti u ON u.tenant_id = s.tenant_id AND u.id = s.upit_id AND u.kanal = 'email' WHERE s.tenant_id = ? AND s.status = 'ceka' ORDER BY s.kreirano LIMIT 10`, tenant);
    if (zaSlanje.length) await env.DB.batch(zaSlanje.map((s) => env.DB.prepare(`UPDATE upit_slanja SET status = 'preuzeto' WHERE tenant_id = ? AND id = ?`).bind(tenant, s.id)));
  }
  await env.DB.prepare(`INSERT INTO upit_veza (tenant_id, zadnje) VALUES (?, ?) ON CONFLICT (tenant_id) DO UPDATE SET zadnje = excluded.zadnje`).bind(tenant, sada()).run();
  return { upisano, zaSlanje };
}

const RED = { ceka_odgovor: 0, ponuda: 1, ceka_uplatu: 2, u_dogovoru: 3, potvrdjeno: 4, proslo: 5, otpalo: 6, nije_upit: 7 };

/** Sve za stranicu Upiti. Bliski termini i oni koji čekaju nas idu na vrh. */
export async function pregledUpita(env, tenant, danas = datumZagreb()) {
  const [upiti, poruke, slanja, veza] = await Promise.all([
    all(env, `SELECT * FROM upiti WHERE tenant_id = ? AND obrisan IS NULL ORDER BY zadnja_aktivnost DESC LIMIT 300`, tenant),
    all(env, `SELECT id, upit_id, od, kad, tekst, prilozi_json FROM upit_poruke WHERE tenant_id = ? ORDER BY kad`, tenant),
    all(env, `SELECT id, upit_id, vrsta, status, kreirano, zavrseno, greska, tekst FROM upit_slanja WHERE tenant_id = ? ORDER BY kreirano`, tenant),
    one(env, `SELECT zadnje FROM upit_veza WHERE tenant_id = ?`, tenant),
  ]);
  const grupiraj = (redovi) => redovi.reduce((m, r) => m.set(r.upit_id, [...(m.get(r.upit_id) || []), r]), new Map());
  const poUpitu = grupiraj(poruke.map((p) => ({ ...p, prilozi: JSON.parse(p.prilozi_json || '[]'), prilozi_json: undefined })));
  const slanjaPoUpitu = grupiraj(slanja);
  const lista = upiti.map((u) => {
    const pp = poUpitu.get(u.id) || [], ss = slanjaPoUpitu.get(u.id) || [];
    const s = stanjeUpita(u, pp, ss, danas);
    const doTermina = u.termin ? Math.round((Date.parse(u.termin) - Date.parse(danas)) / 86400000) : null;
    return {
      id: u.id, kanal: u.kanal, nacrt: s.stanje === 'ceka_odgovor' && u.nacrt_za === pp[pp.length - 1]?.id ? u.nacrt : null, predmet: u.predmet, usluga: u.usluga, termin: u.termin, doTermina, ime: u.ime, email: u.email, telefon: u.telefon,
      oznaka: u.oznaka, ...s, prijedlog: s.podsjetnik ? prijedlogPodsjetnika(u, pp) : null,
      poruke: pp.map((p) => ({ od: p.od, kad: p.kad, tekst: p.tekst, prilozi: p.prilozi })),
      mozeOdgovoriti: u.kanal === 'email' ? !!u.email : pp.some((p) => p.od === 'kupac' && Date.now() - Date.parse(p.kad) < 86400000),
      slanja: ss.map((x) => ({ id: x.id, vrsta: x.vrsta, status: x.status, kreirano: x.kreirano, greska: x.greska, tekst: x.tekst })),
    };
  }).sort((a, b) => (RED[a.stanje] - RED[b.stanje]) || ((a.doTermina ?? 9999) - (b.doTermina ?? 9999)) || b.ceka - a.ceka);
  return { danas, veza: veza?.zadnje ?? null, upiti: lista };
}

/** Čovjek na ploči šalje podsjetnik ili odgovor. Stvarno slanje radi Gmail skripta u sljedećem krugu. */
export async function zakaziSlanje(env, tenant, upitId, userId, { vrsta, tekst }) {
  if (!['podsjetnik', 'odgovor'].includes(vrsta)) throw new Error('vrsta mora biti podsjetnik ili odgovor');
  const t = String(tekst || '').trim();
  if (t.length < 10 || t.length > 3000) throw new Error('Poruka: od 10 do 3000 znakova');
  const u = await one(env, `SELECT * FROM upiti WHERE tenant_id = ? AND id = ? AND obrisan IS NULL`, tenant, upitId);
  if (!u) throw new Error('Upit ne postoji');
  if (u.kanal !== 'email') throw new Error('Ovaj upit nije stigao mailom.');
  if (!u.email) throw new Error('Uz upit nema e-mail adrese; javi se telefonom.');
  if (await one(env, `SELECT 1 AS x FROM upit_slanja WHERE tenant_id = ? AND upit_id = ? AND status IN ('ceka', 'preuzeto')`, tenant, upitId))
    throw new Error('Jedna poruka za ovaj upit već čeka slanje.');
  const zadnja = await one(env, `SELECT id FROM upit_poruke WHERE tenant_id = ? AND upit_id = ? ORDER BY kad DESC LIMIT 1`, tenant, upitId);
  if (!zadnja) throw new Error('Upit nema poruka');
  const id = novi();
  await env.DB.prepare(
    `INSERT INTO upit_slanja (tenant_id, id, upit_id, vrsta, prima, predmet, tekst, zadnja_poruka, status, user_id, kreirano) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ceka', ?, ?)`,
  ).bind(tenant, id, upitId, vrsta, u.email, odgovorNa(u.predmet), t, zadnja.id, userId, sada()).run();
  return { id };
}

/** Otkazivanje dok skripta još nije preuzela; ako je preuzeto a nije potvrđeno, čovjek ga time zatvara. */
export async function otkaziSlanje(env, tenant, id) {
  const r = await env.DB.prepare(`UPDATE upit_slanja SET status = 'otkazano', zavrseno = ? WHERE tenant_id = ? AND id = ? AND status IN ('ceka', 'preuzeto')`)
    .bind(sada(), tenant, id).run();
  if (!r.meta.changes) throw new Error('Poruka je već poslana ili otkazana.');
}

export async function oznaciUpit(env, tenant, id, oznaka) {
  if (![null, 'dogovoreno', 'uplaceno', 'otpalo', 'nije_upit'].includes(oznaka)) throw new Error('Nepoznata oznaka');
  const r = await env.DB.prepare(`UPDATE upiti SET oznaka = ?, oznaka_kad = ? WHERE tenant_id = ? AND id = ? AND obrisan IS NULL`)
    .bind(oznaka, oznaka ? sada() : null, tenant, id).run();
  if (!r.meta.changes) throw new Error('Upit ne postoji');
}

/** Brisanje na zahtjev kupca: ostaje samo id niti. */
export async function obrisiUpit(env, tenant, id) {
  const r = await env.DB.prepare(
    `UPDATE upiti SET obrisan = ?, predmet = NULL, termin = NULL, ime = NULL, email = NULL, telefon = NULL, oznaka = NULL, oznaka_kad = NULL, nacrt = NULL, nacrt_za = NULL, vanjski_id = NULL WHERE tenant_id = ? AND id = ? AND obrisan IS NULL`,
  ).bind(sada(), tenant, id).run();
  if (!r.meta.changes) throw new Error('Upit ne postoji');
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM upit_poruke WHERE tenant_id = ? AND upit_id = ?`).bind(tenant, id),
    env.DB.prepare(`DELETE FROM upit_slanja WHERE tenant_id = ? AND upit_id = ?`).bind(tenant, id),
  ]);
}
