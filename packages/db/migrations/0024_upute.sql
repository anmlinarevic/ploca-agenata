-- Dopune uputa koje piše vlasnik na ploči. Temeljne upute agenata ostaju u repozitoriju (packages/agenti) i ne mijenjaju se odavde.
-- agent = '*' je zajednički opis poslovanja koji čita svaki agent; inače je id agenta.
CREATE TABLE upute (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  agent TEXT NOT NULL,
  tekst TEXT NOT NULL,
  azurirano TEXT NOT NULL,
  PRIMARY KEY (tenant_id, agent)
);
