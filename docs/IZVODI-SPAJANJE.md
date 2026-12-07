# Automatski upis izvoda žiro računa

Google skripta u Gmailu u koji banka šalje izvode jednom dnevno pošalje novi PDF na `POST /izvod` (MCP Worker ga
prosljeđuje izvršitelju). Claude prepiše transakcije žiro računa, kod ih zbroji i provjeri stanje, a na ploču se
spremaju samo mjesečni zbrojevi. PDF se ne sprema. PDF može sadržavati i druge račune: i oni tada prolaze kroz
Cloudflare i Claude API.

## Jednom

1. Računi u postavkama zakupca (zadnje znamenke IBAN-a i prvi mjesec poslovanja):
   `postavke_json.izvodi = {"ziro": "....", "tekuci": "....", "od": "GGGG-MM"}`.
2. Napravi ključ (ostaje u međuspremniku):
   ```powershell
   $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') }) | Set-Clipboard
   ```
3. Upiši ga na izvršitelja (naredba pita za vrijednost, zalijepi):
   ```powershell
   npx wrangler secret put IZVOD_KLJUC --config apps/izvrsitelj/wrangler.jsonc
   ```
4. Na https://script.google.com (prijavljen u Gmail koji prima izvode) novi projekt, zalijepi
   `scripts/apps-script/izvodi.gs`.
5. Postavke projekta → Svojstva skripte: `PLOCA_URL` i `IZVOD_KLJUC` (isti ključ).
6. Pokreni `proba` i odobri pristup. Google upozori da aplikacija nije provjerena: to je tvoja skripta. Dobiva pristup
   cijelom Gmailu tog računa, a kod šalje samo PDF-ove iz upita na vrhu skripte.
7. Usporedi ispisane zbrojeve s izvodom. Ako se slažu, pokreni `postavi`.

## Stavke troškova

Uz zbrojeve se spremaju stavke troškova (datum, dobavljač, iznos, kategorija, usluga). Isplate s ostalih računa u PDF-u
koje bi mogle biti trošak obrta postaju prijedlozi na stranici Financije: potvrdi ih ili odbij. Odbijenoj se brišu
naziv, iznos i datum. Kratak opis djelatnosti za prepoznavanje: `postavke_json.izvodi.djelatnost`.

## Kad nešto ne valja

- Zbroj se ne slaže ili račun nije nađen: ništa se ne upisuje, na ploči se pojavi stavka „Čeka tebe”.
- Ploča nedostupna ili limit potrošnje dosegnut: skripta pokušava sljedeći dan, a Google javlja mailom.
- Isti mjesec se ne upisuje dvaput. Za ispravak koristi alat `upisi_izvod`.
