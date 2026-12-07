/* Stavke troškova: spremanje bez udvostručavanja, pravila po dobavljaču, vlasnikove izmjene i zbrojevi za ekran. */
import { KATEGORIJE } from './izvodi.js';

export const USLUGE = ['sivanje', 'igraonica', 'zajednicko'];
const centi = (x) => Math.round((Number(x) || 0) * 100);

export const kljucDobavljaca = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/\b(d\.?\s?o\.?\s?o\.?|j\.?d\.?o\.?o\.?|d\.\s?d\.)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 60);

/** Naziv dobavljača bez IBAN-a i dugih brojeva. */
export const ocistiDobavljaca = (s) => String(s || '').replace(/HR(?: ?\d){19}/g, ' ').replace(/\d{6,}/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'nepoznato';

async function otisak(dijelovi) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(dijelovi.join('|')));
  return [...new Uint8Array(h)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** `stavke`: [{ izvor, datum, dobavljac, iznos, kategorija }] → redovi za bazu s primijenjenim pravilima. */
export async function pripremiStavke(mjesec, stavke, pravila = []) {
  const poKljucu = new Map(pravila.map((p) => [p.dobavljac_kljuc, p]));
  const vidjeno = new Map(), redovi = [];
  for (const s of stavke) {
    const iznos = centi(s.iznos);
    if (iznos <= 0) continue;
    const dobavljac = ocistiDobavljaca(s.dobavljac);
    const datum = /^\d{4}-\d{2}-\d{2}$/.test(s.datum || '') ? s.datum : null;
    const osnova = [s.izvor, datum, iznos, kljucDobavljaca(dobavljac)].join('|');
    const rb = (vidjeno.get(osnova) || 0) + 1;
    vidjeno.set(osnova, rb);
    const pravilo = poKljucu.get(kljucDobavljaca(dobavljac));
    redovi.push({
      id: await otisak([mjesec, osnova, rb]), mjesec, datum, dobavljac, iznos: iznos / 100,
      kategorija: pravilo?.kategorija ?? (KATEGORIJE.includes(s.kategorija) ? s.kategorija : 'ostalo'),
      usluga: pravilo?.usluga ?? 'zajednicko',
      izvor: s.izvor, status: s.izvor === 'ziro' ? 'potvrdjeno' : 'predlozeno',
    });
  }
  return redovi;
}

export const pravilaZakupca = (env, tenant) =>
  env.DB.prepare(`SELECT dobavljac_kljuc, kategorija, usluga FROM dobavljaci_pravila WHERE tenant_id = ?`).bind(tenant).all().then((x) => x.results);

/** Naredbe za upis; postojeća stavka (isti otisak) ostaje kakva je, pa vlasnikove izmjene preživljavaju ponovni upis. */
export const upisStavki = (env, tenant, redovi, kad) => redovi.map((r) => env.DB.prepare(
  `INSERT OR IGNORE INTO troskovi_stavke (tenant_id, id, mjesec, datum, dobavljac, iznos, kategorija, usluga, izvor, status, azurirano)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
).bind(tenant, r.id, r.mjesec, r.datum, r.dobavljac, r.iznos, r.kategorija, r.usluga, r.izvor, r.status, kad));

/** Vlasnikova izmjena. `a`: { id, kategorija?, usluga?, status?, zapamti? }. Vraća { naredbe, prije, poslije }. */
export async function urediStavku(env, tenant, a, kad) {
  const s = await env.DB.prepare(`SELECT * FROM troskovi_stavke WHERE tenant_id = ? AND id = ?`).bind(tenant, String(a.id || '')).first();
  if (!s) throw new Error('Stavka ne postoji');
  if (s.status === 'odbijeno') throw new Error('Stavka je odbijena i više se ne mijenja');
  const kategorija = a.kategorija ?? s.kategorija, usluga = a.usluga ?? s.usluga, status = a.status ?? s.status;
  if (!KATEGORIJE.includes(kategorija)) throw new Error(`kategorija: ${KATEGORIJE.join(', ')}`);
  if (!USLUGE.includes(usluga)) throw new Error(`usluga: ${USLUGE.join(', ')}`);
  if (!['potvrdjeno', 'predlozeno', 'odbijeno'].includes(status)) throw new Error('status: potvrdjeno ili odbijeno');
  if (status !== s.status && (s.izvor !== 'privatno' || status === 'predlozeno')) throw new Error('Potvrđuju se i odbijaju samo prijedlozi s osobnog računa');
  const odbijeno = status === 'odbijeno';
  const naredbe = [env.DB.prepare(
    `UPDATE troskovi_stavke SET kategorija = ?, usluga = ?, status = ?, dobavljac = ?, iznos = ?, datum = ?, azurirano = ? WHERE tenant_id = ? AND id = ?`,
  ).bind(kategorija, usluga, status, odbijeno ? null : s.dobavljac, odbijeno ? null : s.iznos, odbijeno ? null : s.datum, kad, tenant, s.id)];
  if (a.zapamti && !odbijeno && s.dobavljac) naredbe.push(env.DB.prepare(
    `INSERT OR REPLACE INTO dobavljaci_pravila (tenant_id, dobavljac_kljuc, kategorija, usluga) VALUES (?, ?, ?, ?)`,
  ).bind(tenant, kljucDobavljaca(s.dobavljac), kategorija, usluga));
  // U dnevnik izmjena ne idu dobavljač ni iznos (odbijena osobna stavka ne smije ostati nigdje).
  return { naredbe, prije: { kategorija: s.kategorija, usluga: s.usluga, status: s.status }, poslije: { kategorija, usluga, status } };
}

const zbroji = (lista) => lista.reduce((s, x) => s + centi(x.iznos), 0) / 100;
const poKljucu = (lista, kljuc) => {
  const m = {};
  for (const x of lista) m[kljuc(x)] = (centi(m[kljuc(x)] || 0) + centi(x.iznos)) / 100;
  return m;
};

/** Zbrojevi za mjesece iz `lista`. `prihod`: { sivanje, igraonica } naplaćeno iz Parre za isto razdoblje.
 * Prijedlozi koji čekaju potvrdu prikazuju se svi, bez obzira na razdoblje. */
export function pregledTroskova(redovi, prihod, lista) {
  const potvrdjene = redovi.filter((x) => x.status === 'potvrdjeno' && lista.includes(x.mjesec)).sort((a, b) => (`${b.datum || b.mjesec}` > `${a.datum || a.mjesec}` ? 1 : -1));
  const prijedlozi = redovi.filter((x) => x.status === 'predlozeno').sort((a, b) => (`${b.datum || b.mjesec}` > `${a.datum || a.mjesec}` ? 1 : -1));
  const poMjesecu = {};
  for (const x of potvrdjene) {
    const m = (poMjesecu[x.mjesec] ||= {});
    m[x.kategorija] = (centi(m[x.kategorija] || 0) + centi(x.iznos)) / 100;
  }
  const dobavljaci = new Map();
  for (const x of potvrdjene) {
    const k = kljucDobavljaca(x.dobavljac);
    const d = dobavljaci.get(k) || { naziv: x.dobavljac, iznos: 0, puta: 0 };
    d.iznos = (centi(d.iznos) + centi(x.iznos)) / 100; d.puta++;
    dobavljaci.set(k, d);
  }
  const trosak = poKljucu(potvrdjene, (x) => x.usluga);
  const poUsluzi = {};
  for (const u of USLUGE) {
    const p = u === 'zajednicko' ? 0 : centi(prihod?.[u]) / 100, t = trosak[u] || 0;
    poUsluzi[u] = { naplaceno: p, troskovi: t, razlika: (centi(p) - centi(t)) / 100 };
  }
  return {
    ima: redovi.length > 0,
    ukupno: zbroji(potvrdjene),
    ziro: zbroji(potvrdjene.filter((x) => x.izvor === 'ziro')),
    privatno: zbroji(potvrdjene.filter((x) => x.izvor === 'privatno')),
    poKategoriji: poKljucu(potvrdjene, (x) => x.kategorija),
    poMjesecu,
    dobavljaci: [...dobavljaci.values()].sort((a, b) => b.iznos - a.iznos).slice(0, 8),
    poUsluzi,
    stavke: potvrdjene,
    prijedlozi,
  };
}
