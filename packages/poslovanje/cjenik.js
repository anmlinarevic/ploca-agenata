/* Jedan cjenik za web i Parru. Cijene mijenja samo vlasnik; web se mijenja pull requestom koji vlasnik spaja. */
const sada = () => new Date().toISOString();
const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;
const USLUGE = ['igraonica', 'sivanje', 'ostalo'];

export const pregledCjenika = async (env, tenant) => ({
  stavke: (await all(env, `SELECT id, usluga, naziv, jedinica, cijena, opis, red, aktivno, azurirano FROM cjenik WHERE tenant_id = ? ORDER BY usluga, red, naziv`, tenant)),
});

export async function spremiStavku(env, tenant, d) {
  const naziv = String(d.naziv || '').trim();
  if (naziv.length < 3 || naziv.length > 200) throw new Error('Naziv: 3 do 200 znakova');
  if (!USLUGE.includes(d.usluga)) throw new Error('usluga: igraonica, sivanje ili ostalo');
  const cijena = +d.cijena;
  if (!(cijena >= 0 && cijena < 100000)) throw new Error('Cijena mora biti broj od 0');
  const id = d.id || crypto.randomUUID().replaceAll('-', '').slice(0, 10);
  const stara = await env.DB.prepare(`SELECT naziv, cijena FROM cjenik WHERE tenant_id = ? AND id = ?`).bind(tenant, id).first();
  await env.DB.prepare(`INSERT INTO cjenik (tenant_id, id, usluga, naziv, jedinica, cijena, opis, red, aktivno, azurirano) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (tenant_id, id) DO UPDATE SET usluga = excluded.usluga, naziv = excluded.naziv, jedinica = excluded.jedinica, cijena = excluded.cijena,
      opis = excluded.opis, red = excluded.red, aktivno = excluded.aktivno, azurirano = excluded.azurirano`)
    .bind(tenant, id, d.usluga, naziv, String(d.jedinica || 'kom').slice(0, 20), Math.round(cijena * 100) / 100, d.opis ? String(d.opis).slice(0, 500) : null, Number.isInteger(+d.red) ? +d.red : 0, d.aktivno === false ? 0 : 1, sada()).run();
  return { id, prije: stara };
}

/** Uvoz iz javnih cjenika na webu (strojno čitljivi CSV; Pravilnik NN 132/2026). Ne briše ručne stavke. */
export async function uvezi(env, tenant, domena) {
  let n = 0;
  for (const [datoteka, usluga] of [['aktualni-usluge.csv', 'igraonica'], ['aktualni-roba.csv', 'sivanje']]) {
    const r = await fetch(`${(env.CJENIK_URL || `https://${domena}`).replace(/\/$/, '')}/cjenici/${datoteka}`);
    if (!r.ok) throw new Error(`Cjenik ${datoteka}: ${r.status}`);
    const retci = (await r.text()).replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
    const zaglavlje = retci[0].split(';');
    const iNaziv = zaglavlje.findIndex((h) => /^naziv/i.test(h)), iCijena = zaglavlje.findIndex((h) => /maloprodajna/i.test(h));
    if (iNaziv < 0 || iCijena < 0) throw new Error(`Cjenik ${datoteka}: neočekivani stupci`);
    for (const [i, redak] of retci.slice(1).entries()) {
      const p = redak.split(';');
      const naziv = (p[iNaziv] || '').trim(), cijena = parseFloat((p[iCijena] || '').replace(',', '.'));
      if (!naziv || !(cijena >= 0)) continue;
      const h = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${usluga}|${naziv}`));
      const id = [...new Uint8Array(h)].slice(0, 5).map((b) => b.toString(16).padStart(2, '0')).join('');
      await spremiStavku(env, tenant, { id, usluga, naziv, cijena, red: i });
      n++;
    }
  }
  return n;
}

/** Zadatak za agenta Razvoj stranice kad vlasnik zatraži objavu novih cijena. */
export async function zadatakObjave(env, tenant) {
  const { stavke } = await pregledCjenika(env, tenant);
  const aktivne = stavke.filter((s) => s.aktivno);
  if (!aktivne.length) throw new Error('Cjenik je prazan');
  const redci = aktivne.map((s) => `${s.usluga} | ${s.naziv} | ${s.cijena.toFixed(2)} € / ${s.jedinica}`).join('\n');
  return `Uskladi javni cjenik na webu s ovim cijenama (vlasnik ih je potvrdio). Pročitaj cjenik.html, _redirects i postojeće datoteke u cjenici/. ` +
    `Napravi: novi CSV u cjenici/ s istim stupcima i imenom po istom uzorku (novi redni broj, današnji datum i vrijeme), ažuriraj preusmjeravanja u _redirects i cijene u cjenik.html; ` +
    `ako se cijena spominje i na drugim stranicama, ispravi i njih. Sve u jednom pull requestu. Ne mijenjaj nazive usluga bez potrebe.\n\n${redci}`;
}

/** CSV s rasporedom stupaca Parrinog predloška za uvoz (Naziv, Šifra, KPD, Cijena, Mjerna jedinica, Popust, Opis). */
export function parraCsv(stavke) {
  const kpd = (s) => (s.usluga === 'igraonica' ? '77.22.09' : '13.92.29');
  const jed = (s) => (/km/i.test(s.jedinica) ? 'Kilometar (km) [KMT]' : /sat|^h$/i.test(s.jedinica) ? 'Sat (h) [HUR]' : s.usluga === 'igraonica' ? 'Usluga (usluga) [E48]' : 'Komad (kom) [H87]');
  const polje = (v) => { const t = String(v ?? '').replace(/^[=+\-@\t]/, "'$&"); return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  return ['Naziv stavke;Šifra stavke;KPD;Jedinična cijena;Mjerna jedinica;Zadani popust;Opis',
    ...stavke.filter((s) => s.aktivno).map((s) => [s.naziv, s.id.slice(0, 6), kpd(s), s.cijena.toFixed(2).replace('.', ','), jed(s), '', s.opis].map(polje).join(';'))].join('\r\n') + '\r\n';
}
