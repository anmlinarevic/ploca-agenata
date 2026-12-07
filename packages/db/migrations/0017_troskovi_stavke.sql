-- Stavke troškova poslovanja: s izvoda žiro računa i, uz vlasnikovu potvrdu, poslovni troškovi plaćeni s osobnog računa.
-- Bez IBAN-a i opisa plaćanja: samo datum, dobavljač, iznos i razvrstavanje.
CREATE TABLE troskovi_stavke (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  id TEXT NOT NULL,                      -- otisak (izvor, datum, iznos, dobavljač, redni broj), da isti izvod ne udvostruči stavke
  mjesec TEXT NOT NULL,                  -- mjesec izvoda
  datum TEXT,
  dobavljac TEXT,                        -- NULL kad je prijedlog s osobnog računa odbijen
  iznos REAL,                            -- EUR; NULL kad je odbijen
  kategorija TEXT NOT NULL,
  usluga TEXT NOT NULL DEFAULT 'zajednicko' CHECK (usluga IN ('sivanje', 'igraonica', 'zajednicko')),
  izvor TEXT NOT NULL CHECK (izvor IN ('ziro', 'privatno')),
  status TEXT NOT NULL CHECK (status IN ('potvrdjeno', 'predlozeno', 'odbijeno')),
  azurirano TEXT NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX troskovi_mjesec ON troskovi_stavke (tenant_id, mjesec);

-- Što je vlasnik odabrao za dobavljača; vrijedi za nove stavke.
CREATE TABLE dobavljaci_pravila (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  dobavljac_kljuc TEXT NOT NULL,
  kategorija TEXT NOT NULL,
  usluga TEXT NOT NULL,
  PRIMARY KEY (tenant_id, dobavljac_kljuc)
);
