/* Plaćene kampanje vođene budžetom. Vlasnik određuje samo mjesečni budžet (i smije li agent sam pokretati kampanje);
 * agent ga raspoređuje po kanalima, predlaže i vodi kampanje. Svaka kampanja ima svoj strop, a zbroj stropova kampanja koje
 * počinju u istom mjesecu nikad ne prelazi budžet (provjerava kod, ne agent). Ploča u Meti stvara kampanju pauziranu, s ukupnim
 * proračunom (lifetime_budget) jednakim stropu, pa Meta sama ne troši više; ploča je uz to pauzira kad se strop dosegne ili istekne
 * datum. Samo Meta se pokreće automatski; ostali kanali se vode ručno (brojke upisuje vlasnik). Token za pisanje ima samo dashboard. */

import { GreskaKampanje, ADAPTERI, povezaniKanali, provjeriPostavke } from './oglasni-kanali.js';

const OSNOVA = 'https://graph.facebook.com';
const VERZIJA = 'v25.0';
export const MAX_STROP = 1000;
export const MAX_BUDZET = 5000;
export const KANALI = ['meta', 'google', 'pinterest', 'tiktok', 'chatgpt', 'ostalo'];
const BROJE_SE = "'ceka', 'odobreno', 'aktivna', 'pauzirana', 'greska', 'zavrsena'";
const sada = () => new Date().toISOString();
const novi = () => crypto.randomUUID().replaceAll('-', '').slice(0, 10);
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
const parse = (s) => { try { return s == null ? null : JSON.parse(s); } catch { return null; } };
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const danas = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zagreb' }).format(new Date());

export { GreskaKampanje };
export const oglasiPodeseni = (env) => !!(env.META_ADS_TOKEN && env.META_OGLASNI_RACUN && env.META_STRANICA_OGLASA);
/** Vodi li ploča taj kanal sama (pristupi su upisani); inače ga vlasnik vodi ručno. */
export const kanalPodesen = (env, kanal) => (kanal === 'meta' ? oglasiPodeseni(env) : !!ADAPTERI[kanal]?.podeseno(env));

const slug = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

function provjeriPrijedlog(d) {
  const t = (k, max, min = 1) => {
    const v = String(d[k] || '').trim();
    if (v.length < min || v.length > max) throw new GreskaKampanje(`${k}: ${min} do ${max} znakova`);
    return v;
  };
  const strop = +d.strop;
  if (!(strop >= 5 && strop <= MAX_STROP)) throw new GreskaKampanje(`strop: 5 do ${MAX_STROP} €`);
  if (!['posjet', 'poruke'].includes(d.cilj)) throw new GreskaKampanje('cilj: posjet ili poruke');
  if (!DATUM.test(d.od || '') || !DATUM.test(d.do || '') || d.do < d.od) throw new GreskaKampanje('od i do: YYYY-MM-DD');
  const dana = Math.round((Date.parse(d.do) - Date.parse(d.od)) / 86400000) + 1;
  if (d.do < danas()) throw new GreskaKampanje('Kampanja završava u prošlosti');
  if (dana > 60) throw new GreskaKampanje('Najviše 60 dana');
  if (strop < dana) throw new GreskaKampanje('Strop mora biti barem 1 € po danu trajanja');
  const kanal = d.kanal == null || d.kanal === '' ? 'meta' : String(d.kanal);
  if (!KANALI.includes(kanal)) throw new GreskaKampanje(`kanal: ${KANALI.join(', ')}`);
  const objavaKanal = d.objava_id ? String(d.objava_kanal || '') : null;
  if (d.objava_id && (kanal !== 'meta' || !['instagram', 'facebook'].includes(objavaKanal) || !/^[\w-]{3,60}$/.test(String(d.objava_id)))) throw new GreskaKampanje('Pojačanje objave: kanal meta, objava_kanal instagram ili facebook i ispravan objava_id');
  const p = d.publika && typeof d.publika === 'object' ? d.publika : {};
  const dobOd = Math.max(18, Math.min(65, +p.dob_od || 25)), dobDo = Math.max(dobOd, Math.min(65, +p.dob_do || 45));
  const o = {
    kanal, objava_kanal: objavaKanal, objava_id: d.objava_id ? String(d.objava_id) : null,
    naziv: t('naziv', 80, 3), tekst: t('tekst', 600, 10), naslov: d.naslov ? String(d.naslov).slice(0, 80) : null,
    cilj: d.cilj, usluga: ['igraonica', 'sivanje'].includes(d.usluga) ? d.usluga : 'ostalo', strop, od: d.od, do: d.do,
    publika: { cijela_hrvatska: !!p.cijela_hrvatska, radijus_km: Math.max(5, Math.min(80, +p.radijus_km || 25)), dob_od: dobOd, dob_do: dobDo },
    razlog: t('razlog', 2000, 10),
    slika_kljuc: d.slika_kljuc ? String(d.slika_kljuc) : null,
    landing_url: d.landing_url && /^https:\/\/[\w.-]+\/[\w./-]*$/.test(d.landing_url) ? d.landing_url : null,
  };
  o.postavke = provjeriPostavke(kanal, d, o);
  return o;
}

export async function predloziKampanju(env, tenant, d, agent) {
  const k = provjeriPrijedlog(d);
  if (k.slika_kljuc) {
    const s = await one(env, `SELECT slobodno, vrsta FROM knjiznica WHERE tenant_id = ? AND kljuc = ?`, tenant, k.slika_kljuc);
    if (!s?.slobodno || s.vrsta !== 'foto') throw new GreskaKampanje('Slika mora biti fotografija iz knjižnice označena „Smije u objave”');
  }
  const b = await dohvatiBudzet(env, tenant);
  if (!(b.mjesecno > 0)) throw new GreskaKampanje('Vlasnik još nije odredio mjesečni budžet za oglase. Napiši to u izvještaju; kampanja se ne predlaže.');
  const mjesec = k.od.slice(0, 7), vec = await obvezano(env, tenant, mjesec);
  if (vec + k.strop > b.mjesecno + 0.001) throw new GreskaKampanje(`Budžet za ${mjesec} je ${b.mjesecno} €, a već je raspoređeno ${Math.round(vec * 100) / 100} €: za ovu kampanju ostaje ${Math.max(0, Math.round((b.mjesecno - vec) * 100) / 100)} €. Smanji strop, pauziraj slabiju kampanju ili čekaj sljedeći mjesec.`);
  const { n } = await one(env, `SELECT COUNT(*) AS n FROM kampanje WHERE tenant_id = ? AND status = 'ceka'`, tenant);
  if (n >= 3) throw new GreskaKampanje('Već čekaju 3 prijedloga kampanje');
  const id = novi();
  let utm = slug(k.naziv) || id;
  if (await one(env, `SELECT 1 AS x FROM kampanje WHERE tenant_id = ? AND utm_campaign = ?`, tenant, utm)) utm = `${utm}-${id.slice(0, 4)}`;
  const samo = b.samostalno ? 1 : 0, status = samo ? 'odobreno' : 'ceka';
  await env.DB.prepare(`INSERT INTO kampanje (tenant_id, id, kanal, naziv, cilj, usluga, strop, od, do, publika_json, tekst, naslov, slika_kljuc, utm_campaign, landing_url, razlog, agent, kreirano, azurirano, status, samostalno, odluceno_at, objava_kanal, objava_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(tenant, id, k.kanal, k.naziv, k.cilj, k.usluga, k.strop, k.od, k.do, JSON.stringify(k.publika), k.tekst, k.naslov, k.slika_kljuc, utm, k.landing_url, k.razlog, agent, sada(), sada(), status, samo, samo ? sada() : null, k.objava_kanal, k.objava_id).run();
  if (Object.keys(k.postavke).length) await env.DB.prepare(`UPDATE kampanje SET postavke_json = ? WHERE tenant_id = ? AND id = ?`).bind(JSON.stringify(k.postavke), tenant, id).run();
  return { id, utm_campaign: utm, status, kanal: k.kanal, napomena: samo ? (kanalPodesen(env, k.kanal) ? 'Unutar budžeta: ploča je sama odobrila i pokreće je u idućem ciklusu.' : `Unutar budžeta, odobreno. Kanal ${k.kanal} ploča ne vodi sama (pristupi nisu upisani): vlasnik je pokreće ručno i upisuje brojke.`) : 'Čeka odobrenje vlasnika.' };
}

const jedna = async (env, tenant, id) => {
  const k = await one(env, `SELECT * FROM kampanje WHERE tenant_id = ? AND id = ?`, tenant, id);
  if (!k) throw new GreskaKampanje('Kampanja ne postoji');
  return k;
};

export async function odluciKampanju(env, tenant, id, { odluka, komentar, strop }, userId) {
  const k = await jedna(env, tenant, id);
  if (!['ceka', 'vraceno'].includes(k.status)) throw new GreskaKampanje('Kampanja je već riješena');
  const status = { odobri: 'odobreno', vrati: 'vraceno', odbij: 'odbijeno' }[odluka];
  if (!status) throw new GreskaKampanje('odluka: odobri, vrati ili odbij');
  const kom = komentar ? String(komentar).slice(0, 1000) : null;
  if (status === 'vraceno' && !kom) throw new GreskaKampanje('Napiši što promijeniti');
  let noviStrop = k.strop;
  if (status === 'odobreno' && strop != null && strop !== '') {
    noviStrop = +strop;
    if (!(noviStrop >= 5 && noviStrop <= MAX_STROP)) throw new GreskaKampanje(`Strop: 5 do ${MAX_STROP} €`);
    const b = await dohvatiBudzet(env, tenant), vec = await obvezano(env, tenant, k.od.slice(0, 7), id);
    if (b.mjesecno > 0 && vec + noviStrop > b.mjesecno + 0.001) throw new GreskaKampanje(`Budžet za ${k.od.slice(0, 7)} je ${b.mjesecno} €; uz ostale kampanje za ovu ostaje najviše ${Math.max(0, Math.round((b.mjesecno - vec) * 100) / 100)} €.`);
  }
  await env.DB.prepare(`UPDATE kampanje SET status = ?, komentar = ?, strop = ?, odlucio_user_id = ?, odluceno_at = ?, azurirano = ?, version = version + 1 WHERE tenant_id = ? AND id = ?`)
    .bind(status, kom, noviStrop, userId, sada(), sada(), tenant, id).run();
  return { prije: k.status, status };
}

/* ---- Meta Marketing API ---- */

async function meta(env, metoda, put, tijelo) {
  const r = await fetch(`${(env.META_URL || OSNOVA).replace(/\/$/, '')}/${env.META_VERZIJA || VERZIJA}/${put}`, {
    method: metoda, headers: { authorization: `Bearer ${env.META_ADS_TOKEN}`, ...(tijelo ? { 'content-type': 'application/json' } : {}) },
    body: tijelo ? JSON.stringify(tijelo) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) throw new GreskaKampanje(`Meta: ${d.error?.error_user_msg || d.error?.message || `greška ${r.status}`}`.slice(0, 400));
  return d;
}

const epoh = (dan, kraj) => Math.floor(Date.parse(`${dan}T${kraj ? '22:00:00' : '06:00:00'}Z`) / 1000);

async function slikaHash(env, racun, kljuc) {
  if (!kljuc || !env.MEDIJI) return null;
  const o = await env.MEDIJI.get(kljuc);
  if (!o) throw new GreskaKampanje('Slika iz knjižnice nije pronađena');
  const bajtovi = new Uint8Array(await o.arrayBuffer());
  let s = '';
  for (let i = 0; i < bajtovi.length; i += 0x8000) s += String.fromCharCode(...bajtovi.subarray(i, i + 0x8000));
  const d = await meta(env, 'POST', `${racun}/adimages`, { bytes: btoa(s) });
  return Object.values(d.images || {})[0]?.hash ?? null;
}

/** Stranica i Instagram s kojih se oglas prikazuje. Igraonica ima vlastite (META_STRANICA_IGRAONICA, META_IG_IGRAONICA),
 * sve ostalo ide s glavnih (META_STRANICA_OGLASA, META_IG_OGLASA). Instagram igraonice nikad ne pada na glavni račun. */
export function profilOglasa(env, usluga) {
  if (usluga === 'igraonica' && env.META_STRANICA_IGRAONICA) return { stranica: String(env.META_STRANICA_IGRAONICA).trim(), ig: env.META_IG_IGRAONICA ? String(env.META_IG_IGRAONICA).trim() : null };
  return { stranica: String(env.META_STRANICA_OGLASA).trim(), ig: env.META_IG_OGLASA ? String(env.META_IG_OGLASA).trim() : null };
}

/** Stvara sve u Meti (PAUSED) i sprema id-jeve usput, pa ponovni pokušaj ne duplicira. */
async function stvoriUMeti(env, tenant, k) {
  const racun = `act_${String(env.META_OGLASNI_RACUN).replace(/^act_/, '')}`;
  const { stranica, ig } = profilOglasa(env, k.usluga);
  const ids = parse(k.meta_json) || {};
  const spremi = () => env.DB.prepare(`UPDATE kampanje SET meta_json = ?, azurirano = ? WHERE tenant_id = ? AND id = ?`).bind(JSON.stringify(ids), sada(), tenant, k.id).run();
  const p = parse(k.publika_json) || {};
  const poruke = k.cilj === 'poruke';
  const link = k.landing_url || (env.WEB_DOMENA ? `https://${env.WEB_DOMENA}/${k.usluga === 'igraonica' ? 'softplay' : k.usluga === 'sivanje' ? 'banneri' : ''}` : null);
  if (!poruke && !link) throw new GreskaKampanje('Nema adrese na koju oglas vodi');
  if (!ids.campaign) {
    ids.campaign = (await meta(env, 'POST', `${racun}/campaigns`, { name: k.naziv, objective: poruke ? 'OUTCOME_ENGAGEMENT' : 'OUTCOME_TRAFFIC', status: 'PAUSED', special_ad_categories: [], is_adset_budget_sharing_enabled: false })).id;
    await spremi();
  }
  if (!ids.adset) {
    const [lat, lon] = String(env.META_LOKACIJA || '45.807,16.239').split(',').map(Number);
    const geo = p.cijela_hrvatska ? { countries: ['HR'] } : { custom_locations: [{ latitude: lat, longitude: lon, radius: p.radijus_km || 25, distance_unit: 'kilometer' }] };
    const od = k.od < danas() ? Math.floor(Date.now() / 1000) + 600 : epoh(k.od);
    ids.adset = (await meta(env, 'POST', `${racun}/adsets`, {
      name: `${k.naziv} – publika`, campaign_id: ids.campaign, lifetime_budget: Math.round(k.strop * 100), start_time: od, end_time: epoh(k.do, true),
      billing_event: 'IMPRESSIONS', optimization_goal: poruke ? 'CONVERSATIONS' : 'LINK_CLICKS', bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
      destination_type: poruke ? 'INSTAGRAM_DIRECT' : 'WEBSITE', ...(poruke ? { promoted_object: { page_id: stranica } } : {}),
      targeting: { geo_locations: geo, age_min: p.dob_od || 25, age_max: p.dob_do || 45, targeting_automation: { advantage_audience: 0 } },
      status: 'PAUSED', ...(env.META_DSA ? { dsa_beneficiary: env.META_DSA, dsa_payor: env.META_DSA } : {}),
    })).id;
    await spremi();
  }
  if (!ids.creative) {
    const hash = k.objava_id ? null : await slikaHash(env, racun, k.slika_kljuc);
    ids.creative = k.objava_id ? (await meta(env, 'POST', `${racun}/adcreatives`, k.objava_kanal === 'facebook'
      ? { name: k.naziv, object_story_id: String(k.objava_id).includes('_') ? k.objava_id : `${stranica}_${k.objava_id}`, ...(poruke ? {} : { url_tags: `utm_source=meta&utm_medium=paid&utm_campaign=${k.utm_campaign}&ad_id={{ad.id}}` }) }
      : { name: k.naziv, object_id: stranica, source_instagram_media_id: k.objava_id, ...(ig ? { instagram_user_id: ig } : {}) })).id : (await meta(env, 'POST', `${racun}/adcreatives`, {
      name: k.naziv,
      object_story_spec: {
        page_id: stranica, ...(ig ? { instagram_user_id: ig } : {}),
        link_data: { link: link || `https://www.facebook.com/${stranica}`, message: k.tekst, ...(k.naslov ? { name: k.naslov } : {}), ...(hash ? { image_hash: hash } : {}),
          call_to_action: poruke ? { type: 'INSTAGRAM_MESSAGE', value: { app_destination: 'INSTAGRAM_DIRECT' } } : { type: 'LEARN_MORE', value: { link } } },
      },
      ...(poruke ? {} : { url_tags: `utm_source=meta&utm_medium=paid&utm_campaign=${k.utm_campaign}&ad_id={{ad.id}}` }),
    })).id;
    await spremi();
  }
  if (!ids.ad) {
    ids.ad = (await meta(env, 'POST', `${racun}/ads`, { name: k.naziv, adset_id: ids.adset, creative: { creative_id: ids.creative }, status: 'PAUSED' })).id;
    await spremi();
  }
  return ids;
}

/** Stvara kampanju na platformi (Meta ili adapter kanala) pauziranu i vraća id-jeve. */
async function stvoriUKanalu(env, tenant, k) {
  if (k.kanal === 'meta') return stvoriUMeti(env, tenant, k);
  const ids = parse(k.meta_json) || {};
  const spremi = (x) => env.DB.prepare(`UPDATE kampanje SET meta_json = ?, azurirano = ? WHERE tenant_id = ? AND id = ?`).bind(JSON.stringify(x), sada(), tenant, k.id).run();
  return ADAPTERI[k.kanal].stvori(env, k, ids, spremi);
}

const stanjeUMeti = async (env, ids, status) => {
  for (const id of [ids.campaign, ids.adset, ids.ad]) if (id) await meta(env, 'POST', id, { status });
};

export async function pokreniKampanju(env, tenant, id) {
  const k = await jedna(env, tenant, id);
  if (!['odobreno', 'pauzirana', 'greska'].includes(k.status)) throw new GreskaKampanje('Pokreće se samo odobrena ili pauzirana kampanja');
  if (!kanalPodesen(env, k.kanal)) throw new GreskaKampanje(k.kanal === 'meta' ? 'Oglasni račun nije spojen (docs/UPUTE-V3.md).' : `Kanal ${k.kanal} ploča ne vodi sama (pristupi nisu upisani): pokreni je ručno i označi kao pokrenutu.`);
  if (k.status === 'greska' && !k.odluceno_at) throw new GreskaKampanje('Kampanja nije odobrena');
  if (k.do < danas()) throw new GreskaKampanje('Datum završetka je prošao');
  if (k.potroseno >= k.strop) throw new GreskaKampanje('Strop je potrošen');
  if (k.pr_broj) {
    const pr = await one(env, `SELECT status FROM pull_requesti WHERE tenant_id = ? AND broj = ?`, tenant, k.pr_broj);
    if (pr && pr.status !== 'spojen') throw new GreskaKampanje('Landing stranica još nije objavljena: prvo je odobri pod Web.');
  }
  // Jedno pokretanje u isto vrijeme: dvije kampanje s istim stropom potrošile bi dvostruko.
  const zakljucano = await env.DB.prepare(`UPDATE kampanje SET pokretanje_od = ? WHERE tenant_id = ? AND id = ? AND (pokretanje_od IS NULL OR pokretanje_od < ?)`)
    .bind(sada(), tenant, id, new Date(Date.now() - 5 * 60000).toISOString()).run();
  if (!zakljucano.meta.changes) throw new GreskaKampanje('Pokretanje je već u tijeku; pričekaj minutu.');
  try {
    const ids = await stvoriUKanalu(env, tenant, await jedna(env, tenant, id));
    if (k.kanal === 'meta') await stanjeUMeti(env, ids, 'ACTIVE'); else await ADAPTERI[k.kanal].postavi(env, ids, true);
    await env.DB.prepare(`UPDATE kampanje SET status = 'aktivna', greska = NULL, azurirano = ? WHERE tenant_id = ? AND id = ?`).bind(sada(), tenant, id).run();
  } catch (e) {
    await env.DB.prepare(`UPDATE kampanje SET status = 'greska', greska = ?, azurirano = ? WHERE tenant_id = ? AND id = ?`).bind(String(e.message || e).slice(0, 400), sada(), tenant, id).run();
    throw e;
  } finally {
    await env.DB.prepare(`UPDATE kampanje SET pokretanje_od = NULL WHERE tenant_id = ? AND id = ?`).bind(tenant, id).run();
  }
  return { ok: true };
}

export async function pauzirajKampanju(env, tenant, id, status = 'pauzirana') {
  const k = await jedna(env, tenant, id);
  if (!['aktivna', 'pauzirana'].includes(k.status)) throw new GreskaKampanje('Kampanja nije aktivna');
  const ids = parse(k.meta_json) || {};
  if (ids.campaign && k.kanal === 'meta') await stanjeUMeti(env, { campaign: ids.campaign }, 'PAUSED');
  else if (ids.campaign && ADAPTERI[k.kanal]?.podeseno(env)) await ADAPTERI[k.kanal].postavi(env, ids, false);
  await env.DB.prepare(`UPDATE kampanje SET status = ?, azurirano = ? WHERE tenant_id = ? AND id = ?`).bind(status, sada(), tenant, id).run();
  return { ok: true };
}

/** Potrošnja i rezultati s platformi (Meta i povezani kanali); pauzira kad je strop dosegnut ili je prošao datum. */
async function citajMetu(env, ids) {
  const d = await meta(env, 'GET', `${ids.campaign}/insights?fields=spend,impressions,clicks,actions&date_preset=maximum`);
  const r = d.data?.[0] || {};
  return { potroseno: +r.spend || 0, prikazi: +r.impressions || 0, klikovi: +r.clicks || 0, poruke: +(r.actions || []).find((a) => /messaging_conversation_started/.test(a.action_type))?.value || 0 };
}

export async function osvjeziKampanje(env, tenant) {
  const kanali = KANALI.filter((x) => kanalPodesen(env, x));
  if (!kanali.length) return 0;
  const aktivne = await all(env, `SELECT * FROM kampanje WHERE tenant_id = ? AND kanal IN (${kanali.map(() => '?').join(', ')}) AND status IN ('aktivna', 'pauzirana') ORDER BY azurirano LIMIT 8`, tenant, ...kanali);
  for (const k of aktivne) {
    const ids = parse(k.meta_json) || {};
    if (!ids.campaign) continue;
    try {
      const r = k.kanal === 'meta' ? await citajMetu(env, ids) : await ADAPTERI[k.kanal].rezultati(env, k, ids);
      if (!r) continue;
      await env.DB.prepare(`UPDATE kampanje SET potroseno = ?, prikazi = ?, klikovi = ?, poruke = ?, azurirano = ? WHERE tenant_id = ? AND id = ?`)
        .bind(Math.round(r.potroseno * 100) / 100, r.prikazi, r.klikovi, r.poruke, sada(), tenant, k.id).run();
      // Platforma sama zaustavlja na stropu (Meta, ChatGPT, Pinterest); Google ima samo dnevni budžet pa se pauzira ranije.
      const prag = k.kanal === 'meta' || ADAPTERI[k.kanal]?.tvrdiStrop ? 0.98 : 0.85;
      if (k.status === 'aktivna' && (r.potroseno >= k.strop * prag || k.do < danas())) await pauzirajKampanju(env, tenant, k.id, 'zavrsena');
      else if (k.status === 'pauzirana' && k.do < danas()) await env.DB.prepare(`UPDATE kampanje SET status = 'zavrsena' WHERE tenant_id = ? AND id = ?`).bind(tenant, k.id).run();
    } catch (e) {
      console.error('Kampanja', k.id, String(e.message || e));
    }
  }
  return aktivne.length;
}

export const pregledKampanja = async (env, tenant) => ({
  podeseno: oglasiPodeseni(env),
  povezani: KANALI.filter((x) => kanalPodesen(env, x)),
  budzet: await budzetPregled(env, tenant),
  kampanje: (await all(env, `SELECT * FROM kampanje WHERE tenant_id = ? ORDER BY status = 'ceka' DESC, kreirano DESC LIMIT 60`, tenant))
    .map(({ tenant_id, meta_json, publika_json, postavke_json, odlucio_user_id, pokretanje_od, ...k }) => ({ ...k, publika: parse(publika_json), postavke: parse(postavke_json) })),
});

/** Javi Meti plaćene leadove s klikom na oglas (Conversions API). Samo click id, bez osobnih podataka. */
export async function javiKonverzije(env, tenant) {
  if (!env.META_PIXEL_ID || !env.META_ADS_TOKEN) return 0;
  const leadovi = await all(env, `SELECT id, atribucija_json, placeno, vrijednost, kreirano FROM leadovi WHERE tenant_id = ? AND stadij = 'placeno' AND capi_poslano IS NULL AND atribucija_json LIKE '%fbclid%' LIMIT 20`, tenant);
  let n = 0;
  for (const l of leadovi) {
    const a = parse(l.atribucija_json) || {};
    const fbclid = a.fbclid || a.prvi?.fbclid;
    if (!fbclid) continue;
    await meta(env, 'POST', `${env.META_PIXEL_ID}/events`, { data: [{
      event_name: 'Purchase', event_time: Math.floor(Date.now() / 1000), action_source: 'system_generated', event_id: `${tenant}-${l.id}`,
      user_data: { fbc: `fb.1.${Date.parse(l.kreirano)}.${fbclid}` }, custom_data: { currency: 'EUR', value: l.placeno || l.vrijednost || 0 },
    }] });
    await env.DB.prepare(`UPDATE leadovi SET capi_poslano = ? WHERE tenant_id = ? AND id = ?`).bind(sada(), tenant, l.id).run();
    n++;
  }
  return n;
}

/** CSV za ručni uvoz u Google Ads (Google click id). */
export async function googleCsv(env, tenant) {
  const leadovi = await all(env, `SELECT id, atribucija_json, placeno, vrijednost, stadij_at FROM leadovi WHERE tenant_id = ? AND stadij = 'placeno' AND atribucija_json LIKE '%gclid%'`, tenant);
  const redci = leadovi.map((l) => { const a = parse(l.atribucija_json) || {}; const g = a.gclid || a.prvi?.gclid; return /^[\w-]+$/.test(g || '') && `${g},Uplata,${l.stadij_at.slice(0, 19).replace('T', ' ')}+00:00,${l.placeno || l.vrijednost || 0},EUR`; }).filter(Boolean);
  return ['Google Click ID,Conversion Name,Conversion Time,Conversion Value,Conversion Currency', ...redci].join('\n') + '\n';
}

/* ---- Budžet i vođenje kampanja ---- */

export async function dohvatiBudzet(env, tenant) {
  const b = await one(env, `SELECT mjesecno, samostalno, azurirano FROM oglasni_budzet WHERE tenant_id = ?`, tenant);
  return { mjesecno: b?.mjesecno || 0, samostalno: !!b?.samostalno, azurirano: b?.azurirano || null };
}

/** Zbroj onoga što je u tom mjesecu (po početku kampanje) raspoređeno: strop dok kampanja traje, a potrošeno kad je završila. */
export async function obvezano(env, tenant, mjesec, osimId = '') {
  const r = await one(env, `SELECT COALESCE(SUM(CASE WHEN status = 'zavrsena' THEN MIN(potroseno, strop) ELSE strop END), 0) AS n FROM kampanje
    WHERE tenant_id = ? AND substr(od, 1, 7) = ? AND status IN (${BROJE_SE}) AND id <> ?`, tenant, mjesec, osimId);
  return Math.round(r.n * 100) / 100;
}

/** Jedini iznos koji vlasnik određuje: mjesečni budžet. `samostalno` dopušta agentu da sam pokreće kampanje unutar njega. */
export async function postaviBudzet(env, tenant, { mjesecno, samostalno }) {
  const iznos = Math.round(Number(String(mjesecno ?? '').replace(',', '.')) * 100) / 100;
  if (!Number.isFinite(iznos) || iznos < 0 || iznos > MAX_BUDZET) throw new GreskaKampanje(`Budžet: 0 do ${MAX_BUDZET} € mjesečno`);
  const samo = samostalno ? 1 : 0;
  if (samo && !(iznos > 0)) throw new GreskaKampanje('Za samostalno vođenje prvo odredi budžet veći od 0');
  const prije = await dohvatiBudzet(env, tenant);
  await env.DB.prepare(`INSERT INTO oglasni_budzet (tenant_id, mjesecno, samostalno, azurirano) VALUES (?, ?, ?, ?)
    ON CONFLICT (tenant_id) DO UPDATE SET mjesecno = excluded.mjesecno, samostalno = excluded.samostalno, azurirano = excluded.azurirano`).bind(tenant, iznos, samo, sada()).run();
  return { prije, poslije: { mjesecno: iznos, samostalno: !!samo } };
}

/** Budžet, raspoređeno, potrošeno i učinak po kanalu (potrošnja, upiti, uplate), da agent i vlasnik vide kamo novac najbolje radi. */
export async function budzetPregled(env, tenant) {
  const b = await dohvatiBudzet(env, tenant);
  const mjesec = danas().slice(0, 7);
  const [vec, potr, tr, le] = await Promise.all([
    obvezano(env, tenant, mjesec),
    one(env, `SELECT COALESCE(SUM(potroseno), 0) AS n FROM kampanje WHERE tenant_id = ? AND substr(od, 1, 7) = ? AND status IN ('aktivna', 'pauzirana', 'zavrsena')`, tenant, mjesec),
    all(env, `SELECT kanal, COUNT(*) AS kampanja, COALESCE(SUM(potroseno), 0) AS potroseno, COALESCE(SUM(klikovi), 0) AS klikovi, COALESCE(SUM(poruke), 0) AS poruke FROM kampanje
      WHERE tenant_id = ? AND status IN ('aktivna', 'pauzirana', 'zavrsena') GROUP BY kanal`, tenant),
    all(env, `SELECT k.kanal, COUNT(*) AS upiti, COALESCE(SUM(l.stadij = 'placeno'), 0) AS placeno_n,
        COALESCE(SUM(CASE WHEN l.stadij = 'placeno' THEN COALESCE(l.placeno, l.vrijednost, 0) ELSE 0 END), 0) AS prihod
      FROM leadovi l JOIN kampanje k ON k.tenant_id = l.tenant_id AND k.id = l.kampanja_id WHERE l.tenant_id = ? GROUP BY k.kanal`, tenant),
  ]);
  const kanali = KANALI.map((kanal) => {
    const a = tr.find((x) => x.kanal === kanal) || {}, l = le.find((x) => x.kanal === kanal) || {};
    const potroseno = Math.round((a.potroseno || 0) * 100) / 100, prihod = Math.round((l.prihod || 0) * 100) / 100;
    return { kanal, kampanja: a.kampanja || 0, potroseno, klikovi: a.klikovi || 0, poruke: a.poruke || 0, upiti: l.upiti || 0, placeno: l.placeno_n || 0, prihod,
      po_upitu: l.upiti && potroseno ? Math.round(potroseno / l.upiti * 100) / 100 : null, prihod_po_eur: potroseno ? Math.round(prihod / potroseno * 100) / 100 : null };
  }).filter((x) => x.kampanja || x.upiti);
  return { ...b, mjesec, obvezano: vec, preostalo: Math.max(0, Math.round((b.mjesecno - vec) * 100) / 100), potroseno: Math.round(potr.n * 100) / 100, kanali, kanali_moguci: KANALI, automatski_kanali: KANALI.filter((x) => kanalPodesen(env, x)), podrzani_kanali: ['meta', ...Object.keys(ADAPTERI)] };
}

const jednaOd = (env, tenant, id) => jedna(env, tenant, id);

/** Agent traži promjenu kampanje koja radi (pauza, nastavak, kraj). U samostalnom načinu je izvodi ploča, inače je odobrava vlasnik. */
export async function zatraziPromjenu(env, tenant, id, radnja, razlog) {
  const k = await jednaOd(env, tenant, id);
  if (!['pauziraj', 'nastavi', 'zavrsi'].includes(radnja)) throw new GreskaKampanje('radnja: pauziraj, nastavi ili zavrsi');
  const rz = String(razlog || '').trim();
  if (rz.length < 10 || rz.length > 600) throw new GreskaKampanje('razlog: 10 do 600 znakova, s brojkama');
  const dopusteno = { pauziraj: ['aktivna'], nastavi: ['pauzirana'], zavrsi: ['aktivna', 'pauzirana'] }[radnja];
  if (!dopusteno.includes(k.status)) throw new GreskaKampanje(`Kampanja je „${k.status}”: za „${radnja}” mora biti ${dopusteno.join(' ili ')}`);
  if (radnja === 'nastavi' && (k.do < danas() || k.potroseno >= k.strop)) throw new GreskaKampanje('Kampanja je istekla ili je strop potrošen; predloži novu.');
  await env.DB.prepare(`UPDATE kampanje SET zahtjev = ?, zahtjev_razlog = ?, azurirano = ? WHERE tenant_id = ? AND id = ?`).bind(radnja, rz, sada(), tenant, id).run();
  return { id, zahtjev: radnja, izvodi: (await dohvatiBudzet(env, tenant)).samostalno ? 'ploča u idućem ciklusu' : 'vlasnik na ploči' };
}

async function izvrsiZahtjev(env, tenant, k) {
  const meta_ = kanalPodesen(env, k.kanal);
  const postavi = (status) => env.DB.prepare(`UPDATE kampanje SET status = ?, azurirano = ? WHERE tenant_id = ? AND id = ?`).bind(status, sada(), tenant, k.id).run();
  if (k.zahtjev === 'pauziraj') await (meta_ ? pauzirajKampanju(env, tenant, k.id, 'pauzirana') : postavi('pauzirana'));
  else if (k.zahtjev === 'zavrsi') await (meta_ ? pauzirajKampanju(env, tenant, k.id, 'zavrsena') : postavi('zavrsena'));
  else if (k.zahtjev === 'nastavi') await (meta_ ? pokreniKampanju(env, tenant, k.id) : postavi('aktivna'));
  await env.DB.prepare(`UPDATE kampanje SET zahtjev = NULL, zahtjev_razlog = NULL WHERE tenant_id = ? AND id = ?`).bind(tenant, k.id).run();
}

export async function odluciZahtjev(env, tenant, id, prihvati) {
  const k = await jedna(env, tenant, id);
  if (!k.zahtjev) throw new GreskaKampanje('Nema zahtjeva za ovu kampanju');
  if (prihvati) await izvrsiZahtjev(env, tenant, k);
  else await env.DB.prepare(`UPDATE kampanje SET zahtjev = NULL, zahtjev_razlog = NULL, azurirano = ? WHERE tenant_id = ? AND id = ?`).bind(sada(), tenant, id).run();
  return { ok: true };
}

/** Brojke za kanale koje ploča ne čita sama (Google, Pinterest…). Vlasnik ih upisuje; status samo naprijed. */
export async function rucniRezultati(env, tenant, id, b) {
  const k = await jedna(env, tenant, id);
  if (kanalPodesen(env, k.kanal)) throw new GreskaKampanje(`Brojke za kanal ${k.kanal} ploča čita sama.`);
  const n = (v, ime) => { const x = Number(String(v ?? 0).replace(',', '.')); if (!Number.isFinite(x) || x < 0 || x > 1e8) throw new GreskaKampanje(`${ime}: broj ≥ 0`); return x; };
  const status = b.status == null || b.status === '' ? k.status : String(b.status);
  if (!['odobreno', 'aktivna', 'pauzirana', 'zavrsena'].includes(status) || ['ceka', 'vraceno', 'odbijeno'].includes(k.status)) throw new GreskaKampanje('Status se mijenja samo odobrenoj kampanji: aktivna, pauzirana ili zavrsena');
  const potroseno = b.potroseno == null ? k.potroseno : n(b.potroseno, 'potrošeno');
  if (potroseno > k.strop * 1.05) throw new GreskaKampanje(`Potrošeno je iznad stropa kampanje (${k.strop} €). Pauziraj je na platformi.`);
  await env.DB.prepare(`UPDATE kampanje SET status = ?, potroseno = ?, prikazi = ?, klikovi = ?, poruke = ?, azurirano = ? WHERE tenant_id = ? AND id = ?`)
    .bind(status, potroseno, b.prikazi == null ? k.prikazi : n(b.prikazi, 'prikazi'), b.klikovi == null ? k.klikovi : n(b.klikovi, 'klikovi'), b.poruke == null ? k.poruke : n(b.poruke, 'poruke'), sada(), tenant, id).run();
  return { ok: true };
}

/** Zaustavlja sve: pauzira aktivne u Meti, povlači odobrene koje još nisu krenule i gasi samostalno vođenje. */
export async function zaustaviSve(env, tenant) {
  await env.DB.prepare(`UPDATE oglasni_budzet SET samostalno = 0, azurirano = ? WHERE tenant_id = ?`).bind(sada(), tenant).run();
  let pauzirano = 0, povuceno = 0;
  for (const k of await all(env, `SELECT id, kanal FROM kampanje WHERE tenant_id = ? AND status = 'aktivna'`, tenant)) {
    try { if (kanalPodesen(env, k.kanal)) await pauzirajKampanju(env, tenant, k.id, 'pauzirana'); else await env.DB.prepare(`UPDATE kampanje SET status = 'pauzirana', azurirano = ? WHERE tenant_id = ? AND id = ?`).bind(sada(), tenant, k.id).run(); pauzirano++; }
    catch (e) { console.error('Zaustavljanje', k.id, String(e.message || e)); }
  }
  const p = await env.DB.prepare(`UPDATE kampanje SET status = 'vraceno', komentar = 'Oglasi su zaustavljeni prije pokretanja.', azurirano = ? WHERE tenant_id = ? AND status = 'odobreno' AND samostalno = 1`).bind(sada(), tenant).run();
  povuceno = p.meta.changes || 0;
  return { pauzirano, povuceno };
}

/** Cron: u samostalnom načinu pokreće kampanje koje je ploča odobrila unutar budžeta i izvodi zahtjeve agenta. Uvijek čuva budžet. */
export async function vodiKampanje(env, tenant) {
  const b = await dohvatiBudzet(env, tenant);
  const mjesec = danas().slice(0, 7);
  // Sigurnosna mreža: kad je stvarna potrošnja mjeseca dosegla budžet, sve aktivne se pauziraju, bez obzira na način rada.
  const potr = await one(env, `SELECT COALESCE(SUM(potroseno), 0) AS n FROM kampanje WHERE tenant_id = ? AND substr(od, 1, 7) = ? AND status IN ('aktivna', 'pauzirana', 'zavrsena')`, tenant, mjesec);
  const rezultat = { pokrenuto: 0, izvedeno: 0, pauzirano_zbog_budzeta: 0 };
  if (b.mjesecno > 0 && potr.n >= b.mjesecno) {
    for (const k of await all(env, `SELECT id, kanal FROM kampanje WHERE tenant_id = ? AND status = 'aktivna'`, tenant)) {
      try { if (kanalPodesen(env, k.kanal)) await pauzirajKampanju(env, tenant, k.id, 'pauzirana'); else await env.DB.prepare(`UPDATE kampanje SET status = 'pauzirana', azurirano = ? WHERE tenant_id = ? AND id = ?`).bind(sada(), tenant, k.id).run(); rezultat.pauzirano_zbog_budzeta++; }
      catch (e) { console.error('Budžet', k.id, String(e.message || e)); }
    }
    return rezultat;
  }
  if (!b.samostalno) return rezultat;
  for (const k of await all(env, `SELECT * FROM kampanje WHERE tenant_id = ? AND zahtjev IS NOT NULL AND status IN ('aktivna', 'pauzirana') LIMIT 5`, tenant)) {
    try { await izvrsiZahtjev(env, tenant, k); rezultat.izvedeno++; }
    catch (e) { await env.DB.prepare(`UPDATE kampanje SET greska = ?, zahtjev = NULL WHERE tenant_id = ? AND id = ?`).bind(String(e.message || e).slice(0, 300), tenant, k.id).run(); }
  }
  const vodeni = KANALI.filter((x) => kanalPodesen(env, x));
  if (!vodeni.length) return rezultat;
  for (const k of await all(env, `SELECT * FROM kampanje WHERE tenant_id = ? AND status = 'odobreno' AND samostalno = 1 AND kanal IN (${vodeni.map(() => '?').join(', ')}) ORDER BY kreirano LIMIT 1`, tenant, ...vodeni)) {
    const vec = await obvezano(env, tenant, k.od.slice(0, 7));
    if (b.mjesecno <= 0 || vec > b.mjesecno + 0.001) {
      await env.DB.prepare(`UPDATE kampanje SET status = 'vraceno', komentar = 'Budžet je u međuvremenu smanjen; kampanja ga prelazi.', azurirano = ? WHERE tenant_id = ? AND id = ?`).bind(sada(), tenant, k.id).run();
      continue;
    }
    try { await pokreniKampanju(env, tenant, k.id); rezultat.pokrenuto++; await env.DB.prepare(`INSERT INTO aktivnost (id, tenant_id, kad, agent, sto) VALUES (?, ?, ?, 'oglasi', ?)`).bind(novi(), tenant, sada(), `Pokrenuta kampanja „${k.naziv}” (strop ${k.strop} €), unutar mjesečnog budžeta.`).run(); }
    catch (e) { console.error('Samostalno pokretanje', k.id, String(e.message || e)); }
  }
  return rezultat;
}
