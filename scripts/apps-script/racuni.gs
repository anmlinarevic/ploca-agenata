/* Google Apps Script u Gmailu u koji stižu računi dobavljača (tkanine, spaga, ambalaža). Jednom dnevno šalje nove privitke ploči.
 * Ploča ih pročita i na Proizvodnji predloži ulaze na skladište; stanje se mijenja tek kad ti potvrdiš.
 * Postavke projekta → Svojstva skripte: PLOCA_URL (adresa MCP Workera, bez /racun) i IZVOD_KLJUC (isti ključ kao za izvode).
 * Upute: docs/RACUNI-NABAVE.md */
// Neobavezno: ako znaš pošiljatelje, upiši ih (npr. ['@liupka.hr', 'racuni@dobavljac.hr']); prazno = svi s ključnim riječima.
const POSILJATELJI = [];
const RIJECI = '(račun OR racun OR invoice OR faktura OR "ponuda s računom" OR otpremnica)';
const OZNAKA = 'ploca-racun';
const NAJVISE_PO_POKRETANJU = 8;
const MAX_BAJTOVA = 2 * 1024 * 1024;

function upit_() {
  const od = POSILJATELJI.length ? ' from:{' + POSILJATELJI.join(' ') + '}' : '';
  // Izvodi banke idu zasebnom skriptom; ovdje ih preskačemo.
  return 'has:attachment ' + RIJECI + od + ' newer_than:14d -from:hpb.hr -label:' + OZNAKA;
}

/** Pokreni jednom ručno: postavlja dnevno pokretanje. */
function postavi() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('posaljiNove').timeBased().everyDays(1).atHour(8).create();
}

function posaljiNove() {
  const oznaka = GmailApp.getUserLabelByName(OZNAKA) || GmailApp.createLabel(OZNAKA);
  let poslano = 0;
  GmailApp.search(upit_(), 0, 20).reverse().forEach((nit) => {
    if (poslano >= NAJVISE_PO_POKRETANJU) return; // ostatak sutra: nit još nema oznaku
    nit.getMessages().forEach((poruka) => privitci_(poruka).forEach((p) => {
      const r = posalji_(p);
      poslano++;
      console.log(poruka.getSubject().slice(0, 60) + ' → ' + r.status);
    }));
    nit.addLabel(oznaka); // samo ako ništa iznad nije bacilo grešku; inače se sutra pokušava ponovno
  });
}

/** Pokreni ručno za provjeru: pošalje prvi pronađeni privitak i ispiše što je ploča odgovorila. */
function proba() {
  const nit = GmailApp.search('has:attachment ' + RIJECI + ' newer_than:60d')[0];
  if (!nit) throw new Error('Nema maila s računom za upit.');
  const poruka = nit.getMessages()[nit.getMessageCount() - 1];
  const p = privitci_(poruka)[0];
  if (!p) throw new Error('Mail nema PDF ni sliku do 2 MB.');
  console.log(JSON.stringify(posalji_(p), null, 2));
}

const TIPOVI = { 'application/pdf': 'application/pdf', 'image/jpeg': 'image/jpeg', 'image/png': 'image/png', 'image/webp': 'image/webp' };
const privitci_ = (poruka) => poruka.getAttachments({ includeInlineImages: false, includeAttachments: true })
  .filter((a) => TIPOVI[a.getContentType()] && a.getSize() <= MAX_BAJTOVA && a.getSize() > 20000); // sitne slike (potpisi, logotipi) preskoči

function posalji_(privitak) {
  const p = PropertiesService.getScriptProperties();
  const odgovor = UrlFetchApp.fetch(p.getProperty('PLOCA_URL').replace(/\/+$/, '') + '/racun', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + p.getProperty('IZVOD_KLJUC') },
    payload: JSON.stringify({ data: Utilities.base64Encode(privitak.getBytes()), tip: TIPOVI[privitak.getContentType()] }),
    muteHttpExceptions: true,
  });
  // Greška se baca: Google o neuspjelom dnevnom pokretanju javlja mailom.
  if (odgovor.getResponseCode() !== 200) throw new Error('Ploča: ' + odgovor.getResponseCode() + ' ' + odgovor.getContentText().slice(0, 300));
  return JSON.parse(odgovor.getContentText());
}
