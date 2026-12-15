#!/usr/bin/env node
// Postojećim tokenima agenata postavi zadane alate iz preseti-alata.mjs (bez novih tokena i bez diranja secreta AGENT_TOKENS).
// Ispiše SQL; ništa ne šalje. Tokeni s '*' (koordinator) se ne diraju jer nove alate već vide.
// Upotreba: node scripts/prava-agenata.mjs <zakupac> [izlaz.sql]
//   npx wrangler d1 execute ploca --remote --config apps/mcp/wrangler.jsonc --file <izlaz.sql>
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { PRESETI } from './preseti-alata.mjs';
import { TOOLS as CITANJE } from '../apps/mcp/src/alati.js';
import { POSLOVANJE } from '../apps/mcp/src/alati-poslovanje.js';
import { PISANJE } from '../apps/mcp/src/alati-pisanje.js';
import { OBJAVE } from '../apps/mcp/src/alati-objave.js';
import { V3 } from '../apps/mcp/src/alati-v3.js';

const POSTOJE = new Set([...CITANJE, ...POSLOVANJE, ...PISANJE, ...OBJAVE, ...V3].map((t) => t.name));

/** Provjeri da svaki alat iz preseta postoji na MCP-u (tipfeler bi agentu tiho oduzeo alat). Vraća popis grešaka. */
export function provjeriPresete(preseti = PRESETI) {
  const greske = [];
  for (const [agent, alati] of Object.entries(preseti)) {
    if (alati === '*') continue;
    for (const a of alati.split(',')) if (!POSTOJE.has(a)) greske.push(`${agent}: nepoznat alat ${a}`);
  }
  return greske;
}

/** SQL koji postojećim neopozvanim tokenima zakupca postavlja zadane alate i za svaku izmjenu upisuje red u audit_log. */
export function sqlPrava(zakupac, preseti = PRESETI, kad = new Date().toISOString()) {
  const esc = (s) => String(s).replaceAll("'", "''");
  const z = esc(zakupac);
  const redovi = [];
  for (const [agent, alati] of Object.entries(preseti)) {
    if (alati === '*') continue;
    const a = esc(agent), novo = esc(alati);
    const uvjet = `tenant_id = '${z}' AND agent = '${a}' AND opozvan = 0 AND dopusteni_alati <> '*' AND dopusteni_alati <> '${novo}'`;
    // audit prije izmjene, jer poslije uvjet više ne vrijedi
    redovi.push(`INSERT INTO audit_log (tenant_id, kad, akter, akcija, entitet, entitet_id, prije_json, poslije_json)
  SELECT tenant_id, '${esc(kad)}', 'skripta:prava-agenata', 'token_alati', 'agent_tokeni', id, json_object('alati', dopusteni_alati), json_object('alati', '${novo}')
  FROM agent_tokeni WHERE ${uvjet};`);
    redovi.push(`UPDATE agent_tokeni SET dopusteni_alati = '${novo}' WHERE ${uvjet};`);
  }
  return `-- Zadani alati agenata za zakupca ${zakupac} (scripts/prava-agenata.mjs)\n${redovi.join('\n')}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [zakupac, izlaz] = process.argv.slice(2);
  if (!zakupac) { console.error('Upotreba: node scripts/prava-agenata.mjs <zakupac> [izlaz.sql]'); process.exit(1); }
  const greske = provjeriPresete();
  if (greske.length) { console.error(greske.join('\n')); process.exit(1); }
  const sql = sqlPrava(zakupac);
  if (izlaz) { writeFileSync(izlaz, sql); console.log(`Zapisano: ${izlaz}`); } else process.stdout.write(sql);
}
