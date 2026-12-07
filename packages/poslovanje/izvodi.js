/* Mjesečni zbrojevi s izvoda žiro računa obrta: provjera upisa i zbroj za razdoblje.
 * Pravila razvrstavanja (vlasnik): „Genius” je štednja, privatno je samo prijenos na vlastiti tekući račun,
 * a sve ostalo što izlazi s računa je trošak poslovanja. */
export const KATEGORIJE = ['materijal', 'dostava', 'oprema', 'marketing', 'pretplate', 'prijevoz', 'drzava', 'banka', 'ostalo'];

const MJESEC = /^\d{4}-(0[1-9]|1[0-2])$/;
const centi = (x) => Math.round(x * 100);
const iznos = (v, ime, negativno = false) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${ime} mora biti broj (EUR)`);
  if (!negativno && v < 0) throw new Error(`${ime} ne smije biti negativan`);
  if (Math.abs(centi(v) - v * 100) > 1e-6) throw new Error(`${ime}: najviše dvije decimale`);
  return centi(v) / 100;
};

/** Provjeri upis jednog mjeseca i vrati red za bazu. Baca Error s porukom. */
export function provjeriIzvod(a, danas) {
  if (!MJESEC.test(a.mjesec || '')) throw new Error('mjesec mora biti GGGG-MM');
  if (a.mjesec > danas.slice(0, 7)) throw new Error('mjesec ne može biti u budućnosti');
  const r = {
    mjesec: a.mjesec,
    stanje_pocetak: iznos(a.stanjePocetak, 'stanjePocetak', true),
    uplate: iznos(a.uplate, 'uplate'),
    troskovi: iznos(a.troskovi, 'troskovi'),
    stednja: iznos(a.stednja, 'stednja'),
    privatno: iznos(a.privatno, 'privatno'),
    stanje_kraj: iznos(a.stanjeKraj, 'stanjeKraj', true),
  };
  const ocekivano = centi(r.stanje_pocetak) + centi(r.uplate) - centi(r.troskovi) - centi(r.stednja) - centi(r.privatno);
  if (ocekivano !== centi(r.stanje_kraj))
    throw new Error(`Zbroj se ne slaže: iz početnog stanja i prometa izlazi ${(ocekivano / 100).toFixed(2)} €, a stanjeKraj je ${r.stanje_kraj.toFixed(2)} €. Provjeri izvod.`);
  let kategorije = null;
  if (a.kategorije != null) {
    if (typeof a.kategorije !== 'object' || Array.isArray(a.kategorije)) throw new Error('kategorije moraju biti objekt');
    kategorije = {};
    for (const [k, v] of Object.entries(a.kategorije)) {
      if (!KATEGORIJE.includes(k)) throw new Error(`Nepoznata kategorija „${k}”. Dopuštene: ${KATEGORIJE.join(', ')}`);
      const x = iznos(v, `kategorije.${k}`);
      if (x) kategorije[k] = x;
    }
    const zbroj = Object.values(kategorije).reduce((s, x) => s + centi(x), 0);
    if (zbroj !== centi(r.troskovi)) throw new Error(`Kategorije daju ${(zbroj / 100).toFixed(2)} €, a troskovi su ${r.troskovi.toFixed(2)} €`);
  }
  return { ...r, kategorije_json: kategorije ? JSON.stringify(kategorije) : null };
}

const POLJA = ['uplate', 'troskovi', 'stednja', 'privatno'];
export const izvodIzReda = (r) => ({
  mjesec: r.mjesec, stanjePocetak: r.stanje_pocetak, uplate: r.uplate, troskovi: r.troskovi, stednja: r.stednja,
  privatno: r.privatno, stanjeKraj: r.stanje_kraj, kategorije: r.kategorije_json ? JSON.parse(r.kategorije_json) : {}, azurirano: r.azurirano,
});

/** Zbroj za mjesece iz `lista`. `redovi` su svi upisani mjeseci zakupca (štednja ukupno broji i ranije). */
export function zbrojIzvoda(redovi, lista, danas) {
  const svi = [...redovi].sort((a, b) => (a.mjesec < b.mjesec ? -1 : 1));
  if (!svi.length) return { spojeno: false, izvor: 'izvodi žiro računa' };
  const u = svi.filter((x) => lista.includes(x.mjesec));
  const zbroj = Object.fromEntries(POLJA.map((p) => [p, u.reduce((s, x) => s + centi(x[p]), 0) / 100]));
  const kategorije = {};
  for (const x of u) for (const [k, v] of Object.entries(x.kategorije)) kategorije[k] = (centi(kategorije[k] || 0) + centi(v)) / 100;
  const kraj = lista[lista.length - 1];
  const doKraja = svi.filter((x) => x.mjesec <= kraj);
  const upisani = new Set(svi.map((x) => x.mjesec));
  return {
    spojeno: true, izvor: 'izvodi žiro računa',
    ...zbroj,
    rezultat: (centi(zbroj.uplate) - centi(zbroj.troskovi)) / 100,
    kategorije,
    stednjaUkupno: doKraja.reduce((s, x) => s + centi(x.stednja), 0) / 100,
    stanje: doKraja.length ? { mjesec: doKraja[doKraja.length - 1].mjesec, iznos: doKraja[doKraja.length - 1].stanjeKraj } : null,
    prviMjesec: svi[0].mjesec,
    zadnjiMjesec: svi[svi.length - 1].mjesec,
    // Završeni mjeseci od prvog upisanog za koje izvod nije upisan.
    nedostaju: lista.filter((m) => m >= svi[0].mjesec && m < danas.slice(0, 7) && !upisani.has(m)),
  };
}
