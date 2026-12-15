/* Oglasni kanali osim Mete: Google Ads, ChatGPT oglasi i Pinterest.
 *
 * Svaki adapter ima isto sučelje, da ploča s kampanjom radi jednako bez obzira na kanal:
 *   podeseno(env)                      jesu li pristupi upisani
 *   stvori(env, k, ids, spremi)        stvara sve PAUSIRANO i sprema id-jeve usput (ponovni pokušaj ne duplicira)
 *   postavi(env, ids, aktivna)         uključuje ili pauzira
 *   rezultati(env, k, ids)             {potroseno, prikazi, klikovi, poruke} u eurima, s platforme
 *   tvrdiStrop                         true: platforma sama zaustavlja na stropu kampanje (lifetime budget);
 *                                      false: strop se čuva dnevnim budžetom i pauzom iz ploče
 *
 * Sve je pisano prema službenoj dokumentaciji platformi, a testirano samo protiv lažnog odgovora. Prva kampanja na
 * svakom kanalu mora biti mala i pregledana u samoj platformi (docs/UPUTE-V3.md).
 * Valuta računa mora biti EUR; inače se ništa ne stvara, jer bi iznosi stropa bili krivi.
 */

export class GreskaKampanje extends Error {}

const MIKRO = 1e6;
const dan = () => new Date().toISOString().slice(0, 10);
const bezKose = (s) => String(s || '').replace(/\/$/, '');
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };

/** Adresa na koju oglas vodi, s oznakama izvora da leadovi završe na pravoj kampanji. */
export function ciljnaAdresa(env, k, izvor, medij = 'cpc') {
  const osnova = k.landing_url || (env.WEB_DOMENA ? `https://${env.WEB_DOMENA}/${k.usluga === 'igraonica' ? 'softplay' : k.usluga === 'sivanje' ? 'banneri' : ''}` : null);
  if (!osnova) throw new GreskaKampanje('Nema adrese na koju oglas vodi');
  const u = new URL(osnova);
  u.searchParams.set('utm_source', izvor);
  u.searchParams.set('utm_medium', medij);
  u.searchParams.set('utm_campaign', k.utm_campaign);
  return u.toString();
}

function dana(k) {
  const od = k.od < dan() ? dan() : k.od;
  return Math.max(1, Math.round((Date.parse(k.do) - Date.parse(od)) / 86400000) + 1);
}

/** Fotografija iz knjižnice (R2) kao bajtovi. */
async function slikaBajtovi(env, kljuc) {
  if (!kljuc || !env.MEDIJI) throw new GreskaKampanje('Ovaj kanal traži fotografiju iz knjižnice');
  const o = await env.MEDIJI.get(kljuc);
  if (!o) throw new GreskaKampanje('Slika iz knjižnice nije pronađena');
  const bajtovi = new Uint8Array(await o.arrayBuffer());
  const tip = bajtovi[0] === 0x89 && bajtovi[1] === 0x50 ? 'image/png' : bajtovi[0] === 0xff && bajtovi[1] === 0xd8 ? 'image/jpeg' : bajtovi[0] === 0x52 && bajtovi[8] === 0x57 ? 'image/webp' : null;
  if (!tip) throw new GreskaKampanje('Slika mora biti JPEG, PNG ili WebP');
  return { bajtovi, tip };
}

async function posalji(naziv, url, opcije) {
  const r = await fetch(url, opcije);
  const t = await r.text();
  const d = parse(t) ?? {};
  if (!r.ok) {
    const e = d.error || d;
    const poruka = (typeof e === 'string' ? e : e.message || e.error_description || (Array.isArray(e.details) ? e.details.map((x) => x.errors?.map((y) => y.message).join('; ')).filter(Boolean).join('; ') : '') || d.message || t || `greška ${r.status}`);
    throw new GreskaKampanje(`${naziv}: ${String(poruka).replace(/\s+/g, ' ')}`.slice(0, 400));
  }
  return d;
}

const dobniRaspon = (od, do_) => {
  const kante = [['18-24', 18, 24], ['25-34', 25, 34], ['35-44', 35, 44], ['45-49', 45, 49], ['50-54', 50, 54], ['55-64', 55, 64], ['65+', 65, 99]];
  return kante.filter(([, a, b]) => a <= do_ && b >= od).map(([n]) => n);
};

/* ---------------------------------- Google Ads ---------------------------------- */

const googleToken = { vrijednost: null, do: 0, kljuc: '' };

async function googlePristup(env) {
  const kljuc = `${env.GOOGLE_ADS_CLIENT_ID}:${env.GOOGLE_ADS_REFRESH_TOKEN}`;
  if (googleToken.vrijednost && googleToken.kljuc === kljuc && googleToken.do > Date.now() + 60000) return googleToken.vrijednost;
  const d = await posalji('Google prijava', env.GOOGLE_OAUTH_URL || 'https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: env.GOOGLE_ADS_CLIENT_ID, client_secret: env.GOOGLE_ADS_CLIENT_SECRET, refresh_token: env.GOOGLE_ADS_REFRESH_TOKEN }),
  });
  if (!d.access_token) throw new GreskaKampanje('Google prijava: nema tokena');
  Object.assign(googleToken, { vrijednost: d.access_token, do: Date.now() + (+d.expires_in || 3000) * 1000, kljuc });
  return d.access_token;
}

const googleKupac = (env) => String(env.GOOGLE_ADS_CUSTOMER_ID).replace(/\D/g, '');

async function g(env, put, tijelo) {
  const verzija = env.GOOGLE_ADS_VERSION || 'v25';
  return posalji('Google Ads', `${bezKose(env.GOOGLE_ADS_URL || 'https://googleads.googleapis.com')}/${verzija}/customers/${googleKupac(env)}/${put}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${await googlePristup(env)}`, 'content-type': 'application/json',
      ...(env.GOOGLE_ADS_DEVELOPER_TOKEN ? { 'developer-token': env.GOOGLE_ADS_DEVELOPER_TOKEN } : {}),
      ...(env.GOOGLE_ADS_LOGIN_CUSTOMER_ID ? { 'login-customer-id': String(env.GOOGLE_ADS_LOGIN_CUSTOMER_ID).replace(/\D/g, '') } : {}),
    },
    body: JSON.stringify(tijelo),
  });
}

const gStvori = async (env, resurs, create) => {
  const d = await g(env, `${resurs}:mutate`, { operations: [{ create }] });
  const ime = d.results?.[0]?.resourceName;
  if (!ime) throw new GreskaKampanje(`Google Ads: ${resurs} nije stvoren`);
  return ime;
};

const kljucnaRijec = (s) => {
  const t = String(s).trim();
  if (/^\[.+\]$/.test(t)) return { text: t.slice(1, -1).trim(), matchType: 'EXACT' };
  return { text: t.replace(/^"|"$/g, '').trim(), matchType: 'PHRASE' };
};

const google = {
  naziv: 'Google Ads',
  tvrdiStrop: false,
  podeseno: (env) => !!(env.GOOGLE_ADS_CLIENT_ID && env.GOOGLE_ADS_CLIENT_SECRET && env.GOOGLE_ADS_REFRESH_TOKEN && env.GOOGLE_ADS_CUSTOMER_ID),

  async stvori(env, k, ids, spremi) {
    const p = parse(k.publika_json) || {}, post = parse(k.postavke_json) || {};
    if (!ids.campaign) {
      const v = await g(env, 'googleAds:search', { query: 'SELECT customer.currency_code FROM customer LIMIT 1' });
      const valuta = v.results?.[0]?.customer?.currencyCode;
      if (valuta !== 'EUR') throw new GreskaKampanje(`Google Ads račun je u valuti ${valuta || 'nepoznatoj'}; ploča radi samo s EUR.`);
    }
    if (!ids.budget) {
      // Google ne zna ukupni strop za pretragu: dnevni budžet = strop / dana, a ploča pauzira kad potrošnja dosegne ~85 % stropa.
      const dnevno = Math.max(0.01, Math.floor((k.strop / dana(k)) * 100) / 100);
      ids.budget = await gStvori(env, 'campaignBudgets', { name: `${k.naziv} #${k.id}`, amountMicros: String(Math.round(dnevno * MIKRO / 10000) * 10000), deliveryMethod: 'STANDARD', explicitlyShared: false });
      await spremi(ids);
    }
    if (!ids.campaign) {
      const od = k.od < dan() ? dan() : k.od;
      ids.campaign = await gStvori(env, 'campaigns', {
        name: k.naziv, status: 'PAUSED', advertisingChannelType: 'SEARCH', campaignBudget: ids.budget,
        manualCpc: { enhancedCpcEnabled: false },
        networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false },
        geoTargetTypeSetting: { positiveGeoTargetType: 'PRESENCE', negativeGeoTargetType: 'PRESENCE' },
        containsEuPoliticalAdvertising: 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
        startDateTime: `${od} 00:00:00`, endDateTime: `${k.do} 23:59:59`,
      });
      await spremi(ids);
    }
    if (!ids.geo) {
      const [lat, lon] = String(env.META_LOKACIJA || '45.807,16.239').split(',').map(Number);
      const operacije = [
        { create: { campaign: ids.campaign, language: { languageConstant: 'languageConstants/1039' } } },
        { create: p.cijela_hrvatska
          ? { campaign: ids.campaign, location: { geoTargetConstant: 'geoTargetConstants/2191' } }
          : { campaign: ids.campaign, proximity: { geoPoint: { latitudeInMicroDegrees: Math.round(lat * MIKRO), longitudeInMicroDegrees: Math.round(lon * MIKRO) }, radius: p.radijus_km || 25, radiusUnits: 'KILOMETERS' } } },
        ...(post.negativne || []).map((t) => ({ create: { campaign: ids.campaign, negative: true, keyword: { text: String(t).replace(/^[\["]|[\]"]$/g, ''), matchType: 'BROAD' } } })),
      ];
      await g(env, 'campaignCriteria:mutate', { operations: operacije });
      ids.geo = true;
      await spremi(ids);
    }
    if (!ids.adgroup) {
      ids.adgroup = await gStvori(env, 'adGroups', { name: `${k.naziv} – oglasi`, campaign: ids.campaign, status: 'ENABLED', type: 'SEARCH_STANDARD', cpcBidMicros: String(Math.round((post.cpc_max || 0.5) * MIKRO / 10000) * 10000) });
      await spremi(ids);
    }
    if (!ids.keywords) {
      await g(env, 'adGroupCriteria:mutate', { operations: (post.kljucne_rijeci || []).map((t) => ({ create: { adGroup: ids.adgroup, status: 'ENABLED', keyword: kljucnaRijec(t) } })) });
      ids.keywords = true;
      await spremi(ids);
    }
    if (!ids.ad) {
      ids.ad = await gStvori(env, 'adGroupAds', {
        adGroup: ids.adgroup, status: 'ENABLED',
        ad: { finalUrls: [ciljnaAdresa(env, k, 'google')], responsiveSearchAd: { headlines: post.naslovi.map((text) => ({ text })), descriptions: post.opisi.map((text) => ({ text })) } },
      });
      await spremi(ids);
    }
    return ids;
  },

  /** Samo čitanje: račun i valuta. Ništa se ne stvara. */
  async provjeri(env) {
    const d = await g(env, 'googleAds:search', { query: 'SELECT customer.descriptive_name, customer.currency_code, customer.test_account FROM customer LIMIT 1' });
    const c = d.results?.[0]?.customer || {};
    return { naziv: c.descriptiveName || '', valuta: c.currencyCode || null, probni: !!c.testAccount };
  },

  async postavi(env, ids, aktivna) {
    await g(env, 'campaigns:mutate', { operations: [{ update: { resourceName: ids.campaign, status: aktivna ? 'ENABLED' : 'PAUSED' }, updateMask: 'status' }] });
  },

  async rezultati(env, k, ids) {
    if (!/^customers\/\d+\/campaigns\/\d+$/.test(ids.campaign || '')) return null;
    const d = await g(env, 'googleAds:search', { query: `SELECT metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions FROM campaign WHERE campaign.resource_name = '${ids.campaign}'` });
    const r = { potroseno: 0, prikazi: 0, klikovi: 0, poruke: 0 };
    for (const x of d.results || []) {
      const m = x.metrics || {};
      r.potroseno += (+m.costMicros || 0) / MIKRO; r.prikazi += +m.impressions || 0; r.klikovi += +m.clicks || 0; r.poruke += Math.round(+m.conversions || 0);
    }
    return r;
  },
};

/* ---------------------------------- ChatGPT oglasi ---------------------------------- */

async function oa(env, metoda, put, tijelo, kljucPonavljanja) {
  const forma = tijelo instanceof FormData;
  return posalji('ChatGPT oglasi', `${bezKose(env.OPENAI_ADS_URL || 'https://api.ads.openai.com')}/v1/${put}`, {
    method: metoda,
    headers: { authorization: `Bearer ${env.OPENAI_ADS_API_KEY}`, ...(tijelo && !forma ? { 'content-type': 'application/json' } : {}), ...(kljucPonavljanja ? { 'Idempotency-Key': kljucPonavljanja } : {}) },
    body: tijelo ? (forma ? tijelo : JSON.stringify(tijelo)) : undefined,
  });
}

const chatgpt = {
  naziv: 'ChatGPT oglasi',
  tvrdiStrop: true,
  podeseno: (env) => !!env.OPENAI_ADS_API_KEY,

  async stvori(env, k, ids, spremi) {
    const post = parse(k.postavke_json) || {};
    const kljuc = (dio) => `${k.tenant_id}-${k.id}-${dio}`.slice(0, 64);
    if (!ids.campaign) {
      const racun = await oa(env, 'GET', 'ad_account');
      if (racun.currency && racun.currency !== 'EUR') throw new GreskaKampanje(`ChatGPT račun je u valuti ${racun.currency}; ploča radi samo s EUR.`);
    }
    if (!ids.campaign) {
      ids.campaign = (await oa(env, 'POST', 'campaigns', {
        name: k.naziv, status: 'paused', bidding_type: 'clicks',
        budget: { lifetime_spend_limit_micros: Math.round(k.strop * MIKRO) },
        targeting: { locations: { countries: ['HR'] } },
      }, kljuc('kampanja'))).id;
      await spremi(ids);
    }
    if (!ids.adgroup) {
      ids.adgroup = (await oa(env, 'POST', 'ad_groups', {
        campaign_id: ids.campaign, name: `${k.naziv} – grupa`, status: 'paused', context_hints: post.kontekst || [],
        bidding_config: { billing_event_type: 'click', strategy: 'fixed_bid', max_bid_micros: Math.round((post.cpc_max || 1) * MIKRO) },
      }, kljuc('grupa'))).id;
      await spremi(ids);
    }
    if (!ids.file) {
      const { bajtovi, tip } = await slikaBajtovi(env, k.slika_kljuc);
      const f = new FormData();
      f.append('file', new Blob([bajtovi], { type: tip }), `oglas.${tip.split('/')[1]}`);
      ids.file = (await oa(env, 'POST', 'upload', f)).file_id;
      await spremi(ids);
    }
    if (!ids.ad) {
      ids.ad = (await oa(env, 'POST', 'ads', {
        ad_group_id: ids.adgroup, name: k.naziv, status: 'paused',
        creative: { type: 'chat_card', title: k.naslov, body: k.tekst, target_url: ciljnaAdresa(env, k, 'chatgpt'), file_id: ids.file },
      }, kljuc('oglas'))).id;
      await spremi(ids);
    }
    return ids;
  },

  async provjeri(env) {
    const a = await oa(env, 'GET', 'ad_account');
    return { naziv: a.account_name || a.brand_name || a.name || '', valuta: a.currency || null };
  },

  async postavi(env, ids, aktivna) {
    if (aktivna) {
      await oa(env, 'POST', `ads/${ids.ad}/activate`);
      await oa(env, 'POST', `ad_groups/${ids.adgroup}/activate`);
      await oa(env, 'POST', `campaigns/${ids.campaign}/activate`);
    } else await oa(env, 'POST', `campaigns/${ids.campaign}/pause`);
  },

  async rezultati(env, k, ids) {
    if (!/^[\w-]+$/.test(ids.campaign || '')) return null;
    const q = new URLSearchParams({ time_granularity: 'none' });
    for (const f of ['campaign.impressions', 'campaign.clicks', 'campaign.spend']) q.append('fields[]', f);
    const od = Math.floor(Date.parse(`${k.od < dan() ? k.od : dan()}T00:00:00Z`) / 1000) - 86400;
    q.append('time_ranges[]', JSON.stringify({ type: 'unix_range', start: od, end: Math.floor(Date.now() / 1000) - 60 }));
    const d = await oa(env, 'GET', `campaigns/${ids.campaign}/insights?${q}`);
    const r = { potroseno: 0, prikazi: 0, klikovi: 0, poruke: 0 };
    for (const x of d.data || []) { r.potroseno += +x.spend || 0; r.prikazi += +x.impressions || 0; r.klikovi += +x.clicks || 0; }
    return r;
  },
};

/* ---------------------------------- Pinterest ---------------------------------- */

const pinToken = { vrijednost: null, do: 0 };

async function pinPristup(env) {
  if (env.PINTEREST_TOKEN) return env.PINTEREST_TOKEN;
  if (pinToken.vrijednost && pinToken.do > Date.now() + 60000) return pinToken.vrijednost;
  const d = await posalji('Pinterest prijava', `${bezKose(env.PINTEREST_URL || 'https://api.pinterest.com')}/v5/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${btoa(`${env.PINTEREST_APP_ID}:${env.PINTEREST_APP_SECRET}`)}` },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: env.PINTEREST_REFRESH_TOKEN }),
  });
  if (!d.access_token) throw new GreskaKampanje('Pinterest prijava: nema tokena');
  Object.assign(pinToken, { vrijednost: d.access_token, do: Date.now() + (+d.expires_in || 3000) * 1000 });
  return d.access_token;
}

async function pin(env, metoda, put, tijelo) {
  return posalji('Pinterest', `${bezKose(env.PINTEREST_URL || 'https://api.pinterest.com')}/v5/${put}`, {
    method: metoda, headers: { authorization: `Bearer ${await pinPristup(env)}`, ...(tijelo ? { 'content-type': 'application/json' } : {}) },
    body: tijelo ? JSON.stringify(tijelo) : undefined,
  });
}

const pinRacun = (env) => `ad_accounts/${String(env.PINTEREST_AD_ACCOUNT_ID).replace(/\D/g, '')}`;

/** Pinterest vraća {items:[{data, exceptions}]} za svaku skupnu operaciju. */
const pinPrvi = (d, sto) => {
  const it = d.items?.[0];
  if (!it || it.exceptions?.length || !it.data?.id) throw new GreskaKampanje(`Pinterest: ${sto}: ${it?.exceptions?.map((x) => x.message).join('; ') || 'nije stvoreno'}`.slice(0, 400));
  return String(it.data.id);
};

const pinterest = {
  naziv: 'Pinterest',
  tvrdiStrop: true,
  podeseno: (env) => !!((env.PINTEREST_TOKEN || (env.PINTEREST_APP_ID && env.PINTEREST_APP_SECRET && env.PINTEREST_REFRESH_TOKEN)) && env.PINTEREST_AD_ACCOUNT_ID && env.PINTEREST_BOARD_ID),

  async stvori(env, k, ids, spremi) {
    const p = parse(k.publika_json) || {}, post = parse(k.postavke_json) || {};
    const racun = pinRacun(env);
    if (!ids.campaign) {
      const a = await pin(env, 'GET', racun);
      if (a.currency && a.currency !== 'EUR') throw new GreskaKampanje(`Pinterest račun je u valuti ${a.currency}; ploča radi samo s EUR.`);
    }
    if (!ids.pin) {
      const { bajtovi, tip } = await slikaBajtovi(env, k.slika_kljuc);
      let s = '';
      for (let i = 0; i < bajtovi.length; i += 0x8000) s += String.fromCharCode(...bajtovi.subarray(i, i + 0x8000));
      ids.pin = String((await pin(env, 'POST', 'pins', {
        board_id: String(env.PINTEREST_BOARD_ID), title: (k.naslov || k.naziv).slice(0, 100), description: k.tekst.slice(0, 500), link: ciljnaAdresa(env, k, 'pinterest'),
        media_source: { source_type: 'image_base64', content_type: tip, data: btoa(s) },
      })).id);
      await spremi(ids);
    }
    if (!ids.campaign) {
      const start = Math.max(Math.floor(Date.parse(`${k.od}T06:00:00Z`) / 1000), Math.floor(Date.now() / 1000) + 3600);
      ids.campaign = pinPrvi(await pin(env, 'POST', `${racun}/campaigns`, [{
        name: k.naziv, status: 'PAUSED', objective_type: 'CONSIDERATION', lifetime_spend_cap: Math.round(k.strop * MIKRO),
        start_time: start, end_time: Math.floor(Date.parse(`${k.do}T22:00:00Z`) / 1000),
      }]), 'kampanja');
      await spremi(ids);
    }
    if (!ids.adgroup) {
      ids.adgroup = pinPrvi(await pin(env, 'POST', `${racun}/ad_groups`, [{
        name: `${k.naziv} – grupa`, campaign_id: ids.campaign, status: 'PAUSED', billable_event: 'CLICKTHROUGH', auto_targeting_enabled: true,
        targeting_spec: { GEO: ['HR'], AGE_BUCKET: dobniRaspon(p.dob_od || 25, p.dob_do || 45), TARGETING_STRATEGY: ['CHOOSE_YOUR_OWN'] },
        ...(post.cpc_max ? { bid_in_micro_currency: Math.round(post.cpc_max * MIKRO) } : {}),
      }]), 'grupa oglasa');
      await spremi(ids);
    }
    if (!ids.keywords) {
      if ((post.kljucne_rijeci || []).length) {
        await pin(env, 'POST', `${racun}/keywords`, { parent_id: ids.adgroup, keywords: post.kljucne_rijeci.map((t) => ({ match_type: 'BROAD', value: String(t).trim() })) });
      }
      ids.keywords = true;
      await spremi(ids);
    }
    if (!ids.ad) {
      ids.ad = pinPrvi(await pin(env, 'POST', `${racun}/ads`, [{ ad_group_id: ids.adgroup, creative_type: 'REGULAR', pin_id: ids.pin, name: k.naziv, status: 'PAUSED' }]), 'oglas');
      await spremi(ids);
    }
    return ids;
  },

  async provjeri(env) {
    const a = await pin(env, 'GET', pinRacun(env));
    return { naziv: a.name || '', valuta: a.currency || null };
  },

  async postavi(env, ids, aktivna) {
    const racun = pinRacun(env), status = aktivna ? 'ACTIVE' : 'PAUSED';
    if (aktivna) {
      await pin(env, 'PATCH', `${racun}/ads`, [{ id: ids.ad, status }]);
      await pin(env, 'PATCH', `${racun}/ad_groups`, [{ id: ids.adgroup, status }]);
    }
    await pin(env, 'PATCH', `${racun}/campaigns`, [{ id: ids.campaign, status }]);
  },

  async rezultati(env, k, ids) {
    if (!/^\d+$/.test(ids.campaign || '')) return null;
    const q = new URLSearchParams({ campaign_ids: ids.campaign, start_date: k.od < dan() ? k.od : dan(), end_date: dan(), columns: 'SPEND_IN_MICRO_DOLLAR,IMPRESSION_1,CLICKTHROUGH_1', granularity: 'TOTAL' });
    const d = await pin(env, 'GET', `${pinRacun(env)}/campaigns/analytics?${q}`);
    const r = { potroseno: 0, prikazi: 0, klikovi: 0, poruke: 0 };
    for (const x of Array.isArray(d) ? d : d.items || []) {
      const m = x.metrics || x;
      r.potroseno += (+m.SPEND_IN_MICRO_DOLLAR || 0) / MIKRO; r.prikazi += +m.IMPRESSION_1 || 0; r.klikovi += +m.CLICKTHROUGH_1 || 0;
    }
    return r;
  },
};

export const ADAPTERI = { google, chatgpt, pinterest };

/** Kanali koje ploča vodi sama jer su pristupi upisani (Meta se dodaje u kampanje.js). */
export const povezaniKanali = (env) => Object.keys(ADAPTERI).filter((x) => ADAPTERI[x].podeseno(env));

/** Provjera spajanja, samo čitanje: za svaki kanal s upisanim pristupima kaže radi li, koji je račun i u kojoj valuti. */
export async function provjeriSpajanja(env) {
  const r = [];
  for (const [kanal, a] of Object.entries(ADAPTERI)) {
    if (!a.podeseno(env)) { r.push({ kanal, naziv: a.naziv, ok: false, spojeno: false }); continue; }
    try {
      const x = await a.provjeri(env);
      r.push({ kanal, naziv: a.naziv, spojeno: true, ok: x.valuta === 'EUR', ...x, greska: x.valuta === 'EUR' ? null : `Račun je u valuti ${x.valuta || 'nepoznatoj'}; ploča radi samo s EUR.` });
    } catch (e) { r.push({ kanal, naziv: a.naziv, spojeno: true, ok: false, greska: String(e.message || e).slice(0, 300) }); }
  }
  return r;
}

/** Provjera prijedloga za kanal; baca GreskaKampanje s porukom koju agent razumije. */
export function provjeriPostavke(kanal, d, k) {
  const p = d.postavke && typeof d.postavke === 'object' ? d.postavke : {};
  const popis = (ime, min, max, duljina) => {
    const v = (Array.isArray(p[ime]) ? p[ime] : []).map((x) => String(x).trim()).filter(Boolean);
    if (v.length < min || v.length > max) throw new GreskaKampanje(`postavke.${ime}: ${min} do ${max} stavki`);
    for (const x of v) if (x.length > duljina) throw new GreskaKampanje(`postavke.${ime}: „${x.slice(0, 20)}…” ima više od ${duljina} znakova`);
    return v;
  };
  const cpc = p.cpc_max == null ? null : +p.cpc_max;
  if (cpc != null && !(cpc >= 0.05 && cpc <= 10)) throw new GreskaKampanje('postavke.cpc_max: 0,05 do 10 € po kliku');
  if (kanal === 'google') {
    return { kljucne_rijeci: popis('kljucne_rijeci', 1, 20, 80), negativne: popis('negativne', 0, 40, 60), naslovi: popis('naslovi', 3, 15, 30), opisi: popis('opisi', 2, 4, 90), cpc_max: cpc ?? 0.5 };
  }
  if (kanal === 'chatgpt' || kanal === 'pinterest') {
    if (!k.publika.cijela_hrvatska) throw new GreskaKampanje(`${kanal === 'chatgpt' ? 'ChatGPT oglasi' : 'Pinterest'} ciljaju samo državu: postavi publika.cijela_hrvatska. Lokalnu igraonicu vodi na Metu ili Google.`);
    if (!k.slika_kljuc) throw new GreskaKampanje('Ovaj kanal traži fotografiju iz knjižnice (slika_kljuc)');
  }
  if (kanal === 'chatgpt') {
    if (!k.naslov || k.naslov.length < 3 || k.naslov.length > 50) throw new GreskaKampanje('naslov: 3 do 50 znakova za ChatGPT oglase');
    if (k.tekst.length > 100) throw new GreskaKampanje('tekst: najviše 100 znakova za ChatGPT oglase');
    return { kontekst: popis('kontekst', 1, 5, 120), cpc_max: cpc ?? 1 };
  }
  if (kanal === 'pinterest') return { kljucne_rijeci: popis('kljucne_rijeci', 0, 20, 80), ...(cpc ? { cpc_max: cpc } : {}) };
  return {};
}
