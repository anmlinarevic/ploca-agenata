-- TikTok preko TikTokovog MCP poslužitelja za organske podatke (TikTok Social MCP, TikTok API for Business).
-- Ploča se sama registrira kao klijent (OAuth s PKCE), vlasnik se jednom prijavi TikTok računom, a ploča traži samo dozvole za čitanje.
-- Tokeni se spremaju šifrirani (AES-GCM, ključ je tajna Workera TIKTOK_KLJUC); u bazi nema ničega čitljivog.

-- Jedna veza po zakupcu: registrirani klijent, adrese poslužitelja prijave i šifrirani tokeni.
CREATE TABLE tiktok_veze (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),
  client_id TEXT,                        -- klijent registriran na TikTokovom poslužitelju prijave (javni, bez tajne)
  redirect_uri TEXT,                     -- adresa povratka registrirana uz klijenta
  token_url TEXT,                        -- adrese poslužitelja prijave (pročitane iz njegovih metapodataka pri spajanju)
  autorizacija_url TEXT,
  opoziv_url TEXT,
  tokeni TEXT,                           -- šifrirano: {"pristup": ..., "obnova": ...}
  pristup_istjece TEXT,                  -- ISO vrijeme isteka pristupnog tokena
  obnova_istjece TEXT,                   -- ISO vrijeme isteka tokena za obnovu (ako ga poslužitelj kaže)
  dozvole TEXT,                          -- dozvole koje je TikTok odobrio (razmakom odvojene)
  korisnik TEXT,                         -- korisničko ime TikTok računa (bez @), nakon prvog čitanja
  spojeno TEXT,                          -- kad je vlasnik zadnji put spojio račun
  zadnje TEXT,                           -- zadnji pokušaj čitanja
  zadnje_uspjesno TEXT,
  greska TEXT
);

-- Prijava u tijeku: stanje (state) i PKCE verifikator, šifriran. Vrijedi 15 minuta; briše se kad se prijava završi.
CREATE TABLE tiktok_prijave (
  stanje TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  akter TEXT NOT NULL,                   -- korisnik ploče koji je pokrenuo prijavu (samo on je može završiti)
  verifikator TEXT NOT NULL,             -- šifrirano
  kreirano TEXT NOT NULL
);

-- Objave TikTok računa s brojkama i uvidima gledanja. Brojke su ukupne od objave (TikTok ih ne ograničava na 60 dana).
-- Doseg, vrijeme gledanja, izvori i zemlje TikTok prestaje davati kad video 7 dana nema aktivnosti, pa se zadnje poznate vrijednosti čuvaju.
CREATE TABLE tiktok_objave (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  racun_id TEXT NOT NULL,
  id TEXT NOT NULL,                      -- item_id
  vrsta TEXT,                            -- video, slika
  objavljeno TEXT NOT NULL,              -- ISO vrijeme (UTC)
  poveznica TEXT,
  opis TEXT,                             -- prvih 90 znakova, bez @oznaka, e-mailova i brojeva telefona
  trajanje REAL,                         -- sekunde
  pregledi INTEGER,
  lajkovi INTEGER,
  komentari INTEGER,
  dijeljenja INTEGER,
  spremanja INTEGER,
  doseg INTEGER,
  prosjek_gledanja REAL,                 -- sekunde
  ukupno_gledanja INTEGER,               -- sekunde
  do_kraja REAL,                         -- udio gledanja do kraja (0 do 1)
  novi_pratitelji INTEGER,
  pregledi_profila INTEGER,
  izvori_json TEXT,                      -- [{izvor, udio}] (For You, profil, pretraga…)
  zadrzavanje_json TEXT,                 -- [{s, udio}] krivulja zadržavanja po sekundama
  zemlje_json TEXT,                      -- [{zemlja, udio}]
  publika_json TEXT,                     -- spol i vrsta gledatelja: {"spol": [...], "vrsta": [...]}
  uvidi_azurirani TEXT,                  -- kad su zadnji put stigli doseg i gledanje
  azurirano TEXT NOT NULL,
  PRIMARY KEY (tenant_id, racun_id, id)
);
CREATE INDEX tiktok_objave_vrijeme ON tiktok_objave (tenant_id, racun_id, objavljeno);
