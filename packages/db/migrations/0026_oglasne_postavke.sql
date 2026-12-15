-- Postavke kampanje po kanalu (ključne riječi i naslovi za Google, kontekst za ChatGPT oglase…). JSON, bez osobnih podataka.
ALTER TABLE kampanje ADD COLUMN postavke_json TEXT;
