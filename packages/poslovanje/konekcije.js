/* Stanje spajanja: što je podešeno (bez vrijednosti tajni), kada je zadnji put radilo i zadnja greška. */
import { ADAPTERI } from './oglasni-kanali.js';
const one = (env, sql, ...a) => env.DB.prepare(sql).bind(...a).first();
const parse = (s) => { try { return JSON.parse(s); } catch { return {}; } };

export async function konekcije(env, tenant) {
  const sigurno = async (fn) => { try { return await fn(); } catch { return null; } };
  const [veza, izvod, mreze, web, webGsc, tok, post, agenti] = await Promise.all([
    sigurno(() => one(env, `SELECT MAX(zadnja_aktivnost) AS kad FROM upiti WHERE tenant_id = ? AND kanal = 'email'`, tenant)),
    sigurno(() => one(env, `SELECT MAX(azurirano) AS kad FROM izvodi_mjesecno WHERE tenant_id = ?`, tenant)),
    sigurno(() => one(env, `SELECT MAX(zadnja_aktivnost) AS kad, SUM(kanal IN ('instagram','facebook','whatsapp')) AS n FROM upiti WHERE tenant_id = ? AND kanal IN ('instagram','facebook','whatsapp')`, tenant)),
    sigurno(() => one(env, `SELECT COUNT(*) AS n, SUM(ga4_svojstvo IS NOT NULL) AS ga4 FROM webovi WHERE tenant_id = ?`, tenant)),
    sigurno(() => one(env, `SELECT azurirano AS kad, greska FROM web_mjere WHERE tenant_id = ? AND vrsta = 'gsc' LIMIT 1`, tenant)),
    sigurno(() => one(env, `SELECT MAX(kreirano) AS kad FROM pokretanja WHERE tenant_id = ?`, tenant)),
    sigurno(() => one(env, `SELECT postavke_json FROM tenants WHERE id = ?`, tenant)),
    sigurno(() => one(env, `SELECT COUNT(*) AS n FROM agent_tokeni WHERE tenant_id = ? AND opozvan = 0`, tenant)),
  ]);
  const p = parse(post?.postavke_json || '{}');
  const k = (id, naziv, podeseno, opis, dodatno = {}) => ({ id, naziv, podeseno: !!podeseno, opis, ...dodatno });
  return {
    postavke: { nacrti: p.nacrti === true, raspored: p.raspored === true, limit_usd: p.limit_usd ?? 20 },
    konekcije: [
      k('gmail', 'Gmail (upiti i odgovori)', veza?.kad, 'Gmail skripta šalje upite na ploču.', { zadnje: veza?.kad }),
      k('izvodi', 'Izvodi žiro računa', izvod?.kad, 'Gmail skripta za izvode.', { zadnje: izvod?.kad }),
      k('parra', 'Parra (ponude i uplate)', env.PARRA_API_KLJUC, 'Samo čitanje.'),
      k('meta', 'Instagram i Facebook (brojke)', env.META_TOKEN, 'Samo čitanje.'),
      k('poruke', 'Poruke s mreža (primanje)', mreze?.n, 'Webhook na MCP adresi /meta/webhook.', { zadnje: mreze?.kad, rucno: true }),
      k('slanje', 'Odgovor na poruke s mreža', env.META_TOKEN, 'Potrebna je i dozvola pages_messaging / instagram_manage_messages.'),
      k('whatsapp', 'WhatsApp', env.WHATSAPP_TOKEN, 'WhatsApp Business Platform.'),
      k('oglasi', 'Meta oglasi', env.META_ADS_TOKEN && env.META_OGLASNI_RACUN && env.META_STRANICA_OGLASA, 'Ploča stvara kampanje pauzirane.'),
      k('google-oglasi', 'Google Ads', ADAPTERI.google.podeseno(env), 'Ploča stvara kampanje pauzirane, s dnevnim budžetom; strop čuva pauzom.'),
      k('chatgpt-oglasi', 'ChatGPT oglasi', ADAPTERI.chatgpt.podeseno(env), 'Ploča stvara kampanje pauzirane, s ukupnim stropom.'),
      k('pinterest-oglasi', 'Pinterest oglasi', ADAPTERI.pinterest.podeseno(env), 'Ploča stvara kampanje pauzirane, s ukupnim stropom.'),
      k('pixel', 'Meta konverzije (CAPI)', env.META_PIXEL_ID && env.META_ADS_TOKEN, 'Javlja plaćene narudžbe s klikom na oglas.'),
      k('github', 'GitHub (izmjene stranice)', env.GITHUB_TOKEN, 'Pull requestove spaja samo vlasnik.'),
      k('gsc', 'Google Search Console', env.GSC_KLJUC, 'Samo čitanje.', { zadnje: webGsc?.kad, greska: webGsc?.greska }),
      k('ga4', 'Google Analytics 4', env.GSC_KLJUC && (env.GA4_SVOJSTVO || web?.ga4), 'Isti servisni račun kao Search Console, s pravom čitanja.'),
      k('brzina', 'PageSpeed', env.PSI_KLJUC, 'Bez ključa radi, ali s manjim ograničenjem.'),
      k('izvrsitelj', 'Agenti (izvršitelj)', env.EXEC && env.INTERNI_KLJUC, 'Claude API.', { zadnje: tok?.kad, brojTokena: agenti?.n }),
      k('webovi', 'Web stranice upisane', web?.n, 'Upisuju se na stranici Web.'),
    ],
  };
}
