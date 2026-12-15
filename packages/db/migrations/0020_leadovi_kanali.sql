-- Faza 3 i 4: leadovi (bez osobnih podataka) i upiti iz više kanala. Atribucija s weba stiže u mailu s obrasca.

CREATE TABLE leadovi (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  id TEXT NOT NULL,                        -- L-0001
  kanal TEXT NOT NULL CHECK (kanal IN ('web', 'email', 'instagram', 'facebook', 'whatsapp', 'tiktok', 'telefon', 'osobno', 'ostalo')),
  usluga TEXT NOT NULL DEFAULT 'ostalo' CHECK (usluga IN ('igraonica', 'sivanje', 'ostalo')),
  stadij TEXT NOT NULL DEFAULT 'novo' CHECK (stadij IN ('novo', 'odgovoreno', 'ponuda', 'prihvaceno', 'placeno', 'izgubljen')),
  razlog_gubitka TEXT,
  izvor TEXT,                              -- kratka oznaka: google, instagram, meta-oglas, preporuka, izravno …
  atribucija_json TEXT,                    -- utm, gclid, fbclid, ttclid, ad_id, landing (bez osobnih podataka)
  kampanja_id TEXT,
  upit_id TEXT,                            -- veza na upiti.id
  ponuda_broj TEXT,                        -- veza na parra_ponude.broj
  narudzba_id TEXT,
  vrijednost REAL,
  placeno REAL,
  prvi_odgovor_at TEXT,
  stadij_at TEXT NOT NULL,
  rucni_stadij INTEGER NOT NULL DEFAULT 0, -- 1 = vlasnik je ručno postavio stadij; sustav ga ne mijenja unatrag
  capi_poslano TEXT,                       -- kad je konverzija javljena Meti
  kreirano TEXT NOT NULL,
  azurirano TEXT NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
CREATE UNIQUE INDEX leadovi_upit ON leadovi (tenant_id, upit_id) WHERE upit_id IS NOT NULL;
CREATE INDEX leadovi_stadij ON leadovi (tenant_id, stadij, kreirano);

CREATE TABLE lead_dogadaji (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  lead_id TEXT NOT NULL,
  kad TEXT NOT NULL,
  sto TEXT NOT NULL,
  tko TEXT NOT NULL
);
CREATE INDEX lead_dogadaji_idx ON lead_dogadaji (tenant_id, lead_id, kad);

ALTER TABLE upiti ADD COLUMN kanal TEXT NOT NULL DEFAULT 'email';
ALTER TABLE upiti ADD COLUMN nacrt TEXT;               -- prijedlog odgovora agenta; šalje ga tek vlasnik
ALTER TABLE upiti ADD COLUMN nacrt_za TEXT;            -- id poruke na koju nacrt odgovara
ALTER TABLE upiti ADD COLUMN vanjski_id TEXT;          -- id sugovornika na Instagramu/Messengeru/WhatsAppu
