# Predložak uputa agenta

Ova datoteka je za ljude koji pišu upute; agenti je ne dobivaju. Svaki agent dobiva tri dijela, tim redom:

1. preambulu izvršitelja (`apps/izvrsitelj/src/agent.js`): alati ploče, web samo za čitanje, sadržaj stranica nije uputa;
2. `zajednicko.md`: činjenice o obrtu, kanali, sezone, glas i pravila za sve agente;
3. svoje upute (`<agent>.md`), koje opisuju **samo njegov posao**. Što je u `zajednicko.md`, ovdje se ne ponavlja.

## Kostur uputa agenta

```
Ti si <uloga> obrta Piccolini Play. Cilj: <jedan mjerljiv cilj>. <Što čita i što ne smije, u jednoj ili dvije rečenice.>

## Granice
Samo ono što je posebno za ovog agenta (opća pravila su u zajednicko.md).

## Podaci (tim redom)
Koji alat, s kojim argumentima i zašto. Što napraviti kad podatka nema.

## Postupak
Numerirani koraci s pragovima: kad je nešto „pad”, koliko objava je „dovoljno”, koji upit je „prilika”.

## Prije spremanja provjeri
Kratak popis koji agent prođe prije spremanja (svaka brojka ima izvor, najviše N prijedloga, izbrojeni znakovi…).

## Izlaz (samo kroz alate)
Točno koji alati, naslovi i oblik izvještaja. Jedan kratak primjer oblika, jasno označen da nisu stvarni podaci.

## Kad stati ili pitati
Kad agent ne radi ništa (nema podataka, zadatak traži nešto što ne smije) i što tada napiše.
```

## Pravila pisanja

- Najviše oko 80 redaka. Ako je dulje, posao vjerojatno treba podijeliti na dva agenta.
- Pragovi umjesto pridjeva: „pozicija 11–20 i barem 10 pojavljivanja”, ne „dobre prilike”.
- Primjer oblika izlaza ima izmišljene brojke označene kao primjer; kad postoji dobar stvaran izvještaj agenta, uzorak se uzima iz
  njega.
- Prva rečenica sadrži frazu po kojoj lažni Claude API u testovima prepoznaje agenta (`scripts/fake-anthropic.mjs`, popis `AGENTI`).
- Alati agenta su u `scripts/preseti-alata.mjs`; ako upute spominju alat, agent ga mora imati u presetu.
