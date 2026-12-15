-- Računi dobavljača (materijal): ploča ih pročita (upload na Proizvodnji ili mail) i predloži ulaze na skladište;
-- skladište se mijenja tek kad vlasnik potvrdi. Sama datoteka se ne sprema, samo prepisane stavke.

CREATE TABLE nabava_racuni (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  id TEXT NOT NULL,
  dobavljac TEXT,
  broj TEXT,
  datum TEXT,
  izvor TEXT NOT NULL CHECK (izvor IN ('ploca', 'mail')),
  kljuc TEXT NOT NULL,        -- isti račun se ne predlaže dvaput
  stanje TEXT NOT NULL DEFAULT 'ceka' CHECK (stanje IN ('ceka', 'knjizeno', 'odbaceno')),
  stavke_json TEXT NOT NULL,  -- [{ opis, kolicina_racun, jedinica_racun, artikl_id, kolicina, napomena }]
  knjizeno_json TEXT,         -- što je stvarno upisano na skladište
  kreirano TEXT NOT NULL,
  odlucio TEXT,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, kljuc)
);
CREATE INDEX nabava_racuni_stanje ON nabava_racuni (tenant_id, stanje, kreirano DESC);
