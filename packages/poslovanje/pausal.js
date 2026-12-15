/* Paušalni obrt: razred prema stvarnim primicima, paušalni porez i doprinosi. Samo pravila, bez AI-ja.
 * Izvori: Porezna uprava, „Vodič namijenjen obrtnicima paušalistima” (tablica za 2026.) i Zakon o izmjenama i dopunama
 * Zakona o porezu na dohodak te Zakona o doprinosima (Nar. nov., br. 142/26, na snazi od 1. 1. 2027.).
 * Godišnji porez je 12 % na osnovicu; osnovica je gornja granica razreda umanjena za paušalne izdatke. */
export const PRAG_PAUSALA_EUR = 60000;
export const GRANICE = [11300, 15300, 19900, 30600, 40000, 50000, 60000];
const STOPA = 0.12;
const IZDACI = {
  2026: [0.85, 0.85, 0.85, 0.85, 0.85, 0.85, 0.85],
  // 2027.: 85 % za prvih pet razreda, 70 % za šesti (40–50 tisuća), 55 % za sedmi (50–60 tisuća)
  2027: [0.85, 0.85, 0.85, 0.85, 0.85, 0.70, 0.55],
};
const DOPRINOSI_2026 = { osnovica: 797.2, mjesecno: 290.98, godisnje: 3491.76, izvor: 'Porezna uprava, vodič za paušaliste (2026.)' };
export const IZVORI = {
  porezna: 'https://porezna-uprava.gov.hr/hr/obrtnici-pausalisti/4564',
  zakon: 'https://teb.hr/novosti/2026/izmjene-poreznih-propisa-i-zakona-o-doprinosima-od-112027-nar-nov-br-14226/',
};
const eurC = (x) => Math.round(x * 100) / 100;

/** Tablica razreda za godinu; za godine bez poznate tablice vrijedi zadnja poznata, uz oznaku `procjena`. */
export function tablicaRazreda(godina) {
  const poznate = Object.keys(IZDACI).map(Number).sort((a, b) => a - b);
  const g = poznate.includes(godina) ? godina : godina < poznate[0] ? poznate[0] : poznate[poznate.length - 1];
  return {
    godina, tablica: g, procjena: g !== godina,
    razredi: GRANICE.map((do_, i) => {
      const osnovica = eurC(do_ * (1 - IZDACI[g][i]));
      return { broj: i + 1, od: i ? GRANICE[i - 1] + 0.01 : 0, do: do_, osnovica, porez: eurC(osnovica * STOPA) };
    }),
  };
}

/** Razred za godišnje primitke (null iznad praga paušala). */
export function razredZa(godina, primici) {
  const t = tablicaRazreda(godina);
  const r = t.razredi.find((x) => primici <= x.do);
  if (!r) return { godina, iznadPraga: true, primici, procjena: t.procjena };
  return { godina, ...r, primici, predujam: eurC(r.porez / 4), doGranice: eurC(r.do - primici), sljedeci: t.razredi[r.broj] ?? null, procjena: t.procjena };
}

/** Doprinosi: 2026. fiksni iznos; od 2027. osnovica = prosječna plaća × koeficijent koji ovisi o primicima prošle godine. */
export function doprinosiZa(godina, primiciProsle) {
  if (godina <= 2026) return { ...DOPRINOSI_2026, koeficijent: 0.4 };
  const k = primiciProsle == null ? null : primiciProsle <= 40000 ? 0.4 : primiciProsle <= 50000 ? 0.45 : primiciProsle <= 60000 ? 0.5 : null;
  return { osnovica: null, mjesecno: null, godisnje: null, koeficijent: k,
    izvor: 'Zakon o doprinosima (Nar. nov., br. 142/26): prosječna plaća × koeficijent; iznos Porezna uprava objavljuje krajem godine' };
}

/** Procjena primitaka za cijelu godinu iz mjeseci s izvodom (djelatnost je počela u ožujku 2026.). */
export function projekcija(godina, primici, mjeseci) {
  const ukupno = godina === 2026 ? 10 : 12;
  if (!mjeseci) return null;
  if (mjeseci >= ukupno) return { iznos: eurC(primici), mjeseciDjelatnosti: ukupno };
  return { iznos: eurC((primici / mjeseci) * ukupno), mjeseciDjelatnosti: ukupno };
}

export async function pregledPausala(env, tenant, danas) {
  const god = +danas.slice(0, 4);
  const zbroj = (g) => env.DB.prepare(`SELECT COALESCE(SUM(uplate), 0) AS s, COUNT(*) AS n FROM izvodi_mjesecno WHERE tenant_id = ? AND substr(mjesec, 1, 4) = ?`).bind(tenant, String(g)).first();
  const [ova, prosla] = await Promise.all([zbroj(god), zbroj(god - 1)]);
  const proj = projekcija(god, ova.s, ova.n);
  const odProsle = prosla.n ? { godina: god - 1, primici: eurC(prosla.s), mjeseci: prosla.n, razred: razredZa(god - 1, prosla.s) } : null;
  return {
    godina: god,
    primici: eurC(ova.s), mjeseci: ova.n,
    razred: razredZa(god, ova.s),
    projekcija: proj && { ...proj, razred: razredZa(god, proj.iznos) },
    prosla: odProsle,
    doprinosi: doprinosiZa(god, odProsle?.primici ?? null),
    tablica: tablicaRazreda(god),
    izvori: IZVORI,
    napomene: [
      'Primici su uplate na žiro račun s uvezenih izvoda. Gotovina i uplate koje nisu od obrta ovdje se ne razlikuju; mjerodavna je Knjiga prometa (KPR).',
      'Razred se utvrđuje prema stvarnim godišnjim primicima (obrazac PO-SD). Ovdje je procjena, ne rješenje Porezne uprave.',
      'Prirez porezu na dohodak, komorski doprinos i članarina turističkoj zajednici nisu uračunati.',
      'Doprinosi za 2026. vrijede ako je obrt tvoja jedina djelatnost; uz zaposlenje ili mirovinu računaju se po rješenju Porezne uprave.',
    ],
  };
}
