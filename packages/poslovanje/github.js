/* Promjene web stranice isključivo kroz GitHub pull request. Agent smije otvoriti PR na svojoj grani (agent/…);
 * spajanje radi samo vlasnik klikom na ploči. Sadržaj se provjerava prije upisa: nema novih skripti ni obrazaca,
 * a landing stranice se slažu iz predloška preuzetog s postojeće stranice. */

const API = 'https://api.github.com';
const NAJVISE_OTVORENIH = 10;
const NAJVISE_DATOTEKA = 5;
const NAJVECA = 150000;
const sada = () => new Date().toISOString();
const rand = () => crypto.randomUUID().replaceAll('-', '').slice(0, 6);
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();

export class GreskaGithub extends Error {}
export const githubPodesen = (env) => !!env.GITHUB_TOKEN;

const DOPUSTENE = [
  /^akcija\/[a-z0-9-]{1,60}\/index\.html$/, /^vodici\/[a-z0-9-]{1,80}\.html$/, /^[a-z0-9-]{1,60}\.html$/,
  /^sitemap\.xml$/, /^llms\.txt$/, /^_redirects$/, /^cjenici\/[\w.-]{1,120}\.csv$/,
];
export const dopustenaPutanja = (p) => typeof p === 'string' && !p.includes('..') && DOPUSTENE.some((r) => r.test(p));

async function gh(env, metoda, put, tijelo, { moze404 = false } = {}) {
  if (!env.GITHUB_TOKEN) throw new GreskaGithub('GitHub nije spojen (GITHUB_TOKEN). Upute: docs/UPUTE-V3.md');
  const r = await fetch(`${(env.GITHUB_API || API).replace(/\/$/, '')}${put}`, {
    method: metoda,
    headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'ploca-agenata', 'x-github-api-version': '2022-11-28', ...(tijelo ? { 'content-type': 'application/json' } : {}) },
    body: tijelo ? JSON.stringify(tijelo) : undefined,
  });
  if (r.status === 404 && moze404) return null;
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new GreskaGithub(`GitHub ${r.status}: ${String(d.message || '').slice(0, 200)}`);
  return d;
}

const b64uTekst = (t) => { let s = ''; for (const b of new TextEncoder().encode(t)) s += String.fromCharCode(b); return btoa(s); };
const izB64 = (b) => new TextDecoder().decode(Uint8Array.from(atob(String(b).replace(/\s/g, '')), (c) => c.charCodeAt(0)));

/** Web stranica iz tablice; prvi put se upiše iz postavki Workera (WEB_*). */
export async function webZa(env, tenant, id = null) {
  if (env.WEB_DOMENA && (env.WEB_ZAKUPAC || 'piccolini') === tenant) {
    // Upiše glavnu stranicu; kasnije dodane postavke (GSC, GA4) popune prazna polja, a ručne izmjene ostaju.
    await env.DB.prepare(`INSERT INTO webovi (tenant_id, id, naziv, domena, gsc_svojstvo, ga4_svojstvo, repo, grana) VALUES (?, 'glavna', ?, ?, ?, ?, ?, 'main')
      ON CONFLICT (tenant_id, id) DO UPDATE SET gsc_svojstvo = COALESCE(gsc_svojstvo, excluded.gsc_svojstvo), ga4_svojstvo = COALESCE(ga4_svojstvo, excluded.ga4_svojstvo), repo = COALESCE(repo, excluded.repo)`)
      .bind(tenant, env.WEB_NAZIV || env.WEB_DOMENA, env.WEB_DOMENA, env.GSC_SVOJSTVO || null, env.GA4_SVOJSTVO || null, env.WEB_REPO || null).run();
  }
  const r = id ? await one(env, `SELECT * FROM webovi WHERE tenant_id = ? AND id = ?`, tenant, id)
    : await one(env, `SELECT * FROM webovi WHERE tenant_id = ? AND aktivno = 1 ORDER BY id = 'glavna' DESC, id LIMIT 1`, tenant);
  if (!r) throw new GreskaGithub('Web stranica nije upisana');
  return r;
}

async function datoteka(env, web, put, ref, { moze404 = false } = {}) {
  const d = await gh(env, 'GET', `/repos/${web.repo}/contents/${put.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref || web.grana)}`, null, { moze404 });
  if (!d) return null;
  if (Array.isArray(d)) return d;
  return { sha: d.sha, sadrzaj: izB64(d.content), velicina: d.size };
}

export async function popisDatoteka(env, tenant, web_id, mapa = '') {
  const web = await webZa(env, tenant, web_id);
  if (mapa && (mapa.includes('..') || !/^[\w-]+(\/[\w-]+)*$/.test(mapa))) throw new GreskaGithub('Neispravna mapa');
  const d = await datoteka(env, web, mapa, web.grana);
  return (Array.isArray(d) ? d : []).map((x) => ({ putanja: x.path, vrsta: x.type, velicina: x.size }));
}

export async function procitajDatoteku(env, tenant, web_id, putanja) {
  const web = await webZa(env, tenant, web_id);
  if (putanja.includes('..') || putanja.startsWith('.') || !/\.(html|css|xml|txt|csv|js|json)$|^_redirects$/.test(putanja)) throw new GreskaGithub('Ta se datoteka ne čita');
  const d = await datoteka(env, web, putanja, web.grana, { moze404: true });
  if (!d) throw new GreskaGithub('Datoteka ne postoji');
  if (d.sadrzaj.length > NAJVECA) throw new GreskaGithub('Datoteka je prevelika');
  return { putanja, sadrzaj: d.sadrzaj };
}

const skripte = (h) => [...String(h).matchAll(/<script\b[^>]*>[\s\S]*?<\/script\b[^>]*>/gi)].map((m) => m[0].replace(/\s+/g, ' '));
const jsonLd = (s) => /^<script\b[^>]*type="application\/ld\+json"[^>]*>/i.test(s) && (() => { try { JSON.parse(s.replace(/^<script[^>]*>|<\/script\s*>$/gi, '')); return true; } catch { return false; } })();
const broj = (s, re) => (String(s).match(re) || []).length;
/* Vanjski resursi koje preglednik sam dohvaća: src, srcset, poster, data, href na <link>/<use> i url() u stilovima */
const VANJSKI = [
  /[\s/"'](?:src|srcset|poster|data)\s*=\s*["']?\s*(?:https?:)?\/\/([^/"'\s>]+)/gi,
  /<(?:link|use|image)\b[^>]*?href\s*=\s*["']?\s*(?:https?:)?\/\/([^/"'\s>]+)/gi,
  /(?:url\(|@import\s)\s*["']?\s*(?:https?:)?\/\/([^/"'\s>)]+)/gi,
];
const hostovi = (h) => new Set(VANJSKI.flatMap((re) => [...String(h).matchAll(re)].map((m) => m[1].toLowerCase())));
const akcije = (h) => new Set([...String(h).matchAll(/[\s/"'](?:form)?action\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+))/gi)].map((m) => m[1] ?? m[2] ?? m[3]));
const ZABRANJENO = [
  [/(?<=[\s/"'])on[a-z]+\s*=/gi, 'on* atribut'],
  [/javascript\s*:/gi, 'javascript: poveznica'],
  [/(?:href|src|action|formaction)\s*=\s*["']?[^"'>\s]*&(?:#|colon|tab|newline)/gi, 'kodirani znakovi u adresi'],
  [/<iframe\b/gi, 'iframe'],
  [/<(?:object|embed|base)\b/gi, 'object/embed/base'],
  [/http-equiv\s*=\s*["']?\s*refresh/gi, 'preusmjeravanje'],
];

/** Baca grešku ako izmjena uvodi išta aktivno što prije nije postojalo. `uzori` su postojeće verzije (i index.html). */
export function provjeriSadrzaj(putanja, novi, stari = '', uzori = [], domena = '') {
  if (typeof novi !== 'string' || !novi.trim()) throw new GreskaGithub(`${putanja}: prazan sadržaj`);
  if (novi.length > NAJVECA) throw new GreskaGithub(`${putanja}: prevelika datoteka`);
  const svi = [stari, ...uzori].join('\n');
  if (putanja === '_redirects') {
    const prije = new Set(stari.split('\n').map((l) => l.trim()));
    for (const l of novi.split('\n').map((x) => x.trim())) {
      if (!l || l.startsWith('#') || prije.has(l)) continue;
      if (!/^\/cjenici\/[\w.-]+\s+\/cjenici\/[\w.-]+\s+30[12]$/.test(l)) throw new GreskaGithub('_redirects: dopuštena su samo preusmjeravanja unutar /cjenici/');
    }
    return;
  }
  if (!putanja.endsWith('.html')) return;
  const dopustene = new Set(skripte(svi));
  for (const s of skripte(novi)) if (!dopustene.has(s) && !jsonLd(s)) throw new GreskaGithub(`${putanja}: nova skripta nije dopuštena`);
  if (broj(novi, /<script\b/gi) !== skripte(novi).length) throw new GreskaGithub(`${putanja}: nezatvorena skripta nije dopuštena`);
  for (const [re, ime] of ZABRANJENO) {
    if (broj(novi, re) > broj(stari, re)) throw new GreskaGithub(`${putanja}: ${ime} nije dopušten`);
  }
  const smije = hostovi(svi); if (domena) { smije.add(domena.toLowerCase()); smije.add(domena.toLowerCase().replace(/^www\./, '')); }
  for (const h of hostovi(novi)) if (!smije.has(h)) throw new GreskaGithub(`${putanja}: vanjski resurs s ${h} nije dopušten`);
  const staraAkcije = akcije(svi);
  for (const a of akcije(novi)) if (!staraAkcije.has(a)) throw new GreskaGithub(`${putanja}: novi obrazac (action="${a}") nije dopušten`);
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const izIndexa = (html, re) => re.exec(html)?.[0] ?? '';

export const SMJESTAJI = ['podstranica', 'korijen', 'vodic'];
export function putanjaZa(smjestaj, slug) {
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) throw new GreskaGithub('slug: mala slova, brojke i crtice (3 do 60)');
  if (smjestaj === 'podstranica') return { putanja: `akcija/${slug}/index.html`, url: `/akcija/${slug}/` };
  if (smjestaj === 'korijen') return { putanja: `${slug}.html`, url: `/${slug}` };
  if (smjestaj === 'vodic') return { putanja: `vodici/${slug}.html`, url: `/vodici/${slug}` };
  throw new GreskaGithub(`smjestaj: ${SMJESTAJI.join(', ')}`);
}

/** HTML stranice iz strukturiranog sadržaja; zaglavlje, podnožje i skripte preuzimaju se s postojeće stranice. */
export function slozi(indexHtml, domena, d, url) {
  const indeksirati = d.smjestaj !== 'podstranica';
  const zaglavljeSkripte = skripte(izIndexa(indexHtml, /<head\b[\s\S]*?<\/head>/i)).length
    ? [...izIndexa(indexHtml, /<head\b[\s\S]*?<\/head>/i).matchAll(/<script\b(?![^>]*ld\+json)[^>]*>[\s\S]*?<\/script>/gi)].map((m) => m[0]).join('\n  ') : '';
  const vrh = izIndexa(indexHtml, /<header class="vrh">[\s\S]*?<\/header>/i);
  const dno = izIndexa(indexHtml, /<footer\b[\s\S]*?<\/footer>/i);
  const krajnje = [...indexHtml.slice(indexHtml.indexOf('</footer>')).matchAll(/<script\b[^>]*\bsrc="\/[^"]+"[^>]*><\/script>/gi)].map((m) => m[0]).join('\n  ');
  const cta = d.usluga === 'sivanje' ? '/banneri' : d.usluga === 'igraonica' ? '/softplay' : '/kontakt';
  const slika = d.slika && /^\/?[\w./-]+\.(jpe?g|png|webp|svg)$/i.test(d.slika) && !d.slika.includes('..') ? `/${d.slika.replace(/^\//, '')}` : null;
  const odjeljci = (d.odjeljci || []).slice(0, 8).map((o) => `
    <section class="section"><div class="container">
      <h2>${esc(o.naslov)}</h2>${o.tekst ? `\n      <p>${esc(o.tekst)}</p>` : ''}${o.stavke?.length ? `\n      <ul>${o.stavke.slice(0, 10).map((s) => `<li>${esc(s)}</li>`).join('')}</ul>` : ''}
    </div></section>`).join('');
  const gumb = `<a class="btn btn-primary" href="${cta}">${esc(d.cta_tekst || 'Pošaljite upit')}</a>`;
  return `<!DOCTYPE html>
<html lang="hr" class="no-js">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  ${zaglavljeSkripte}
  <title>${esc(d.naslov)} | Piccolini Play</title>
  <meta name="description" content="${esc(d.opis_meta)}" />
  <meta name="robots" content="${indeksirati ? 'index, follow' : 'noindex, follow'}" />
  <link rel="canonical" href="https://${esc(domena)}${url}" />
  <link rel="stylesheet" href="/style.css" />
  <link rel="stylesheet" href="/css/okvir.css" />
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
</head>
<body>
  <a class="skip-link" href="#glavni-sadrzaj">Preskoči na sadržaj</a>
  ${vrh}
  <main id="glavni-sadrzaj">
    <header class="article-hero"><div class="container">
      <h1 class="article-title">${esc(d.hero || d.naslov)}</h1>
      <p class="article-subtitle">${esc(d.podnaslov)}</p>
      <p>${gumb}</p>${slika ? `\n      <img src="${slika}" alt="${esc(d.slika_opis || d.naslov)}" style="max-width:100%;height:auto;border-radius:12px" />` : ''}
    </div></header>${odjeljci}
    <section class="section"><div class="container"><p>${gumb}</p></div></section>
  </main>
  ${dno}
  ${krajnje}
</body>
</html>
`;
}

const uSitemap = (xml, loc) => (xml.includes(`<loc>${loc}</loc>`) ? xml
  : xml.replace('</urlset>', `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${sada().slice(0, 10)}</lastmod>\n  </url>\n</urlset>`));

/** Otvara PR s datotekama. `provjereno`: sadržaj složen iz predloška ne prolazi provjeru skripti (sami smo ga složili). */
export async function otvoriPr(env, tenant, { web_id, naslov, opis = '', datoteke, agent, kampanja_id = null, slug = 'izmjena' }, { provjereno = new Set() } = {}) {
  const web = await webZa(env, tenant, web_id);
  if (!web.repo) throw new GreskaGithub('Za stranicu nije upisan repozitorij (WEB_REPO).');
  if (!datoteke?.length || datoteke.length > NAJVISE_DATOTEKA) throw new GreskaGithub(`1 do ${NAJVISE_DATOTEKA} datoteka`);
  const { n } = await one(env, `SELECT COUNT(*) AS n FROM pull_requesti WHERE tenant_id = ? AND status = 'otvoren'`, tenant);
  if (n >= NAJVISE_OTVORENIH) throw new GreskaGithub('Previše otvorenih prijedloga stranice; vlasnik ih prvo pregleda.');
  const index = await datoteka(env, web, 'index.html', web.grana);
  const spremne = [];
  for (const f of datoteke) {
    if (!dopustenaPutanja(f.putanja)) throw new GreskaGithub(`Putanja nije dopuštena: ${f.putanja}`);
    const stara = await datoteka(env, web, f.putanja, web.grana, { moze404: true });
    if (!provjereno.has(f.putanja)) provjeriSadrzaj(f.putanja, f.sadrzaj, stara?.sadrzaj ?? '', [index.sadrzaj], web.domena);
    spremne.push({ ...f, sha: stara?.sha });
  }
  const osnova = await gh(env, 'GET', `/repos/${web.repo}/git/ref/heads/${web.grana}`);
  const grana = `agent/${String(slug).replace(/[^a-z0-9-]/g, '').slice(0, 40) || 'izmjena'}-${rand()}`;
  await gh(env, 'POST', `/repos/${web.repo}/git/refs`, { ref: `refs/heads/${grana}`, sha: osnova.object.sha });
  for (const f of spremne) {
    await gh(env, 'PUT', `/repos/${web.repo}/contents/${f.putanja.split('/').map(encodeURIComponent).join('/')}`,
      { message: `${naslov}: ${f.putanja}`, content: b64uTekst(f.sadrzaj), branch: grana, ...(f.sha ? { sha: f.sha } : {}) });
  }
  const pr = await gh(env, 'POST', `/repos/${web.repo}/pulls`, { title: String(naslov).slice(0, 120), head: grana, base: web.grana, body: `${String(opis).slice(0, 3000)}\n\n_Predložio agent: ${agent || 'ploča'}. Spaja se samo klikom na ploči ili u GitHubu._` });
  await env.DB.prepare(`INSERT INTO pull_requesti (tenant_id, web_id, broj, naslov, grana, status, url, kampanja_id, agent, opis, datoteke_json, kreirano, azurirano)
    VALUES (?, ?, ?, ?, ?, 'otvoren', ?, ?, ?, ?, ?, ?, ?)`)
    .bind(tenant, web.id, pr.number, String(naslov).slice(0, 120), grana, pr.html_url, kampanja_id, agent || null, String(opis).slice(0, 1000), JSON.stringify(spremne.map((f) => f.putanja)), sada(), sada()).run();
  return { broj: pr.number, url: pr.html_url, grana };
}

/** Landing ili SEO stranica iz predloška. */
export async function predloziStranicu(env, tenant, d, agent) {
  const web = await webZa(env, tenant, d.web_id);
  if (!SMJESTAJI.includes(d.smjestaj)) throw new GreskaGithub(`smjestaj: ${SMJESTAJI.join(', ')}`);
  if (!String(d.razlog || '').trim()) throw new GreskaGithub('Obrazloži smještaj (razlog)');
  for (const [k, max] of [['naslov', 70], ['opis_meta', 170], ['podnaslov', 300]]) {
    if (!String(d[k] || '').trim() || String(d[k]).length > max) throw new GreskaGithub(`${k}: obavezno, najviše ${max} znakova`);
  }
  const { putanja, url } = putanjaZa(d.smjestaj, d.slug);
  if (await datoteka(env, web, putanja, web.grana, { moze404: true })) throw new GreskaGithub(`Stranica ${putanja} već postoji; za izmjenu koristi predlozi_izmjenu_stranice.`);
  const index = await datoteka(env, web, 'index.html', web.grana);
  const datoteke = [{ putanja, sadrzaj: slozi(index.sadrzaj, web.domena, d, url) }];
  const provjereno = new Set([putanja]);
  if (d.smjestaj !== 'podstranica') {
    const sm = await datoteka(env, web, 'sitemap.xml', web.grana, { moze404: true });
    if (sm) { datoteke.push({ putanja: 'sitemap.xml', sadrzaj: uSitemap(sm.sadrzaj, `https://${web.domena}${url}`) }); provjereno.add('sitemap.xml'); }
  }
  const pr = await otvoriPr(env, tenant, { web_id: web.id, naslov: `Stranica: ${d.naslov}`, opis: `Smještaj: ${d.smjestaj}. ${d.razlog}`, datoteke, agent, kampanja_id: d.kampanja_id ?? null, slug: d.slug }, { provjereno });
  const adresa = `https://${web.domena}${url}`;
  if (d.kampanja_id) {
    await env.DB.prepare(`UPDATE kampanje SET smjestaj = ?, smjestaj_razlog = ?, landing_url = ?, pr_broj = ?, azurirano = ? WHERE tenant_id = ? AND id = ?`)
      .bind(d.smjestaj, String(d.razlog).slice(0, 500), adresa, pr.broj, sada(), tenant, d.kampanja_id).run();
  }
  return { ...pr, adresa };
}

/** Osvježi stanje PR-ova i pronađi pregledni link (Cloudflare ga upiše u komentar). */
export async function sinkronizirajPr(env, tenant) {
  const otvoreni = await all(env, `SELECT p.*, w.repo FROM pull_requesti p JOIN webovi w ON w.tenant_id = p.tenant_id AND w.id = p.web_id WHERE p.tenant_id = ? AND p.status = 'otvoren' LIMIT 10`, tenant);
  for (const p of otvoreni) {
    try {
      const pr = await gh(env, 'GET', `/repos/${p.repo}/pulls/${p.broj}`);
      const status = pr.merged ? 'spojen' : pr.state === 'closed' ? 'zatvoren' : 'otvoren';
      let pregled = p.pregled_url;
      if (!pregled) {
        const komentari = await gh(env, 'GET', `/repos/${p.repo}/issues/${p.broj}/comments?per_page=20`);
        pregled = komentari.map((k) => /https:\/\/[\w.-]+\.workers\.dev[\w./-]*/.exec(k.body || '')?.[0]).find(Boolean) || null;
      }
      await env.DB.prepare(`UPDATE pull_requesti SET status = ?, pregled_url = ?, azurirano = ? WHERE tenant_id = ? AND web_id = ? AND broj = ?`)
        .bind(status, pregled, sada(), tenant, p.web_id, p.broj).run();
    } catch (e) { console.error('PR', p.broj, String(e.message || e)); }
  }
  return otvoreni.length;
}

const prIzBaze = async (env, tenant, web_id, br) => {
  const p = await one(env, `SELECT p.*, w.repo FROM pull_requesti p JOIN webovi w ON w.tenant_id = p.tenant_id AND w.id = p.web_id WHERE p.tenant_id = ? AND p.web_id = ? AND p.broj = ?`, tenant, web_id, br);
  if (!p) throw new GreskaGithub('Prijedlog ne postoji');
  if (p.status !== 'otvoren') throw new GreskaGithub('Prijedlog je već riješen');
  return p;
};

/** Samo vlasnik (dashboard): spoji PR. */
export async function spojiPr(env, tenant, web_id, br) {
  const p = await prIzBaze(env, tenant, web_id, br);
  const pr = await gh(env, 'GET', `/repos/${p.repo}/pulls/${br}`);
  if (pr.head.ref !== p.grana || !p.grana.startsWith('agent/')) throw new GreskaGithub('Grana prijedloga se promijenila; spoji ga u GitHubu.');
  await gh(env, 'PUT', `/repos/${p.repo}/pulls/${br}/merge`, { merge_method: 'squash', sha: pr.head.sha });
  await env.DB.prepare(`UPDATE pull_requesti SET status = 'spojen', azurirano = ? WHERE tenant_id = ? AND web_id = ? AND broj = ?`).bind(sada(), tenant, web_id, br).run();
  await gh(env, 'DELETE', `/repos/${p.repo}/git/refs/heads/${p.grana}`).catch(() => {});
  return { ok: true };
}

export async function vratiPr(env, tenant, web_id, br, komentar, zatvori = false) {
  const p = await prIzBaze(env, tenant, web_id, br);
  const k = String(komentar || '').trim();
  if (!zatvori && k.length < 5) throw new GreskaGithub('Napiši komentar');
  if (k) await gh(env, 'POST', `/repos/${p.repo}/issues/${br}/comments`, { body: `Vlasnik: ${k.slice(0, 2000)}` });
  if (zatvori) await gh(env, 'PATCH', `/repos/${p.repo}/pulls/${br}`, { state: 'closed' });
  await env.DB.prepare(`UPDATE pull_requesti SET komentar = ?, vraceno = ?, status = ?, azurirano = ? WHERE tenant_id = ? AND web_id = ? AND broj = ?`)
    .bind(k || null, zatvori ? 0 : 1, zatvori ? 'zatvoren' : 'otvoren', sada(), tenant, web_id, br).run();
  return { ok: true };
}

/** Agent nakon komentara vlasnika mijenja datoteke na istoj grani. */
export async function dopuniPr(env, tenant, web_id, br, datoteke) {
  const p = await prIzBaze(env, tenant, web_id, br);
  const web = await webZa(env, tenant, web_id);
  const index = await datoteka(env, web, 'index.html', web.grana);
  for (const f of datoteke.slice(0, NAJVISE_DATOTEKA)) {
    if (!dopustenaPutanja(f.putanja)) throw new GreskaGithub(`Putanja nije dopuštena: ${f.putanja}`);
    const naGrani = await datoteka(env, web, f.putanja, p.grana, { moze404: true });
    const osnovna = await datoteka(env, web, f.putanja, web.grana, { moze404: true });
    provjeriSadrzaj(f.putanja, f.sadrzaj, osnovna?.sadrzaj ?? '', [index.sadrzaj, naGrani?.sadrzaj ?? ''], web.domena);
    await gh(env, 'PUT', `/repos/${p.repo}/contents/${f.putanja.split('/').map(encodeURIComponent).join('/')}`,
      { message: `Ispravak: ${f.putanja}`, content: b64uTekst(f.sadrzaj), branch: p.grana, ...(naGrani ? { sha: naGrani.sha } : {}) });
  }
  await env.DB.prepare(`UPDATE pull_requesti SET vraceno = 0, azurirano = ? WHERE tenant_id = ? AND web_id = ? AND broj = ?`).bind(sada(), tenant, web_id, br).run();
  return { ok: true };
}
