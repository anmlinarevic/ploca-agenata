# TikTok na ploči (samo čitanje)

Ploča čita TikTok preko **TikTokovog MCP poslužitelja za organske podatke** (TikTok Social MCP, nad TikTok API for Business):
`https://business-api.tiktok.com/open_mcp/tt-ads-mcp-organic-social`. Ne treba developerska aplikacija ni TikTokovo odobrenje.

## Što ploča dobiva

- **Račun, po danu (60 dana unatrag, ploča ih čuva i dulje):** pregledi videa, pregledi profila, lajkovi, komentari, dijeljenja,
  pratitelji (ukupno, novi, izgubljeni), jedinstveni gledatelji.
- **Svaka objava (ukupno od objave):** pregledi, lajkovi, komentari, dijeljenja, spremanja, novi pratitelji, pregledi profila,
  doseg, prosječno i ukupno vrijeme gledanja, udio gledanja do kraja, izvori prometa (For You, profil, pretraga…),
  krivulja zadržavanja po sekundama, zemlje, spol i vrsta gledatelja.
- **Ne dobiva:** pojmove pretrage i publiku računa (dob, zemlje, aktivnost) dok račun nema 100 pratitelja.

Napomene:
- TikTok daje brojke s odgodom od 24 do 48 sati; zadnji dan zato zna biti 0 pa se popravi u idućem krugu.
- Doseg, gledanje, izvori i zemlje TikTok prestaje davati kad video 7 dana nema aktivnosti. Ploča tada čuva zadnje poznate vrijednosti.
- Neke dnevne brojke TikTok upiše na susjedni dan (npr. 175 gledanja na dan prije objave). Ploča prikazuje ono što TikTok da.

## Kako radi

- Ploča se sama registrira na TikTokovom poslužitelju prijave (dinamička registracija, javni klijent s PKCE) i traži **samo dozvole za čitanje**:
  `user.info.basic user.info.username user.info.stats user.info.profile user.account.type user.insights video.list video.insights`.
- Zove samo dva alata: `account_user_get` i `account_user_post_list_get`. Alati koji pišu (komentari, objave) se nikad ne zovu.
- Tokeni su u bazi šifrirani (AES-GCM, ključ je tajna Workera `TIKTOK_KLJUC`) i nikad ne idu pregledniku ni u zapisnik.
- Prijava vrijedi godinu dana. Pristupni token se obnavlja sam; TikTok pri obnovi daje novi token za obnovu i ploča sprema njega.
- Čitanje: svakih 6 sati (cron od 30 minuta uzme jedan krug umjesto Parre, do 9 podzahtjeva) i gumbom **Osvježi TikTok** na Mrežama.
- Račun: ploča traži TikTok račun po korisničkom imenu. Ako je račun istog imena već ručno dodan, brojke idu na njega.

## Postavljanje (jednom)

1. TikTok račun mora biti **poslovni** (u aplikaciji: Postavke i privatnost → Račun → Prebaci na poslovni račun) i imati uključenu analitiku.
2. Migracija baze `0015_tiktok.sql` (nove tablice; stari kod ih ne dira):
   ```powershell
   npx wrangler d1 migrations apply ploca --remote --config apps/dashboard/wrangler.jsonc
   ```
3. Objavi dashboard i MCP (MCP alat `dohvati_mreze` čita nove tablice):
   ```powershell
   npx wrangler deploy --config apps/dashboard/wrangler.jsonc
   npx wrangler deploy --config apps/mcp/wrangler.jsonc
   ```
4. Ključ za šifriranje tokena. Naredba napravi nasumičan ključ i preda ga ravno Wrangleru, pa ga nitko ne vidi:
   ```powershell
   node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))" | npx wrangler secret put TIKTOK_KLJUC --config apps/dashboard/wrangler.jsonc
   ```
   Ako se ključ promijeni, spremljeni tokeni postaju nečitljivi i TikTok treba ponovno spojiti.
5. Na ploči otvori **Mreže → TikTok → Spoji TikTok**, prijavi se TikTok računom tvrtke i odobri pristup. Ploča se vrati na Mreže i odmah pročita podatke.

## Ako nešto ne radi

Poruka se vidi na Mrežama, na tabu TikTok, i na stranici Izvori.

- „Ploča nema ključ za šifriranje”: korak 4.
- „Prijava na TikTok je istekla ili je opozvana”: klikni **Spoji ponovno** (npr. nakon godinu dana ili ako je pristup opozvan u TikToku).
- „TikTok (account_user_get): …”: TikTokova poruka; najčešće račun nije poslovni ili analitika nije uključena (korak 1).
- **Odspoji TikTok** briše tokene na ploči i traži od TikToka da ih poništi; prikupljeni podaci ostaju.

## Testovi

`npm run test:tiktok` (lažni TikTok u `scripts/lazni-tiktok.mjs`: metapodaci, registracija, PKCE, obnova s rotacijom, MCP sa SSE odgovorima).
Provjere na pravom Workeru su u `scripts/meta-test.mjs` (dio `npm test`).
