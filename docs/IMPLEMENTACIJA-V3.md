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

## Stanje 2026-12-15 (ovo vrijedi ispred gornje liste)

Gotovo: pozadina svih faza, agenti i prava, stranice (provjerene u pregledniku s probnim podacima), atribucija na webu (repo Tina-Obrt), testovi (npm run test:v3 i svi stari, uključujući integracijske), probna izgradnja, docs/UPUTE-V3.md.

Ostaje vlasniku: docs/UPUTE-V3.md (spajanje PR-ova, migracije, deploy, spajanja). Ništa nije isprobano sa stvarnim GitHub/Meta/GA4 servisima.
