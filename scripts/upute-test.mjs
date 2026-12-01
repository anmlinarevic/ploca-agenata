// Upute agenata: svaki alat ploče koji upute spominju agent mora imati u presetu, a svaki agent mora imati svoje upute.
// Fraza po kojoj lažni Claude API prepoznaje agenta mora biti samo u njegovim uputama. Upotreba: node scripts/upute-test.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { PRESETI } from './preseti-alata.mjs';

const ok = (c, m) => { if (!c) { console.error('PAO:', m); process.exitCode = 1; } else console.log('ok  ', m); };
const DIR = 'packages/agenti';
const upute = Object.fromEntries(readdirSync(DIR).filter((f) => f.endsWith('.md') && !['zajednicko.md', 'PREDLOZAK.md'].includes(f))
  .map((f) => [f.replace(/\.md$/, ''), readFileSync(`${DIR}/${f}`, 'utf8')]));
const zajednicko = readFileSync(`${DIR}/zajednicko.md`, 'utf8');
const ALAT = /`((?:dohvati|spremi|dodaj|azuriraj|upisi|oznaci|zadaj|zatrazi|predlozi|izvezi)_\w+)`/g;

for (const [agent, tekst] of Object.entries(upute)) {
  const preset = PRESETI[agent];
  if (!preset) { ok(agent === 'oglasi' || agent === 'koordinator', `${agent}: nema preseta`); continue; }
  if (preset === '*') continue;
  const dopusteni = new Set(preset.split(','));
  const spomenuti = [...new Set([...tekst.matchAll(ALAT)].map((m) => m[1]))];
  const fali = spomenuti.filter((a) => !dopusteni.has(a));
  ok(!fali.length, `${agent}: upute spominju samo alate koje ima (${spomenuti.length})${fali.length ? `; fali: ${fali.join(', ')}` : ''}`);
}
for (const agent of Object.keys(PRESETI)) if (agent !== 'kreator') ok(agent in upute, `${agent}: ima upute`);

// Fraze iz scripts/fake-anthropic.mjs: svaka samo u uputama svog agenta i ne u zajednickom dijelu.
const lazni = readFileSync('scripts/fake-anthropic.mjs', 'utf8');
const fraze = [...lazni.matchAll(/\['(\w+)', '([^']+)'\]/g)].map((m) => [m[1], m[2]]);
for (const [agent, fraza] of fraze) {
  const gdje = Object.entries(upute).filter(([, t]) => t.includes(fraza)).map(([a]) => a);
  ok(gdje.length === 1 && gdje[0] === agent && !zajednicko.includes(fraza), `fraza „${fraza}” je samo u uputama agenta ${agent}`);
}
const redaka = (t) => t.trim().split('\n').length;
ok(redaka(zajednicko) <= 60, `zajednicko.md je kratak (${redaka(zajednicko)} redaka)`);
for (const a of ['seo', 'sadrzaj', 'analiticar']) ok(redaka(upute[a]) <= 90, `${a}: upute do 90 redaka (${redaka(upute[a])})`);
