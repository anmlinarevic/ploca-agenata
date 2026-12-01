// Zadani alati po ulozi agenta (najmanje potrebno). Koriste ih novi-token.mjs (novi token) i prava-agenata.mjs (izmjena postojećih).
// Brojke s mreža, weba, prodaje i financija agent čita samo ako mu trebaju za posao; ključeve vanjskih usluga nitko ne dobiva.
export const CITANJE = 'dohvati_registar,dohvati_izvjestaje,dohvati_izvjestaj,dohvati_odobrene_odluke,dohvati_nove_zadatke,dohvati_otvorene_odluke,dohvati_tjedne,dohvati_mjesecno,dohvati_aktivnost,dohvati_napredak,dohvati_konkurente,izvezi_ploca';

export const PRESETI = {
  koordinator: '*',
  konkurencija: `${CITANJE},dohvati_mreze,azuriraj_konkurenta,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  seo: `${CITANJE},dohvati_web,spremi_registar,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  ai: `${CITANJE},dohvati_web,spremi_registar,upisi_mjesecno,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  sadrzaj: `${CITANJE},dohvati_mreze,dohvati_web,dohvati_racune,dohvati_objave,spremi_registar,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  lokalno: `${CITANJE},dohvati_prodaju,dohvati_kalendar,spremi_registar,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  analiticar: `${CITANJE},dohvati_mreze,dohvati_prodaju,dohvati_racune,dohvati_objave,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  oglasi: `${CITANJE},dohvati_mreze,dohvati_web,dohvati_prodaju,dohvati_financije,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  // Claude Code sesije koje izrađuju objave: samo prijedlozi, bez odobravanja (odobrava vlasnik na ploči).
  kreator: `${CITANJE},dohvati_mreze,dodaj_aktivnost,zatrazi_ucitavanje,predlozi_plan_tjedna,predlozi_objavu,azuriraj_objavu,dohvati_objave,dohvati_racune,dohvati_knjiznicu,zatrazi_preuzimanje`,
};
