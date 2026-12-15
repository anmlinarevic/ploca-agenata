-- Nabava: stranice dobavljača koje agent Nabava provjerava jednom dnevno (nove tkanine, popusti) i što je našao.
-- Bez osobnih podataka. Skladište se do daljnjeg vodi ručno (potrošnja iz narudžbi po normama se ne knjiži).

CREATE TABLE nabava_stranice (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  id TEXT NOT NULL,
  naziv TEXT NOT NULL,
  url TEXT NOT NULL,
  nove INTEGER NOT NULL DEFAULT 1,
  popusti INTEGER NOT NULL DEFAULT 1,
  zadnja_provjera TEXT,
  zadnji_sazetak TEXT,       -- sažeti popis onoga što je agent vidio (osnovica za iduću provjeru)
  zadnja_greska TEXT,
  kreirano TEXT NOT NULL,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE nabava_novosti (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  id TEXT NOT NULL,
  stranica_id TEXT NOT NULL,
  vrsta TEXT NOT NULL CHECK (vrsta IN ('nova', 'popust', 'nestasica', 'ostalo')),
  naslov TEXT NOT NULL,
  detalj TEXT,
  cijena REAL,
  stara_cijena REAL,
  vrijedi_do TEXT,
  url TEXT,
  kad TEXT NOT NULL,
  kljuc TEXT NOT NULL,       -- ista novost se ne bilježi dvaput
  stanje TEXT NOT NULL DEFAULT 'novo' CHECK (stanje IN ('novo', 'vidjeno', 'odbaceno')),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, kljuc)
);
CREATE INDEX nabava_novosti_kad ON nabava_novosti (tenant_id, kad DESC);

-- Automatska potrošnja iz narudžbi (po normama) isključena za postojeće zakupce: 0 = skladište se vodi ručno, 1 = knjiži i rezervira po normama.
INSERT OR IGNORE INTO norme (tenant_id, kljuc, vrijednost, azurirano) SELECT id, 'potrosnja_automatski', 0, '2026-12-15T00:00:00Z' FROM tenants;
