/* Google Apps Script u Gmailu obrta. Svakih 10 minuta: šalje ploči nove poruke iz niti upita i šalje ono
 * što je netko na ploči potvrdio gumbom „Pošalji”.
 * Postavke projekta → Svojstva skripte: PLOCA_URL (adresa MCP Workera, bez /upiti) i UPITI_KLJUC.
 * Usluge (Services) → dodati „Gmail API”. Upute: docs/UPITI-SPAJANJE.md */

// Što se smatra upitom: obrazac s weba, naša ponuda u prilogu ili ručna oznaka „ploca-upit”.
// Ostala pošta (banka, dobavljači, privatno) nikad ne ide na ploču.
const UPITI = '{from:upit@piccoliniplay.hr from:noreply@formspree.io (from:me filename:ponuda) label:ploca-upit}';
const NASE = /@piccoliniplay\.hr|piccoliniplay@gmail\.com/i;
const OBRAZAC = /upit@piccoliniplay\.hr|noreply@formspree\.io/i;

/** Pokreni jednom ručno: prvi uvoz zadnjih godinu dana i pokretanje svakih 10 minuta. */
function postavi() {
  ScriptApp.getProjectTriggers().filter((t) => t.getHandlerFunction() === 'krug').forEach((t) => ScriptApp.deleteTrigger(t));
  PropertiesService.getScriptProperties().deleteProperty('ZADNJE');
  krug();
  ScriptApp.newTrigger('krug').timeBased().everyMinutes(10).create();
}

/** Pokreni ručno za provjeru: ispiše koliko bi niti išlo na ploču, ništa ne šalje. */
function proba() {
  const niti = GmailApp.search(UPITI + ' newer_than:365d', 0, 200);
  console.log(niti.length + ' niti');
  niti.slice(0, 10).forEach((n) => console.log(n.getFirstMessageSubject() + ' (' + n.getMessageCount() + ' poruka)'));
}

function krug() {
  const brava = LockService.getScriptLock();
  if (!brava.tryLock(1000)) return;
  try {
    const p = PropertiesService.getScriptProperties();
    posaljiCekaju_(p);
    const pocetak = Math.floor(Date.now() / 1000);
    const zadnje = Number(p.getProperty('ZADNJE') || 0);
    let niti = [];
    if (zadnje) {
      // Sve niti s novom porukom (i odgovor kupca i naš odgovor iz Gmaila), pa se ostave samo upiti.
      // Ručno označene niti idu uvijek, da i stara nit stigne na ploču čim je označiš.
      const oznacene = GmailApp.search('label:ploca-upit newer_than:90d', 0, 20);
      const nove = GmailApp.search('after:' + (zadnje - 3600), 0, 100)
        .filter((n) => n.getMessages().some(jeUpit_) || n.getLabels().some((l) => l.getName() === 'ploca-upit'));
      const vidjene = {};
      niti = nove.concat(oznacene).filter((n) => !vidjene[n.getId()] && (vidjene[n.getId()] = true));
    } else {
      for (let od = 0; od < 1000; od += 100) {
        const dio = GmailApp.search(UPITI + ' newer_than:365d', od, 100);
        niti = niti.concat(dio);
        if (dio.length < 100) break;
      }
    }
    // Po 15 niti: Worker ima ograničen broj upita prema bazi po zahtjevu.
    for (let i = 0; i < niti.length; i += 15) ploca_({ niti: niti.slice(i, i + 15).map(nit_) });
    p.setProperty('ZADNJE', String(pocetak));
  } finally {
    brava.releaseLock();
  }
}

function jeUpit_(m) {
  return OBRAZAC.test(m.getFrom()) || (NASE.test(m.getFrom()) && m.getAttachments().some((a) => /^ponuda/i.test(a.getName())));
}

function vrsta_(m) {
  if (OBRAZAC.test(m.getFrom())) return 'obrazac';
  return NASE.test(m.getFrom()) ? 'mi' : 'kupac';
}

/** Bez citiranog dijela prethodnih poruka. */
function bezCitata_(tekst) {
  const redovi = String(tekst).replace(/\r/g, '').split('\n');
  const kraj = redovi.findIndex((r, i) => /^>/.test(r) || /^On .+(wrote:)?$/.test(r) && /wrote:/.test(r + (redovi[i + 1] || ''))
    || /(napisao|napisala|napisao je|je napisao).*:\s*$/i.test(r) || /^-{3,}\s*(Original|Forwarded)/i.test(r));
  return (kraj < 0 ? redovi : redovi.slice(0, kraj)).join('\n').trim().slice(0, 4000);
}

function nit_(nit) {
  return {
    id: nit.getId(),
    predmet: nit.getFirstMessageSubject(),
    poruke: nit.getMessages().filter((m) => !m.isDraft() && !m.isInTrash()).map((m) => ({
      id: m.getId(), od: vrsta_(m), kad: m.getDate().toISOString(), tekst: bezCitata_(m.getPlainBody()),
      posiljatelj: m.getFrom(), prima: m.getTo(), prilozi: m.getAttachments({ includeInlineImages: false }).map((a) => a.getName()),
    })),
  };
}

function ploca_(tijelo) {
  const p = PropertiesService.getScriptProperties();
  const o = UrlFetchApp.fetch(p.getProperty('PLOCA_URL').replace(/\/+$/, '') + '/upiti', {
    method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + p.getProperty('UPITI_KLJUC') },
    payload: JSON.stringify(tijelo), muteHttpExceptions: true,
  });
  // Greška se baca: Google o neuspjelom pokretanju javlja mailom.
  if (o.getResponseCode() !== 200) throw new Error('Ploča: ' + o.getResponseCode() + ' ' + o.getContentText().slice(0, 300));
  return JSON.parse(o.getContentText());
}

function posaljiCekaju_(p) {
  // Ishodi koje ploči nismo uspjeli javiti prošli put.
  let ishodi = JSON.parse(p.getProperty('ISHODI') || '[]');
  const zaSlanje = ploca_({ poslano: ishodi, preuzmi: true }).zaSlanje || [];
  ishodi = zaSlanje.map((s) => {
    try { posalji_(s); return { id: s.id, ok: true }; } catch (e) { return { id: s.id, ok: false, greska: String(e.message || e).slice(0, 300) }; }
  });
  p.setProperty('ISHODI', JSON.stringify(ishodi));
  if (ishodi.length) { ploca_({ poslano: ishodi }); p.setProperty('ISHODI', '[]'); }
}

const utf8_ = (s) => '=?UTF-8?B?' + Utilities.base64Encode(s, Utilities.Charset.UTF_8) + '?=';

function posalji_(s) {
  const nit = GmailApp.getThreadById(s.nit);
  if (!nit) throw new Error('Nit više ne postoji u Gmailu.');
  const poruke = nit.getMessages().filter((m) => !m.isDraft() && !m.isInTrash());
  const zadnja = poruke[poruke.length - 1];
  if (zadnja.getId() !== s.zadnjaPoruka) throw new Error('U niti je nova poruka. Pročitaj je pa pošalji ponovno.');
  // Šalje se samo na adresu koja je već u toj niti.
  const adresa = String(s.prima).toLowerCase();
  if (!/^[^\s,;<>"]+@[^\s,;<>"]+\.[a-z]{2,}$/.test(adresa)) throw new Error('Neispravna adresa.');
  const poznata = poruke.some((m) => (m.getFrom() + ' ' + m.getTo() + ' ' + (OBRAZAC.test(m.getFrom()) ? m.getPlainBody() : '')).toLowerCase().indexOf(adresa) >= 0);
  if (!poznata) throw new Error('Adresa nije iz ove niti.');
  const ref = zadnja.getHeader('Message-ID');
  const mime = [
    'To: ' + adresa,
    'Subject: ' + utf8_(String(s.predmet).replace(/[\r\n]+/g, ' ')),
    'In-Reply-To: ' + ref,
    'References: ' + ref,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Utilities.base64Encode(s.tekst, Utilities.Charset.UTF_8),
  ].join('\r\n');
  Gmail.Users.Messages.send({ raw: Utilities.base64EncodeWebSafe(mime, Utilities.Charset.UTF_8), threadId: s.nit }, 'me');
}
