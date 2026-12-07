/* Google Apps Script u Gmailu u koji banka šalje izvode. Jednom dnevno šalje nove PDF izvode ploči.
 * Postavke projekta → Svojstva skripte: PLOCA_URL (adresa MCP Workera, bez /izvod) i IZVOD_KLJUC.
 * Upute: docs/IZVODI-SPAJANJE.md */
// Izravno od banke (i automatski proslijeđeno) ili ručno proslijeđeno, gdje je banka navedena u tekstu poruke.
const UPIT = '{from:e-dokumenti@hpb.hr "e-dokumenti@hpb.hr"} has:attachment subject:(izvod prometu) newer_than:70d';
const OZNAKA = 'ploca-izvod';

/** Pokreni jednom ručno: postavlja dnevno pokretanje. */
function postavi() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('posaljiNove').timeBased().everyDays(1).atHour(7).create();
}

function posaljiNove() {
  const oznaka = GmailApp.getUserLabelByName(OZNAKA) || GmailApp.createLabel(OZNAKA);
  GmailApp.search(UPIT + ' -label:' + OZNAKA).reverse().forEach((nit) => {
    nit.getMessages().forEach((poruka) => pdfovi_(poruka).forEach((pdf) => {
      const r = posalji_(poruka, pdf, false);
      console.log(r.status + ' ' + (r.mjesec || '') + ' ' + (r.razlog || ''));
    }));
    nit.addLabel(oznaka); // samo ako ništa iznad nije bacilo grešku; inače se sutra pokušava ponovno
  });
}

/** Pokreni ručno za provjeru: ploča pročita zadnji izvod i ispiše zbrojeve, ali ništa ne upisuje. */
function proba() {
  const nit = GmailApp.search(UPIT)[0];
  if (!nit) throw new Error('Nema izvoda za upit: ' + UPIT);
  const poruka = nit.getMessages()[nit.getMessageCount() - 1];
  console.log(JSON.stringify(posalji_(poruka, pdfovi_(poruka)[0], true), null, 2));
}

const pdfovi_ = (poruka) => poruka.getAttachments().filter((a) => a.getContentType() === 'application/pdf' || /\.pdf$/i.test(a.getName()));

function posalji_(poruka, pdf, samoProba) {
  const p = PropertiesService.getScriptProperties();
  const m = /za\s+(\d{1,2})\.\s*mjesec\s+(\d{4})/i.exec(poruka.getPlainBody());
  const odgovor = UrlFetchApp.fetch(p.getProperty('PLOCA_URL').replace(/\/+$/, '') + '/izvod', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + p.getProperty('IZVOD_KLJUC') },
    payload: JSON.stringify({ pdf: Utilities.base64Encode(pdf.getBytes()), mjesec: m ? m[2] + '-' + ('0' + m[1]).slice(-2) : null, proba: samoProba }),
    muteHttpExceptions: true,
  });
  // Greška se baca: Google o neuspjelom dnevnom pokretanju javlja mailom.
  if (odgovor.getResponseCode() !== 200) throw new Error('Ploča: ' + odgovor.getResponseCode() + ' ' + odgovor.getContentText().slice(0, 300));
  return JSON.parse(odgovor.getContentText());
}
