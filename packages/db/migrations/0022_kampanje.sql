-- Faza 6: plaćene kampanje. Agent predlaže; vlasnik odobrava strop; ploča stvara i pokreće u Meti.

CREATE TABLE kampanje (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  id TEXT NOT NULL,
  kanal TEXT NOT NULL DEFAULT 'meta' CHECK (kanal IN ('meta', 'google')),
  naziv TEXT NOT NULL,
  cilj TEXT NOT NULL CHECK (cilj IN ('posjet', 'poruke')),
  usluga TEXT NOT NULL DEFAULT 'ostalo' CHECK (usluga IN ('igraonica', 'sivanje', 'ostalo')),
  strop REAL NOT NULL CHECK (strop > 0),   -- EUR, ukupno; više se ne troši
  od TEXT NOT NULL,                        -- YYYY-MM-DD
  do TEXT NOT NULL,
  publika_json TEXT,                       -- { gradovi, dob_od, dob_do }
  tekst TEXT NOT NULL,
  naslov TEXT,
  slika_kljuc TEXT,                        -- R2 ključ slike iz knjižnice (Smije u objave)
  utm_campaign TEXT NOT NULL,
  smjestaj TEXT,                           -- gdje ide landing: podstranica | korijen | vodic | poddomena | bez
  smjestaj_razlog TEXT,
  landing_url TEXT,
  pr_broj INTEGER,
  razlog TEXT,                             -- zašto agent predlaže (podaci)
  status TEXT NOT NULL DEFAULT 'ceka' CHECK (status IN ('ceka', 'odobreno', 'vraceno', 'odbijeno', 'aktivna', 'pauzirana', 'zavrsena', 'greska')),
  komentar TEXT,
  greska TEXT,
  meta_json TEXT,                          -- id-jevi u Meti: campaign, adset, creative, ad
  pokretanje_od TEXT,                      -- zaključano dok traje pokretanje, da dva klika ne stvore dvije kampanje
  potroseno REAL NOT NULL DEFAULT 0,
  prikazi INTEGER NOT NULL DEFAULT 0,
  klikovi INTEGER NOT NULL DEFAULT 0,
  poruke INTEGER NOT NULL DEFAULT 0,
  agent TEXT,
  odlucio_user_id TEXT,
  odluceno_at TEXT,
  kreirano TEXT NOT NULL,
  azurirano TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX kampanje_status ON kampanje (tenant_id, status);
