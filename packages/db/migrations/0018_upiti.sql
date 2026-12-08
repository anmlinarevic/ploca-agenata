-- Upiti kupaca iz Gmaila. Jedine tablice na ploči s osobnim podacima kupaca (odluka vlasnika 8. 12. 2026.):
-- vide ih samo korisnici ploče, agenti ih nemaju (nema MCP alata), brišu se dvije godine nakon zadnje poruke.
CREATE TABLE upiti (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  id TEXT NOT NULL,                      -- id niti u Gmailu
  predmet TEXT,
  usluga TEXT NOT NULL DEFAULT 'ostalo' CHECK (usluga IN ('igraonica', 'sivanje', 'ostalo')),
  termin TEXT,                           -- YYYY-MM-DD
  ime TEXT,
  email TEXT,
  telefon TEXT,
  oznaka TEXT CHECK (oznaka IN ('dogovoreno', 'uplaceno', 'otpalo', 'nije_upit')),  -- ručno, za ono što se iz maila ne vidi
  oznaka_kad TEXT,
  zadnja_aktivnost TEXT NOT NULL,
  obrisan TEXT,                          -- ručno obrisan: ostaje samo id, da se nit ne uveze ponovno
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE upit_poruke (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,                      -- id poruke u Gmailu
  upit_id TEXT NOT NULL,
  od TEXT NOT NULL CHECK (od IN ('obrazac', 'kupac', 'mi')),
  kad TEXT NOT NULL,
  tekst TEXT NOT NULL,
  prilozi_json TEXT,                     -- samo nazivi datoteka
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX upit_poruke_upit ON upit_poruke (tenant_id, upit_id, kad);

-- Ono što je čovjek na ploči poslao. Gmail skripta preuzme, pošalje i javi ishod.
CREATE TABLE upit_slanja (
  tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  upit_id TEXT NOT NULL,
  vrsta TEXT NOT NULL CHECK (vrsta IN ('podsjetnik', 'odgovor')),
  prima TEXT NOT NULL,
  predmet TEXT NOT NULL,
  tekst TEXT NOT NULL,
  zadnja_poruka TEXT NOT NULL,           -- ako u međuvremenu stigne nova, skripta ne šalje
  status TEXT NOT NULL CHECK (status IN ('ceka', 'preuzeto', 'poslano', 'greska', 'otkazano')),
  user_id TEXT NOT NULL,
  kreirano TEXT NOT NULL,
  zavrseno TEXT,
  greska TEXT,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX upit_slanja_upit ON upit_slanja (tenant_id, upit_id);

CREATE TABLE upit_veza (
  tenant_id TEXT PRIMARY KEY,
  zadnje TEXT NOT NULL                   -- kad se Gmail skripta zadnji put javila
);
