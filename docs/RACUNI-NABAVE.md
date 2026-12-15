# Računi dobavljača na skladište

Račun za tkaninu, špagu ili ambalažu možeš dati ploči na dva načina. U oba ploča samo **predloži** ulaze na skladište, a stanje se mijenja tek kad ti potvrdiš na Proizvodnji. Razlog: pogrešno pročitana količina bi tiho pokvarila stanje.

## 1. Učitavanje na ploči (radi odmah nakon puštanja u rad)

Proizvodnja → **Upiši na skladište** → **Učitaj račun**. PDF do oko 2 MB ili slika (fotografija s mobitela se sama smanji). Račun se pročita (oko 1 do 3 centa), a iznad se pojavi kartica „Računi dobavljača čekaju potvrdu”: za svaku stavku vidiš što piše na računu, predloženi artikl i količinu. Ispravi što treba, označi stavke i klikni **Upiši na skladište**.

- Tkanina kupljena u metrima preračuna se u m² (metri × širina; ako širina nije na računu, pretpostavlja se 150 cm i to piše uz stavku).
- Stavka bez prepoznatog artikla ostaje neoznačena: odaberi artikl ili je preskoči.
- Isti račun se ne učitava dvaput.
- Dobavljač s računa upiše se u „Naručeno od” za artikle kojima je to polje prazno.
- Datoteka se ne sprema, samo prepisane stavke.

## 2. Računi iz maila (jednom podesiš)

Google skripta u Gmailu u koji stižu računi dobavljača svaki dan u 8:00 nađe nove mailove s PDF-om ili slikom i riječju „račun”, „invoice” ili sličnom u zadnjih 14 dana, te privitke pošalje ploči. Što nije račun (reklama, izvod, potpis), ploča odbaci. Prijedlozi se pojave na Proizvodnji, kao i učitani. Najviše 12 mailova na dan.

1. Otvori https://script.google.com u računu čiji Gmail prima račune dobavljača → **Novi projekt**.
2. Zalijepi sadržaj datoteke `scripts/apps-script/racuni.gs`.
3. **Postavke projekta → Svojstva skripte**: `PLOCA_URL` (ista adresa kao za izvode, bez `/racun`) i `IZVOD_KLJUC` (isti ključ kao za izvode).
4. Neobavezno: u `POSILJATELJI` upiši adrese dobavljača da skripta ne gleda ostalu poštu.
5. Pokreni `proba` (odobri pristup Gmailu). Ispiše što je ploča pročitala i na Proizvodnji se pojavi prijedlog.
6. Pokreni `postavi` jednom: uključuje dnevno pokretanje.

Preduvjet: izvršitelj mora imati secret `IZVOD_KLJUC` i varijablu `IZVOD_ZAKUPAC` (već postoje zbog izvoda).
