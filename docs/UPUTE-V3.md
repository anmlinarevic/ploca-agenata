# Ploča v3: što trebaš napraviti ti

Sve naredbe idu u PowerShell, iz mape `C:\Users\AnteMlinarevic\ploca-agenata`. Jedna naredba po bloku.
Ključeve i tokene upisuješ samo ti, u svom terminalu. Ne šalji ih u chat.

**Dio A** (oko 30 minuta) stavlja v3 u rad. **Dio B** su spajanja; svako je neovisno i može čekati.

## Što je provjereno, a što nije

- Provjereno: svi stari i novi testovi na lokalnoj bazi, probna izgradnja sva tri Workera, izgled novih stranica
  s izmišljenim podacima na računalu i mobitelu.
- **Nije provjereno sa stvarnim servisima**: GitHub, Meta (poruke, oglasi, konverzije), WhatsApp, GA4 i PageSpeed
  isprobani su samo s lažnim odgovorima. Prvo spajanje svakog od njih prati i provjeri rezultat u samom servisu.
- Paušal: tablicu razreda, rokove (doprinosi do 15. u mjesecu za prethodni, predujam poreza do kraja tromjesečja,
  prag 60.000 €) i doprinose za 2026. (290,98 € mjesečno) uzeo sam iz službenog vodiča Porezne uprave. PO-SD za 2026.
  zbog izmjena zakona (Nar. nov. 142/26) treba predati do **31. 1. 2027.**, ne do 15. 1. Podaci za 2027. dolaze iz
  sažetka tih izmjena, ne iz tablice Porezne uprave, pa ih potvrdi (dolje).
- Razred ploča računa iz uplata na žiro računu s uvezenih izvoda, dakle iz stvarnih brojki, ali to je procjena:
  gotovina i uplate koje nisu od obrta ne razlikuju se. Mjerodavna je Knjiga prometa i na kraju PO-SD.

---

## Dio A: stavljanje u rad

### A1. Pregledaj i spoji pull requestove

1. Pull request u `ploca-agenata` (ploča). Pregledaj pa **Merge**.
2. Pull request u `Tina-Obrt` (web stranica: bilježenje izvora upita i dopuna politike privatnosti). Pročitaj tekst
   politike prije spajanja. Spajanje odmah objavljuje stranicu. Može se spojiti neovisno o ploči.

### A2. Povuci kod

```powershell
cd C:\Users\AnteMlinarevic\ploca-agenata
```

```powershell
git switch main
```

```powershell
git pull
```

```powershell
npm ci
```

### A3. Sigurnosna kopija baze

Kopija sadrži osobne podatke iz upita. Sprema se izvan repozitorija (repozitorij je javan). Obriši je kad se
uvjeriš da sve radi.

```powershell
npx wrangler d1 export ploca --remote --output "$HOME\ploca-prije-v3.sql" --config apps/mcp/wrangler.jsonc
```

### A4. Migracije baze

Prvo pogledaj što čeka (očekuje se 0019 do 0028; 0025 prepisuje tablicu kampanja i dodaje budžet, pa izvezi bazu prije; 0027 dodaje Nabavu i isključuje automatsku potrošnju po normama, 0028 račune dobavljača):

```powershell
npx wrangler d1 migrations list ploca --remote --config apps/mcp/wrangler.jsonc
```

Ako je popis takav, primijeni:

```powershell
npx wrangler d1 migrations apply ploca --remote --config apps/mcp/wrangler.jsonc
```

Migracije samo dodaju tablice i stupce, pa stari kod i dalje radi s novom bazom.

### A5. MCP (mora prvi)

```powershell
npx wrangler deploy --config apps/mcp/wrangler.jsonc
```

### A6. Tokeni za nove agente (prije izvršitelja)

Bez ovoga tjedni i mjesečni pregled stanu na prvom novom agentu. Treba ti `TOKEN_PEPPER` (isti kao dosad).

```powershell
$env:TOKEN_PEPPER = Read-Host "TOKEN_PEPPER"
```

Proba (izda tokene, provjeri ih i obriše; ništa ne mijenja u postavkama):

```powershell
node scripts/tokeni-izvrsitelja.mjs piccolini --proba
```

Ako su svi retci `ok`, izdaj prave:

```powershell
node scripts/tokeni-izvrsitelja.mjs piccolini
```

```powershell
Remove-Item Env:TOKEN_PEPPER
```

Ostalim postojećim tokenima (npr. za zakazane zadatke) dodaj nove alate. Prva naredba samo pripremi datoteku:

```powershell
node scripts/prava-agenata.mjs piccolini "$env:TEMP\prava.sql"
```

```powershell
npx wrangler d1 execute ploca --remote --config apps/mcp/wrangler.jsonc --file "$env:TEMP\prava.sql"
```

### A7. Izvršitelj i ploča

```powershell
npx wrangler deploy --config apps/izvrsitelj/wrangler.jsonc
```

```powershell
npx wrangler deploy --config apps/dashboard/wrangler.jsonc
```

Ako deploy javi da je previše Cron okidača: besplatni plan dopušta 5 po računu, a ploča i izvršitelj sad koriste 4.

### A8. Prva provjera (na ploce.piccoliniplay.hr)

1. **Konekcije**: vidiš što je spojeno. Gmail, Parra i Meta brojke trebaju ostati spojeni.
2. **Leadovi**: popune se sami iz postojećih upita (prvo otvaranje može potrajati koju sekundu). Provjeri nekoliko
   stadija i po potrebi ih ispravi.
3. **Cjenik** → **Uvezi s weba**. Provjeri cijene.
4. **Propisi i obveze**: pogledaj karticu „Paušal: prag i razred”. Pokazuje razred prema tvojim primicima, godišnji
   porez i predujam po tromjesečju, procjenu primitaka za cijelu godinu (djelatnost je počela u ožujku 2026., pa se
   računa kao 10 mjeseci) i doprinose. Prođi je s knjigovođom i za svaki rok koji potvrdi klikni **Provjereno**.
   Pitanja za knjigovođu: (a) odgovara li razred stvarnim primicima iz KPR-a, (b) je li obrt tvoja jedina djelatnost
   (inače se doprinosi računaju drukčije), (c) uračunava li se prirez, (d) koja je mjesečna osnovica doprinosa za 2027.
   i koji ti koeficijent pripada. Od 2027. doprinosi ovise o primicima prošle godine: 0,4 do 40.000 €, 0,45 do 50.000 €,
   0,5 do 60.000 €, a porez za primitke iznad 40.000 € raste jer se paušalni izdaci smanjuju na 70 % odnosno 55 %.
5. **Zadaci**: zadaj jedan mali zadatak bilo kojem agentu. Sad se pokreće odmah, sam.

### A9. Automatika (po želji, troši novac)

Na **Konekcije**:

- **Mjesečni limit** (zadano 20 USD): postavi prije ostalog.
- **Tjedni i mjesečni pregled agenata**: tjedni ima 5 agenata (konkurencija, Analitičar mreža, oglasi, voditelj marketinga, koordinator), mjesečni 10. Nakon prvog tjedna pogledaj potrošnju.
- **Nacrti odgovora**: agent piše nacrt, a šalješ ti.
- **Računi dobavljača**: učitavanje računa na Proizvodnji radi bez dodatnog podešavanja (treba samo ANTHROPIC_API_KEY, koji izvršitelj već ima). Računi iz maila traže Google skriptu: docs/RACUNI-NABAVE.md. Jedan račun košta oko 1 do 3 centa; najviše 30 čitanja na dan s ploče i 12 iz maila.
- **Nabava (dnevna provjera stranica dobavljača)**: ne treba prekidač. Svaki dan u 6:00 UTC izvršitelj pokrene agenta Nabava ako je na Proizvodnji dodana barem jedna stranica. Jedna provjera troši oko 0,05 do 0,3 USD ovisno o broju stranica. Isključiš je tako da ukloniš stranice. Gumb „Provjeri sada” radi isto na zahtjev.

---

## Dio B: spajanja

Nakon svakog `secret put` nije potreban novi deploy.

### B1. GitHub (agenti predlažu izmjene stranice i landing stranice)

1. github.com/settings/personal-access-tokens/new
2. Ime `ploca-agenti`, rok npr. 1 godina (upiši si podsjetnik na ploči, **Zakazano**).
3. **Repository access** → **Only select repositories** → samo `Tina-Obrt`.
4. **Permissions** → **Contents**: Read and write; **Pull requests**: Read and write. Ništa drugo.
5. Kopiraj token i upiši ga na dva mjesta:

```powershell
npx wrangler secret put GITHUB_TOKEN --config apps/mcp/wrangler.jsonc
```

```powershell
npx wrangler secret put GITHUB_TOKEN --config apps/dashboard/wrangler.jsonc
```

Token s pravom pisanja tehnički može pisati i izravno u `main`; kod ploče to ne radi. Ako tvoj GitHub plan dopušta
pravila za privatne repozitorije, dodaj pravilo da izmjene u `main` idu samo kroz pull request (bez obaveznih
odobrenja).

Proba: **Zadaci** → agent **Razvoj stranice** → „Predloži probnu stranicu /akcija/proba/”. Na stranici **Web** se
pojavi prijedlog. Otvori ga na GitHubu, pogledaj datoteke, pa **Odbaci**.

### B2. Instagram i Messenger poruke na ploči

1. Smisli dugačak niz za provjeru adrese i upiši ga:

```powershell
npx wrangler secret put META_VERIFY_TOKEN --config apps/mcp/wrangler.jsonc
```

2. developers.facebook.com → tvoja aplikacija (ona iz `META-SPAJANJE.md`) → **Postavke** → **Osnovno** → kopiraj
   **App Secret**:

```powershell
npx wrangler secret put META_APP_SECRET --config apps/mcp/wrangler.jsonc
```

3. U aplikaciji dodaj proizvode **Webhooks**, **Messenger** i **Instagram**. Kao adresu upiši
   `https://ploca-mcp.anmlinarevic.workers.dev/meta/webhook`, a kao Verify Token niz iz koraka 1.
4. Pretplati stranicu i Instagram račun na polja: `messages`, `messaging_postbacks`, `messaging_referrals`,
   `message_echoes`.
5. Za slanje odgovora s ploče: korisniku sustava izdaj **novi token** s dosadašnjim dozvolama i još
   `pages_messaging`, `instagram_manage_messages`, `pages_manage_metadata`, pa ga upiši:

```powershell
npx wrangler secret put META_TOKEN --config apps/dashboard/wrangler.jsonc
```

6. Pošalji si poruku s drugog profila i provjeri da se pojavi pod **Upiti**.

Meta može tražiti objavu aplikacije i **App Review** (Advanced Access) prije nego počnu stizati poruke ljudi koji
nemaju ulogu u aplikaciji. To iz koda ne mogu provjeriti. Ako tvoja poruka stiže, a tuđa ne, to je razlog.
Odgovor s ploče Meta dopušta 24 sata od kupčeve zadnje poruke; poslije toga kopiraš tekst i šalješ iz aplikacije.

### B3. WhatsApp (preporučujem preskočiti za sada)

WhatsApp Business Platform može tražiti prebacivanje broja s mobilne aplikacije. **Nemoj prebacivati svoj
postojeći broj** dok u Metinoj dokumentaciji ne provjeriš „coexistence” za svoj slučaj. Ako ipak spajaš: isti
webhook, pretplata na `messages`, i token na ploču:

```powershell
npx wrangler secret put WHATSAPP_TOKEN --config apps/dashboard/wrangler.jsonc
```

### B4. Meta oglasi

Ti na stranici **Kampanje** određuješ samo **mjesečni budžet**. Agent za oglase raspoređuje ga po kanalima, predlaže i vodi kampanje; ploča u kodu ne dopušta da zbroj stropova kampanja pređe budžet, a svaka kampanja ima vlastiti strop i u Meti (lifetime budget). Dok ne uključiš „Agent smije sam pokretati kampanje unutar budžeta”, sve čeka tvoj klik (**Odobri strop**, pa **Pokreni**). Kad to uključiš, Meta kampanje unutar budžeta ploča sama odobri i pokrene; **Zaustavi sve oglase** pauzira sve i gasi samostalni način. Ostale kanale (Google, Pinterest, TikTok, ChatGPT…) ploča ne pokreće: agent napiše kampanju, ti je postaviš na toj platformi i ovdje upišeš brojke.

1. U Meta Business postavkama: oglasni račun s tvojom karticom (dodaješ je ti), dodijeljen korisniku sustava, i
   token s dozvolama `ads_management`, `ads_read`, `business_management`, `pages_manage_ads`.
2. Upiši redom (broj računa bez `act_`, id Facebook stranice, naziv platitelja za EU, npr. `Piccolini Play, obrt za usluge`):

```powershell
npx wrangler secret put META_ADS_TOKEN --config apps/dashboard/wrangler.jsonc
```

```powershell
npx wrangler secret put META_OGLASNI_RACUN --config apps/dashboard/wrangler.jsonc
```

```powershell
npx wrangler secret put META_STRANICA_OGLASA --config apps/dashboard/wrangler.jsonc
```

```powershell
npx wrangler secret put META_DSA --config apps/dashboard/wrangler.jsonc
```

3. Po želji: `META_IG_OGLASA` (id Instagram računa) i `META_PIXEL_ID` (za javljanje plaćenih narudžbi), istom
   naredbom s tim imenom.
3a. Igraonica sa svoje stranice: `META_STRANICA_IGRAONICA` (id Facebook stranice igraonice) i `META_IG_IGRAONICA`
   (id njezina Instagram računa). Tada kampanje za igraonicu idu s tih računa, a sve ostalo s `META_STRANICA_OGLASA` /
   `META_IG_OGLASA`. Bez njih i igraonica ide s glavne stranice. Korisnik sustava mora imati pristup objema stranicama.
   Za piccolini: `META_STRANICA_IGRAONICA` = 1006607469205603, `META_IG_IGRAONICA` = 17841449556256778.
4. **Počni s malim budžetom** (npr. 30 € mjesečno) i neka agent prvi mjesec vodi uz tvoj klik (samostalni način isključen). Nakon **Pokreni** otvori Ads Manager i provjeri proračun,
   datume, publiku i tekst. Tek tada vjeruj većim iznosima. Postavi i limit potrošnje na samom oglasnom računu.

### B4a. Google Ads, ChatGPT oglasi i Pinterest (neobavezno, svaki kanal zasebno)

Kanal koji ovdje ne spojiš ostaje ručan: agent napiše kampanju, ti je postaviš na platformi i upišeš brojke. Kad kanal spojiš,
ploča za njega sama stvara kampanju (uvijek pauziranu), uključuje je, čita potrošnju i rezultate i zaustavlja je na stropu.
Račun na svakoj platformi mora biti u **eurima**; u drugoj valuti ploča odbija stvarati kampanje.
Tajne upisuješ ti, u svom terminalu; ja ih ne vidim. Nakon svake naredbe unesi vrijednost kad je zatraži.

**Google Ads** (pretraga; najbolji prvi kanal za bannere, jer ljudi sami traže „banner s imenom”)

1. Google Ads račun s tvojom karticom (adwords.google.com). Zapiši 10-znamenkasti broj računa (**Customer ID**).
2. U Google Cloud Consoleu (isti projekt kao za Search Console ili novi): uključi **Google Ads API**. Na stranici *Google Ads API → Overview*
   zatraži pristup. Za naše potrebe dovoljan je **Explorer** (2.880 radnji dnevno); Basic se odobrava automatski nakon provjere brenda.
   Developer token više nije potreban.
3. *APIs & Services → OAuth consent screen*: postavi **In production** (u „Testing” načinu token istječe za 7 dana). *Credentials → Create
   credentials → OAuth client ID → Desktop app* daje **Client ID** i **Client secret**.
4. Refresh token: otvori OAuth 2.0 Playground (developers.google.com/oauthplayground), u postavkama (zupčanik) uključi „Use your own OAuth
   credentials” i upiši Client ID i secret (u klijentu dodaj redirect `https://developers.google.com/oauthplayground`). Za scope upiši
   `https://www.googleapis.com/auth/adwords`, prijavi se Google računom koji ima pristup Ads računu, pa „Exchange authorization code for tokens”.
   Kopiraj **Refresh token**.
5. Upiši tajne:

```powershell
npx wrangler secret put GOOGLE_ADS_CLIENT_ID --config apps/dashboard/wrangler.jsonc
```

```powershell
npx wrangler secret put GOOGLE_ADS_CLIENT_SECRET --config apps/dashboard/wrangler.jsonc
```

```powershell
npx wrangler secret put GOOGLE_ADS_REFRESH_TOKEN --config apps/dashboard/wrangler.jsonc
```

```powershell
npx wrangler secret put GOOGLE_ADS_CUSTOMER_ID --config apps/dashboard/wrangler.jsonc
```

Ako je tvoj račun podređen voditeljskom (manager) računu, dodaj i `GOOGLE_ADS_LOGIN_CUSTOMER_ID` s brojem voditeljskog računa.
Google nema ukupni strop za kampanje u pretrazi: ploča postavi dnevni proračun (strop podijeljen brojem dana) i pauzira kampanju kad
potrošnja dosegne 85 % stropa. Za svaki slučaj postavi i mjesečni limit potrošnje na samom Google računu.

**ChatGPT oglasi**

1. Račun u ChatGPT Ads Manageru (beta; odobrenje i dostupnost ovise o državi i pravnoj osobi, provjeri na ads.openai.com). Račun u eurima.
2. U Ads Manageru: *Settings → API key*. Ključ vrijedi za taj jedan oglasni račun. Ključ iz OpenAI platforme za razvojne programere ne radi.
3. Upiši tajnu:

```powershell
npx wrangler secret put OPENAI_ADS_API_KEY --config apps/dashboard/wrangler.jsonc
```

Kampanja ima ukupni strop u samoj platformi (lifetime spend limit), pa ne može potrošiti više od stropa. U Europi se oglasi ciljaju
na razini države i ne personaliziraju; zato agent tamo ne šalje lokalne kampanje za igraonicu.

**Pinterest**

1. Pinterest poslovni račun i oglasni račun u eurima (pinterest.com/business). Zapiši **ID oglasnog računa**.
2. Napravi ploču (board) za oglasne pinove, npr. „Piccolini oglasi”, i zapiši njezin ID.
3. Na developers.pinterest.com napravi aplikaciju i zatraži pristup za oglase (**Standard**; Trial često ne dopušta pisanje). Dozvole:
   `ads:read`, `ads:write`, `pins:read`, `pins:write`, `boards:read`, `user_accounts:read`. Autoriziraj aplikaciju svojim računom da dobiješ
   refresh token. Ploča pristupni token obnavlja sama.
4. Upiši tajne:

```powershell
npx wrangler secret put PINTEREST_APP_ID --config apps/dashboard/wrangler.jsonc
```

```powershell
npx wrangler secret put PINTEREST_APP_SECRET --config apps/dashboard/wrangler.jsonc
```

```powershell
npx wrangler secret put PINTEREST_REFRESH_TOKEN --config apps/dashboard/wrangler.jsonc
```

```powershell
npx wrangler secret put PINTEREST_AD_ACCOUNT_ID --config apps/dashboard/wrangler.jsonc
```

```powershell
npx wrangler secret put PINTEREST_BOARD_ID --config apps/dashboard/wrangler.jsonc
```

**Provjera spajanja:** nakon upisa tajni na stranici Kampanje klikni **Provjeri spajanje**. To samo čita: kaže radi li pristup, koji je račun i je li u eurima. Ništa se ne stvara ni ne troši.

**Prva kampanja na svakom kanalu** neka bude mala (npr. 10 €) i uz tvoj klik (samostalni način isključen). Nakon **Pokreni** otvori samu
platformu i provjeri proračun, datume, publiku, tekst i stranicu na koju oglas vodi. Konekcije u ploči pokazuju koji su kanali spojeni.
Integracije su pisane prema službenoj dokumentaciji, ali ih ovdje nitko nije mogao isprobati na pravom računu: ako platforma odbije neko
polje, poruka stoji uz kampanju (status „Greška”) i ponovno pokretanje nastavlja gdje je stalo, bez duplikata.

**TikTok oglasi** nisu spojeni: TikTokov Marketing API traži zasebnu prijavu aplikacije i odobrenje, a oglasi traže video. Ostaju ručni.

### B5. Google Analytics 4

1. U istom Google Cloud projektu kao za Search Console (`GSC-SPAJANJE.md`): **APIs & Services** → **Library** →
   **Google Analytics Data API** → **Enable**.
2. analytics.google.com → **Admin** → **Property access management** → dodaj e-mail servisnog računa kao **Viewer**.
3. **Admin** → **Property settings**: kopiraj **Property ID** (broj).
4. Na ploči: **Web** → **Dodaj ili uredi stranicu** → domena `piccoliniplay.hr`, GA4 id → **Spremi** → **Osvježi**.
5. U GA4 označi događaj `upit_poslan` kao **key event**, da se vidi koji izvor donosi upite.

### B6. PageSpeed (neobavezno)

Radi i bez ključa. Ako se na stranici Web pojavi greška o ograničenju, u Google Cloudu uključi **PageSpeed Insights
API**, napravi API ključ ograničen na taj API i upiši ga:

```powershell
npx wrangler secret put PSI_KLJUC --config apps/dashboard/wrangler.jsonc
```

### B7. Google Ads konverzije (ručno)

**Kampanje** → **Google konverzije (CSV)** → u Google Adsu uvezi pod Goals → Conversions → Uploads. Naziv
konverzije mora biti `Uplata`.

---

## Ako nešto pođe po zlu

Vrati prethodnu verziju Workera (baza ostaje, stari kod radi s njom):

```powershell
npx wrangler rollback --config apps/dashboard/wrangler.jsonc
```

```powershell
npx wrangler rollback --config apps/izvrsitelj/wrangler.jsonc
```

```powershell
npx wrangler rollback --config apps/mcp/wrangler.jsonc
```

Oglase možeš u svakom trenutku zaustaviti u Meta Ads Manageru. Automatiku isključuješ na **Konekcije**.

## Što je namjerno izvan opsega

- Slanje poruka i spajanje izmjena stranice agenti ne mogu; to radiš ti. Kampanje agent može pokretati samo ako ti uključiš samostalni način, i nikad iznad budžeta koji si odredio.
- Agent za financije ne može micati novac.
- Objave i dalje odobravaš na stranici **Objave**, kao dosad.
