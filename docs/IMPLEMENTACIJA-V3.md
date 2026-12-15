# Implementacija ploče v3 (grana claude/ploca-v3)

Specifikacija: prototip „Prijedlog nove ploče”. Pravila: agent šalje/objavljuje/troši tek nakon klika vlasnika;
ništa ne čeka agenta; leadovi bez osobnih podataka; repo je JAVAN (bez tajni i stvarnih podataka).

## Status
- [ ] Faza 1: navigacija po odjelima, razdoblja, Knjižnica „moje dijete”, Konekcije
- [ ] Faza 2: zadaci kreću odmah, Zakazano (0019), Propisi i obveze
- [ ] Faza 3: leadovi i atribucija (0020), javni POST /lead
- [ ] Faza 4: Instagram, Messenger, WhatsApp (webhook + slanje), ručni lead
- [ ] Faza 5: GitHub (landing i izmjene stranice kao PR), Web: GA4, PageSpeed, PR-ovi; Cjenik (0021)
- [ ] Faza 6: kampanje u Meti, CAPI (0022)
- [ ] Svi agenti: upute, izvršitelj, alati i prava
- [ ] Web stranica (repo Tina-Obrt): atribucija, ref u obrascu, privatnost
- [ ] Testovi, sigurnosni pregled
- [ ] docs/UPUTE-V3.md (korak po korak) i pull requestovi (bez spajanja i deploya)

## Odluke
- Gdje ide landing stranica odlučuje agent Voditelj marketinga (parametar `smjestaj` + razlog), ne vlasnik.
- Landing stranice se rade iz predloška (bez proizvoljnog JS-a), a izmjene postojećih stranica ne smiju dodati skripte.
- GitHub: fine-grained token samo za repo stranice; agent nema alat za spajanje, spaja samo vlasnik na ploči.
- Strop oglasa: lifetime_budget na skupu oglasa + provjera na ploči.

## Stanje 2026-12-15 (prekid zbog limita) — ovo vrijedi ispred gornje liste

Gotovo:
- Pozadina za svih šest faza, svi agenti i prava.
- Nove stranice: leadovi, kampanje, zakazano, propisi, cjenik, konekcije, izvjestaji; proširen web.html (prijedlozi, više stranica). Provjerena samo JS sintaksa, ne u pregledniku.
- Učvršćena provjera sadržaja stranice (github.js) i zaključavanje pokretanja kampanje (stupac `pokretanje_od` u 0022).
- Atribucija na webu: u repozitoriju Tina-Obrt, worktree `.claude/worktrees/piccoliniplay-design-analysis-081511`, NECOMMITANO (js/izvor.js, js/zajednicko.js, script.js, worker/upit.js, politika privatnosti, 12 HTML stranica). Ručno provjereno skriptom; za commit napraviti zasebnu granu i ne uključiti docs/marketing/ploca/.

Ostaje:
1. Testovi: leadovi, zakazano/obveze, webhook i slanje, github (lažni API preko GITHUB_API, uključiti zaobilaske: `<svg/onload=`, `</script foo>`, `formaction`), kampanje (lažni META_URL, dvostruko pokretanje); npm skripte.
2. Ažurirati scripts/izvrsitelj-test.mjs (POST /api/zadaci sad sam pokreće, pa /pokreni vraća 409; tjedni lanac ima 4 agenta, mjesečni 10).
3. Ponovno pokrenuti sve postojeće testove i `wrangler deploy --dry-run` za tri Workera; vizualna provjera stranica; pregled diffa.
4. docs/UPUTE-V3.md: upute vlasniku korak po korak (hrvatski, svaka PowerShell naredba u svom bloku).
5. Push i PR u ploca-agenata (repo je JAVAN: provjeriti diff) i zaseban PR u Tina-Obrt. Bez spajanja, deploya i migracija na produkciji.
6. Obrisati cron 7db83d7f kad je sve gotovo.
