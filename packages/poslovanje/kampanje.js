/* Plaćene kampanje. Agent samo predlaže; vlasnik odobrava strop i klikom pokreće. Ploča u Meti stvara kampanju
 * pauziranu, s ukupnim proračunom (lifetime_budget) jednakim stropu, pa Meta sama ne troši više; ploča je uz to pauzira
 * kad se strop dosegne ili istekne datum. Token za pisanje ima samo dashboard. */

const OSNOVA = 'https://graph.facebook.com';
const VERZIJA = 'v25.0';
export const MAX_STROP = 1000;
const sada = () => new Date().toISOString();
const novi = () => crypto.randomUUID().replaceAll('-', '').slice(0, 10);
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
const parse = (s) => { try { return s == null ? null : JSON.parse(s); } catch { return null; } };
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const danas = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zagreb' }).format(new Date());

export class GreskaKampanje extends Error {}
export const oglasiPodeseni = (env) => !!(env.META_ADS_TOKEN && env.META_OGLASNI_RACUN && env.META_STRANICA_OGLASA);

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
  const p = d.publika && typeof d.publika === 'object' ? d.publika : {};
  const dobOd = Math.max(18, Math.min(65, +p.dob_od || 25)), dobDo = Math.max(dobOd, Math.min(65, +p.dob_do || 45));
  return {
    naziv: t('naziv', 80, 3), tekst: t('tekst', 600, 10), naslov: d.naslov ? String(d.naslov).slice(0, 80) : null,
    cilj: d.cilj, usluga: ['igraonica', 'sivanje'].includes(d.usluga) ? d.usluga : 'ostalo', strop, od: d.od, do: d.do,
    publika: { cijela_hrvatska: !!p.cijela_hrvatska, radijus_km: Math.max(5, Math.min(80, +p.radijus_km || 25)), dob_od: dobOd, dob_do: dobDo },
    razlog: t('razlog', 2000, 10),
    slika_kljuc: d.slika_kljuc ? String(d.slika_kljuc) : null,
    landing_url: d.landing_url && /^https:\/\/[\w.-]+\/[\w./-]*$/.test(d.landing_url) ? d.landing_url : null,
  };
}

export async function predloziKampanju(env, tenant, d, agent) {
  const k = provjeriPrijedlog(d);
  if (k.slika_kljuc) {
    const s = await one(env, `SELECT slobodno, vrsta FROM knjiznica WHERE tenant_id = ? AND kljuc = ?`, tenant, k.slika_kljuc);
    if (!s?.slobodno || s.vrsta !== 'foto') throw new GreskaKampanje('Slika mora biti fotografija iz knjižnice označena „Smije u objave”');
  }
  const { n } = await one(env, `SELECT COUNT(*) AS n FROM kampanje WHERE tenant_id = ? AND status = 'ceka'`, tenant);
  if (n >= 3) throw new GreskaKampanje('Već čekaju 3 prijedloga kampanje');
  const id = novi();
  let utm = slug(k.naziv) || id;
  if (await one(env, `SELECT 1 AS x FROM kampanje WHERE tenant_id = ? AND utm_campaign = ?`, tenant, utm)) utm = `${utm}-${id.slice(0, 4)}`;
  await env.DB.prepare(`INSERT INTO kampanje (tenant_id, id, naziv, cilj, usluga, strop, od, do, publika_json, tekst, naslov, slika_kljuc, utm_campaign, landing_url, razlog, agent, kreirano, azurirano)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(tenant, id, k.naziv, k.cilj, k.usluga, k.strop, k.od, k.do, JSON.stringify(k.publika), k.tekst, k.naslov, k.slika_kljuc, utm, k.landing_url, k.razlog, agent, sada(), sada()).run();
  return { id, utm_campaign: utm, status: 'ceka' };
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

/** Stvara sve u Meti (PAUSED) i sprema id-jeve usput, pa ponovni pokušaj ne duplicira. */
async function stvoriUMeti(env, tenant, k) {
  const racun = `act_${String(env.META_OGLASNI_RACUN).replace(/^act_/, '')}`;
  const stranica = String(env.META_STRANICA_OGLASA);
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
    const hash = await slikaHash(env, racun, k.slika_kljuc);
    ids.creative = (await meta(env, 'POST', `${racun}/adcreatives`, {
      name: k.naziv,
      object_story_spec: {
        page_id: stranica, ...(env.META_IG_OGLASA ? { instagram_user_id: env.META_IG_OGLASA } : {}),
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

const stanjeUMeti = async (env, ids, status) => {
  for (const id of [ids.campaign, ids.adset, ids.ad]) if (id) await meta(env, 'POST', id, { status });
};

export async function pokreniKampanju(env, tenant, id) {
  const k = await jedna(env, tenant, id);
  if (!['odobreno', 'pauzirana', 'greska'].includes(k.status)) throw new GreskaKampanje('Pokreće se samo odobrena ili pauzirana kampanja');
  if (!oglasiPodeseni(env)) throw new GreskaKampanje('Oglasni račun nije spojen (docs/UPUTE-V3.md).');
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
    const ids = await stvoriUMeti(env, tenant, await jedna(env, tenant, id));
    await stanjeUMeti(env, ids, 'ACTIVE');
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
  if (ids.campaign) await stanjeUMeti(env, { campaign: ids.campaign }, 'PAUSED');
  await env.DB.prepare(`UPDATE kampanje SET status = ?, azurirano = ? WHERE tenant_id = ? AND id = ?`).bind(status, sada(), tenant, id).run();
  return { ok: true };
}

/** Potrošnja i rezultati iz Mete; pauzira kad je strop dosegnut ili je prošao datum. */
export async function osvjeziKampanje(env, tenant) {
  if (!oglasiPodeseni(env)) return 0;
  const aktivne = await all(env, `SELECT * FROM kampanje WHERE tenant_id = ? AND status IN ('aktivna', 'pauzirana') LIMIT 8`, tenant);
  for (const k of aktivne) {
    const ids = parse(k.meta_json) || {};
    if (!ids.campaign) continue;
    try {
      const d = await meta(env, 'GET', `${ids.campaign}/insights?fields=spend,impressions,clicks,actions&date_preset=maximum`);
      const r = d.data?.[0] || {};
      const poruke = +(r.actions || []).find((a) => /messaging_conversation_started/.test(a.action_type))?.value || 0;
      await env.DB.prepare(`UPDATE kampanje SET potroseno = ?, prikazi = ?, klikovi = ?, poruke = ?, azurirano = ? WHERE tenant_id = ? AND id = ?`)
        .bind(+r.spend || 0, +r.impressions || 0, +r.clicks || 0, poruke, sada(), tenant, k.id).run();
      if (k.status === 'aktivna' && ((+r.spend || 0) >= k.strop * 0.98 || k.do < danas())) await pauzirajKampanju(env, tenant, k.id, 'zavrsena');
      else if (k.status === 'pauzirana' && k.do < danas()) await env.DB.prepare(`UPDATE kampanje SET status = 'zavrsena' WHERE tenant_id = ? AND id = ?`).bind(tenant, k.id).run();
    } catch (e) {
      console.error('Kampanja', k.id, String(e.message || e));
    }
  }
  return aktivne.length;
}

export const pregledKampanja = async (env, tenant) => ({
  podeseno: oglasiPodeseni(env),
  kampanje: (await all(env, `SELECT * FROM kampanje WHERE tenant_id = ? ORDER BY status = 'ceka' DESC, kreirano DESC LIMIT 60`, tenant))
    .map(({ tenant_id, meta_json, publika_json, odlucio_user_id, pokretanje_od, ...k }) => ({ ...k, publika: parse(publika_json) })),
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
