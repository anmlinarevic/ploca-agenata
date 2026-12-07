-- Mjesečni zbrojevi s izvoda žiro računa obrta. Samo zbrojevi: bez IBAN-a, imena, opisa plaćanja i pojedinačnih transakcija.
-- Izvode čita agent za financije izvan ploče (ploča nema pristup pošti) i upisuje ih alatom upisi_izvod.
CREATE TABLE izvodi_mjesecno (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  mjesec TEXT NOT NULL,                  -- YYYY-MM na koji se izvod odnosi
  stanje_pocetak REAL NOT NULL,          -- EUR; pocetak + uplate - troskovi - stednja - privatno = kraj
  uplate REAL NOT NULL,                  -- sve uplate na žiro račun
  troskovi REAL NOT NULL,                -- troškovi poslovanja
  stednja REAL NOT NULL,                 -- štednja, rezerva i investicije (nije trošak ni privatna isplata)
  privatno REAL NOT NULL,                -- prijenosi na vlasnikov tekući račun
  stanje_kraj REAL NOT NULL,
  kategorije_json TEXT,                  -- troškovi po skupinama, zbroj jednak `troskovi`
  azurirano TEXT NOT NULL,
  PRIMARY KEY (tenant_id, mjesec)
);
