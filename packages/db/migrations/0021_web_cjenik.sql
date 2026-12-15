-- Faza 5: više web stranica, promjene kroz pull requestove i cjenik.

CREATE TABLE webovi (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  id TEXT NOT NULL,
  naziv TEXT NOT NULL,
  domena TEXT NOT NULL,
  gsc_svojstvo TEXT,                       -- npr. sc-domain:primjer.hr
  ga4_svojstvo TEXT,                       -- brojčani id svojstva GA4
  repo TEXT,                               -- vlasnik/naziv na GitHubu
  grana TEXT NOT NULL DEFAULT 'main',
  aktivno INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE web_mjere (
  tenant_id TEXT NOT NULL,
  web_id TEXT NOT NULL,
  vrsta TEXT NOT NULL CHECK (vrsta IN ('gsc', 'ga4', 'brzina')),
  podaci_json TEXT,
  greska TEXT,
  azurirano TEXT NOT NULL,
  PRIMARY KEY (tenant_id, web_id, vrsta)
);

CREATE TABLE pull_requesti (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  web_id TEXT NOT NULL,
  broj INTEGER NOT NULL,
  naslov TEXT NOT NULL,
  grana TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'otvoren' CHECK (status IN ('otvoren', 'spojen', 'zatvoren')),
  url TEXT NOT NULL,
  pregled_url TEXT,
  kampanja_id TEXT,
  agent TEXT,
  opis TEXT,
  komentar TEXT,                           -- zadnji komentar vlasnika (agent ga čita)
  vraceno INTEGER NOT NULL DEFAULT 0,
  datoteke_json TEXT,
  kreirano TEXT NOT NULL,
  azurirano TEXT NOT NULL,
  PRIMARY KEY (tenant_id, web_id, broj)
);

CREATE TABLE cjenik (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  id TEXT NOT NULL,
  usluga TEXT NOT NULL CHECK (usluga IN ('igraonica', 'sivanje', 'ostalo')),
  naziv TEXT NOT NULL,
  jedinica TEXT NOT NULL DEFAULT 'kom',
  cijena REAL NOT NULL CHECK (cijena >= 0),
  opis TEXT,
  red INTEGER NOT NULL DEFAULT 0,
  aktivno INTEGER NOT NULL DEFAULT 1,
  azurirano TEXT NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
