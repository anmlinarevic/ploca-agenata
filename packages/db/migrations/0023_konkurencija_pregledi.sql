-- Konkurencija kao popis o kojem odlučuje vlasnik: agent predlaže, vlasnik potvrđuje ili odbija.
-- Postojeći redovi (usporedba cijena) ostaju i računaju se kao „prati”.
ALTER TABLE konkurenti ADD COLUMN stanje TEXT NOT NULL DEFAULT 'prati';   -- prijedlog | prati | ne
ALTER TABLE konkurenti ADD COLUMN novo TEXT;                               -- što se promijenilo (jedna rečenica)
ALTER TABLE konkurenti ADD COLUMN opis TEXT;                               -- zašto je predložen
ALTER TABLE konkurenti ADD COLUMN ponovno INTEGER NOT NULL DEFAULT 0;      -- 1 = ponovni prijedlog nakon „nije konkurencija”
ALTER TABLE konkurenti ADD COLUMN web TEXT;
ALTER TABLE konkurenti ADD COLUMN cjenik_url TEXT;
ALTER TABLE konkurenti ADD COLUMN profil_url TEXT;
ALTER TABLE konkurenti ADD COLUMN stavke_json TEXT;                        -- [[naziv, cijena], …] koje je agent našao
CREATE INDEX konkurenti_stanje ON konkurenti (tenant_id, stanje);
