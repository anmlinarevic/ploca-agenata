-- Faza 2: što agent ili ploča naprave kasnije (Zakazano) i rokovi obrta (Propisi i obveze).

CREATE TABLE zakazano (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  id TEXT NOT NULL,
  agent TEXT,                              -- tko je zakazao / tko izvršava
  vrsta TEXT NOT NULL CHECK (vrsta IN ('zadatak', 'podsjetnik', 'kampanja_start', 'kampanja_kraj')),
  kad TEXT NOT NULL,                       -- ISO vrijeme (UTC)
  opis TEXT NOT NULL,
  veza_tip TEXT,
  veza_id TEXT,
  status TEXT NOT NULL DEFAULT 'zakazano' CHECK (status IN ('zakazano', 'izvrseno', 'otkazano', 'greska')),
  greska TEXT,
  kreirao TEXT NOT NULL,                   -- agent:<ime> | user:<id> | sustav
  kreirano TEXT NOT NULL,
  zavrseno TEXT,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX zakazano_dospijece ON zakazano (status, kad);

CREATE TABLE obveze (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  id TEXT NOT NULL,
  naziv TEXT NOT NULL,
  opis TEXT,
  ponavljanje TEXT NOT NULL DEFAULT 'jednom' CHECK (ponavljanje IN ('jednom', 'mjesecno', 'kvartalno', 'godisnje')),
  dan INTEGER,                             -- dan u mjesecu (mjesecno/kvartalno/godisnje)
  mjesec INTEGER,                          -- mjesec (godisnje) ili prvi mjesec kvartala
  datum TEXT,                              -- ponavljanje = 'jednom'
  izvor_url TEXT,
  provjereno TEXT,                         -- datum zadnje provjere; NULL = nije provjereno
  zadnje_obavljeno TEXT,                   -- rok (YYYY-MM-DD) koji je vlasnik označio obavljenim
  aktivno INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, id)
);
