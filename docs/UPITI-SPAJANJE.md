# Upiti na ploči: spajanje Gmaila

Stranica **Upiti** prikazuje upite iz Gmaila obrta (tko čeka odgovor ili uplatu, prijedlog podsjetnika) i
šalje poruku samo kad netko klikne „Pošalji”. Sve radi u oblaku: Google skripta i Cloudflare. Bez AI troška.

Na ploču idu samo niti s obrascem s weba, niti u kojima smo poslali prilog `Ponuda_…` i niti s Gmail
oznakom `ploca-upit` (za izravni mail kupca kojem ponuda još nije poslana). Prilozi se ne prenose, samo nazivi.

## 1. Ploča

```powershell
npx wrangler d1 migrations apply ploca --remote --config apps/mcp/wrangler.jsonc
```

```powershell
npx wrangler secret put UPITI_KLJUC --config apps/mcp/wrangler.jsonc
```

Kao vrijednost upiši dugačak nasumičan niz (npr. iz upravitelja lozinki) i spremi ga za korak 2.

```powershell
npx wrangler deploy --config apps/mcp/wrangler.jsonc
```

```powershell
npx wrangler deploy --config apps/dashboard/wrangler.jsonc
```

## 2. Google skripta (u Gmailu piccoliniplay@gmail.com)

1. script.google.com → novi projekt → zalijepi `scripts/apps-script/upiti.gs`.
   Može i u postojeći projekt za izvode, kao druga datoteka.
2. Lijevo **Services** → dodaj **Gmail API**.
3. **Project Settings → Script properties**: `PLOCA_URL` (adresa MCP Workera, bez `/upiti`) i `UPITI_KLJUC`.
4. Pokreni `proba` i odobri pristup. Ispisuje koliko bi niti išlo na ploču i ništa ne šalje.
5. Pokreni `postavi`: uveze zadnjih godinu dana i dalje radi svakih 10 minuta.

## Novi korisnik ploče

Korisniku Claude ne treba. Dodaje se e-mail u Cloudflare Access pravilo aplikacije „ploca” i red u bazi:

```powershell
node scripts/novi-korisnik.mjs osoba@primjer.hr vlasnik piccolini
```

Ispisani SQL pokreni s `npx wrangler d1 execute ploca --remote --config apps/mcp/wrangler.jsonc --command "..."`.
Svaki korisnik ploče vidi sve na ploči, pa i financije.

## Pravila

- Jedan podsjetnik po ponudi, nakon više od 3 dana bez odgovora, ne nakon termina.
- Ako u niti stigne nova poruka prije slanja, skripta ne šalje i ploča to javi.
- Poruka koju je skripta preuzela, a nije potvrdila, ne šalje se ponovno: provjeri poslanu poštu.
- Upiti se brišu dvije godine nakon zadnje poruke (samo s ploče; Gmail se briše ručno).
- „Obriši podatke” uklanja upit s ploče na zahtjev kupca i nit se više ne uvozi.
