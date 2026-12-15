-- Oglasi vođeni budžetom: vlasnik određuje mjesečni budžet, agent ga raspoređuje po kanalima i vodi kampanje.
-- Kampanje se prepisuju zbog šireg popisa kanala (SQLite ne mijenja CHECK); svi redovi i stupci ostaju.

CREATE TABLE kampanje_nova (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  id TEXT NOT NULL,
  kanal TEXT NOT NULL DEFAULT 'meta' CHECK (kanal IN ('meta', 'google', 'pinterest', 'tiktok', 'chatgpt', 'ostalo')),
  naziv TEXT NOT NULL,
  cilj TEXT NOT NULL CHECK (cilj IN ('posjet', 'poruke')),
  usluga TEXT NOT NULL DEFAULT 'ostalo' CHECK (usluga IN ('igraonica', 'sivanje', 'ostalo')),
  strop REAL NOT NULL CHECK (strop > 0),   -- EUR, ukupno za ovu kampanju; više se ne troši
  od TEXT NOT NULL,
  do TEXT NOT NULL,
  publika_json TEXT,
  tekst TEXT NOT NULL,
  naslov TEXT,
  slika_kljuc TEXT,
  utm_campaign TEXT NOT NULL,
  smjestaj TEXT,
  smjestaj_razlog TEXT,
  landing_url TEXT,
  pr_broj INTEGER,
  razlog TEXT,
  status TEXT NOT NULL DEFAULT 'ceka' CHECK (status IN ('ceka', 'odobreno', 'vraceno', 'odbijeno', 'aktivna', 'pauzirana', 'zavrsena', 'greska')),
  komentar TEXT,
  greska TEXT,
  meta_json TEXT,
  pokretanje_od TEXT,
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
  samostalno INTEGER NOT NULL DEFAULT 0,   -- 1 = odobrila ju je ploča po pravilu budžeta, ne vlasnik klikom
  objava_kanal TEXT,                       -- instagram | facebook: oglas je pojačana vlastita objava
  objava_id TEXT,
  zahtjev TEXT CHECK (zahtjev IN ('pauziraj', 'nastavi', 'zavrsi')),   -- što agent traži za kampanju koja radi
  zahtjev_razlog TEXT,
  PRIMARY KEY (tenant_id, id)
);
INSERT INTO kampanje_nova (tenant_id, id, kanal, naziv, cilj, usluga, strop, od, do, publika_json, tekst, naslov, slika_kljuc, utm_campaign, smjestaj, smjestaj_razlog,
  landing_url, pr_broj, razlog, status, komentar, greska, meta_json, pokretanje_od, potroseno, prikazi, klikovi, poruke, agent, odlucio_user_id, odluceno_at, kreirano, azurirano, version)
SELECT tenant_id, id, kanal, naziv, cilj, usluga, strop, od, do, publika_json, tekst, naslov, slika_kljuc, utm_campaign, smjestaj, smjestaj_razlog,
  landing_url, pr_broj, razlog, status, komentar, greska, meta_json, pokretanje_od, potroseno, prikazi, klikovi, poruke, agent, odlucio_user_id, odluceno_at, kreirano, azurirano, version FROM kampanje;
DROP TABLE kampanje;
ALTER TABLE kampanje_nova RENAME TO kampanje;
CREATE INDEX kampanje_status ON kampanje (tenant_id, status);

CREATE TABLE oglasni_budzet (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),
  mjesecno REAL NOT NULL DEFAULT 0 CHECK (mjesecno >= 0),   -- EUR po mjesecu; to je jedini iznos koji određuje vlasnik
  samostalno INTEGER NOT NULL DEFAULT 0,                    -- 1 = agent smije sam pokretati kampanje unutar budžeta
  azurirano TEXT NOT NULL
);
