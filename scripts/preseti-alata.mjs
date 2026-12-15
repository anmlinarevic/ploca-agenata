// Zadani alati po ulozi agenta (najmanje potrebno). Koriste ih novi-token.mjs (novi token) i prava-agenata.mjs (izmjena postojećih).
// Brojke s mreža, weba, prodaje i financija agent čita samo ako mu trebaju za posao; ključeve vanjskih usluga nitko ne dobiva.
export const CITANJE = 'dohvati_registar,dohvati_izvjestaje,dohvati_izvjestaj,dohvati_odobrene_odluke,dohvati_nove_zadatke,dohvati_otvorene_odluke,dohvati_tjedne,dohvati_mjesecno,dohvati_aktivnost,dohvati_napredak,dohvati_konkurente,izvezi_ploca';

export const PRESETI = {
  koordinator: '*',
  marketing: `${CITANJE},dohvati_mreze,dohvati_web,dohvati_webove,dohvati_leadove,dohvati_kampanje,dohvati_prodaju,dohvati_zakazano,dohvati_cjenik,dohvati_kalendar,dohvati_knjiznicu,dohvati_zadatke,dohvati_objave,popis_datoteka_stranice,procitaj_datoteku_stranice,zadaj_zadatak,zakazi,otkazi_zakazano,predlozi_stranicu,spremi_registar,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  web: `${CITANJE},dohvati_web,dohvati_webove,dohvati_cjenik,dohvati_kampanje,dohvati_zadatke,popis_datoteka_stranice,procitaj_datoteku_stranice,predlozi_stranicu,predlozi_izmjenu_stranice,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj,zatrazi_pristup`,
  trendovi: `${CITANJE},dohvati_mreze,dohvati_objave,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  upiti: 'dohvati_upite_za_odgovor,predlozi_odgovor,dohvati_cjenik,dohvati_kalendar,dohvati_registar,dodaj_aktivnost',
  financije: `${CITANJE},dohvati_financije,dohvati_prodaju,dohvati_leadove,dohvati_racune,dohvati_obveze,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  materijal: `${CITANJE},dohvati_skladiste,dohvati_narudzbe,dohvati_stranice_nabave,zabiljezi_provjeru_stranice,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  propisi: `${CITANJE},dohvati_obveze,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  konkurencija: `${CITANJE},dohvati_mreze,azuriraj_konkurenta,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  seo: `${CITANJE},dohvati_web,dohvati_webove,spremi_registar,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  ai: `${CITANJE},dohvati_web,spremi_registar,upisi_mjesecno,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  sadrzaj: `${CITANJE},dohvati_mreze,dohvati_web,dohvati_racune,dohvati_objave,spremi_registar,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  lokalno: `${CITANJE},dohvati_prodaju,dohvati_kalendar,spremi_registar,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  analiticar: `${CITANJE},dohvati_mreze,dohvati_prodaju,dohvati_leadove,dohvati_kampanje,dohvati_racune,dohvati_objave,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  oglasi: `${CITANJE},dohvati_mreze,dohvati_web,dohvati_prodaju,dohvati_financije,dohvati_leadove,dohvati_kampanje,dohvati_cjenik,dohvati_knjiznicu,predlozi_kampanju,predlozi_promjenu_kampanje,dodaj_aktivnost,dodaj_odluku,spremi_izvjestaj`,
  // Claude Code sesije koje izrađuju objave: samo prijedlozi, bez odobravanja (odobrava vlasnik na ploči).
  kreator: `${CITANJE},dohvati_mreze,dodaj_aktivnost,zatrazi_ucitavanje,predlozi_plan_tjedna,predlozi_objavu,azuriraj_objavu,dohvati_objave,dohvati_racune,dohvati_knjiznicu,zatrazi_preuzimanje`,
};
