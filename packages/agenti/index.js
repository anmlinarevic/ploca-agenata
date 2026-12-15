// Definicije agenata za izvršitelj. Tekst uputa je u .md datotekama (Wrangler ih učitava kao tekst).
// `web`: što agent smije na webu (server alati Claude API-ja): true = pretraga i dohvat stranica,
//        'dohvat' = samo čitanje poznatih stranica, 'pretraga' = samo pretraga, false = ništa.
// Alate ploče određuje token agenta (zadano u scripts/preseti-alata.mjs; novi token: novi-token.mjs, postojeći: prava-agenata.mjs), ne ova datoteka.
// `model` i `effort`: koordinator razgovara s vlasnikom i raspoređuje posao (Opus); ostali rade na zadanom modelu
// izvršitelja (env.MODEL, Sonnet) da bi bili jeftiniji. Mijenja se varijablama MODEL_KOORDINATOR i EFFORT_KOORDINATOR.
import konkurencija from './konkurencija.md';
import koordinator from './koordinator.md';
import seo from './seo.md';
import ai from './ai.md';
import sadrzaj from './sadrzaj.md';
import lokalno from './lokalno.md';
import oglasi from './oglasi.md';
import analiticar from './analiticar.md';
import marketing from './marketing.md';
import web from './web.md';
import trendovi from './trendovi.md';
import upiti from './upiti.md';
import financije from './financije.md';
import materijal from './materijal.md';
import propisi from './propisi.md';
import zajednicko from './zajednicko.md';

/** Činjenice o obrtu i pravila za sve agente; izvršitelj ih stavlja između preambule i uputa agenta (vidi PREDLOZAK.md). */
export const ZAJEDNICKO = zajednicko;

export const AGENTI = {
  marketing: { naziv: 'Voditelj marketinga', prompt: marketing, web: false, maxKoraka: 30, model: 'claude-opus-5-5', effort: 'medium' },
  konkurencija: { naziv: 'Konkurencija', prompt: konkurencija, web: true, maxKoraka: 25 },
  seo: { naziv: 'SEO', prompt: seo, web: 'dohvat', maxKoraka: 25 },
  ai: { naziv: 'AI vidljivost', prompt: ai, web: true, maxKoraka: 25 },
  sadrzaj: { naziv: 'Sadržaj', prompt: sadrzaj, web: 'dohvat', maxKoraka: 20 },
  lokalno: { naziv: 'Lokalno i recenzije', prompt: lokalno, web: true, maxKoraka: 25 },
  oglasi: { naziv: 'Oglasi', prompt: oglasi, web: false, maxKoraka: 15 },
  analiticar: { naziv: 'Analitičar mreža', prompt: analiticar, web: false, maxKoraka: 15 },
  web: { naziv: 'Razvoj stranice', prompt: web, web: 'dohvat', maxKoraka: 30 },
  trendovi: { naziv: 'Trendovi', prompt: trendovi, web: true, maxKoraka: 20 },
  upiti: { naziv: 'Upiti', prompt: upiti, web: false, maxKoraka: 12, effort: 'low' },
  financije: { naziv: 'Financije', prompt: financije, web: false, maxKoraka: 15 },
  materijal: { naziv: 'Nabava', prompt: materijal, web: true, maxKoraka: 20 },
  propisi: { naziv: 'Propisi i obveze', prompt: propisi, web: true, maxKoraka: 20 },
  koordinator: { naziv: 'Koordinator', prompt: koordinator, web: false, maxKoraka: 15, model: 'claude-opus-5-5', effort: 'medium' },
};

/** Pregledi: redoslijed agenata (svaki sljedeći se pokreće kad prethodni uspije). Tjedno agent oglasi pregleda kampanje unutar budžeta. */
export const LANCI = {
  tjedni: ['konkurencija', 'analiticar', 'oglasi', 'marketing', 'koordinator'],
  mjesecni: ['konkurencija', 'seo', 'ai', 'sadrzaj', 'lokalno', 'trendovi', 'marketing', 'financije', 'propisi', 'koordinator'],
};
