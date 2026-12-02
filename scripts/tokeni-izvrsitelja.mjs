#!/usr/bin/env node
// Novi tokeni za sve agente izvršitelja (zadani alati iz preseti-alata.mjs): upis hasheva u bazu, provjera svakog tokena na
// produkcijskom MCP-u i tek onda secret AGENT_TOKENS. Tokeni se nigdje ne ispisuju i ne ostaju na disku. Ako ijedan token ne
// prođe provjeru (npr. pogrešan TOKEN_PEPPER), upisani redovi se brišu i secret se ne dira. Stari tokeni ostaju valjani.
// Upotreba (PowerShell, iz mape ploca-agenata):
//   $env:TOKEN_PEPPER = Read-Host "TOKEN_PEPPER"; node scripts/tokeni-izvrsitelja.mjs piccolini; Remove-Item Env:TOKEN_PEPPER
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execSync, spawnSync } from 'node:child_process';
import { PRESETI } from './preseti-alata.mjs';

const zakupac = process.argv[2];
const proba = process.argv.includes('--proba');   // izda i provjeri tokene, pa ih obriše; secret ne dira
const pepper = process.env.TOKEN_PEPPER ?? '';
const MCP = process.env.MCP_URL || 'https://ploca-mcp.anmlinarevic.workers.dev/mcp';
if (!zakupac || !pepper) { console.error('Upotreba: $env:TOKEN_PEPPER = Read-Host "TOKEN_PEPPER"; node scripts/tokeni-izvrsitelja.mjs <zakupac>'); process.exit(1); }

// Agenti koje izvršitelj pokreće (oglasi tek od Faze 3). Popis se čita iz packages/agenti/index.js (Node ne uvozi .md datoteke).
const agenti = [...readFileSync(new URL('../packages/agenti/index.js', import.meta.url), 'utf8').matchAll(/^\s+(\w+): \{ naziv:/gm)]
  .map((m) => m[1]).filter((a) => a !== 'oglasi');
// Zaštita: secret se zamjenjuje cijeli, pa nepotpun popis agenata nikad ne smije doći do njega.
if (agenti.length < 6 || !agenti.includes('koordinator')) {
  console.error(`Popis agenata iz packages/agenti/index.js nije potpun (${agenti.join(', ') || 'prazan'}). Ništa nije promijenjeno.`);
  process.exit(1);
}
const esc = (s) => String(s).replaceAll("'", "''");
const novi = agenti.map((agent) => {
  const token = 'pl_' + randomBytes(32).toString('base64url');
  return { agent, id: randomUUID(), token, hash: createHash('sha256').update(pepper + token).digest('hex'), alati: PRESETI[agent] };
});
const bez = novi.filter((n) => !n.alati);
if (bez.length) { console.error(`Nema preseta za: ${bez.map((n) => n.agent).join(', ')}`); process.exit(1); }

const d1 = (sql) => {
  const f = join(tmpdir(), `tokeni-${randomBytes(4).toString('hex')}.sql`);
  writeFileSync(f, sql);
  try { execSync(`npx wrangler d1 execute ploca --remote --config apps/mcp/wrangler.jsonc --file "${f}" --yes`, { stdio: 'pipe' }); }
  finally { unlinkSync(f); }
};
d1(novi.map((n) => `INSERT INTO agent_tokeni (id, tenant_id, hash, agent, dopusteni_alati) VALUES ('${n.id}', '${esc(zakupac)}', '${n.hash}', '${esc(n.agent)}', '${esc(n.alati)}');`).join('\n'));

let dobro = true;
for (const n of novi) {
  const r = await fetch(MCP, { method: 'POST', headers: { authorization: `Bearer ${n.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) });
  const broj = r.status === 200 ? (await r.json()).result.tools.length : 0;
  const ocekivano = n.alati === '*' ? null : n.alati.split(',').length;
  const ok = r.status === 200 && (ocekivano == null ? broj > 0 : broj === ocekivano);
  console.log(`${ok ? 'ok ' : 'PAO'} ${n.agent}: ${r.status === 200 ? `${broj} alata` : `MCP ${r.status}`}`);
  dobro &&= ok;
}
if (!dobro) {
  d1(novi.map((n) => `DELETE FROM agent_tokeni WHERE id = '${n.id}';`).join('\n'));
  console.error('Tokeni ne prolaze provjeru (najčešće pogrešan TOKEN_PEPPER). Upisani redovi su obrisani, AGENT_TOKENS nije mijenjan.');
  process.exit(1);
}
if (proba) {
  d1(novi.map((n) => `DELETE FROM agent_tokeni WHERE id = '${n.id}';`).join('\n'));
  console.log('Proba: tokeni prolaze provjeru i obrisani su; AGENT_TOKENS nije mijenjan.');
  process.exit(0);
}
const mapa = Object.fromEntries(novi.map((n) => [n.agent, n.token]));
if (Object.keys(mapa).length !== agenti.length || !mapa.koordinator) { console.error('Interna greška: nepotpuna mapa tokena. AGENT_TOKENS nije mijenjan.'); process.exit(1); }
// Secret ide kroz novu verziju izvršitelja (`versions secret put` radi i kad deployana verzija nije najnovija, npr. nakon
// rollbacka), a onda se deploya točno ta verzija. Kod izvršitelja se ne mijenja: nova verzija nosi kod najnovije verzije.
const KONF = '--config apps/izvrsitelj/wrangler.jsonc';
const wr = (args, input) => spawnSync(`npx wrangler ${args} ${KONF}`, { input, shell: true, encoding: 'utf8' });
const najnovija = () => {
  const r = wr('versions list --json');
  try { return JSON.parse(r.stdout).sort((a, b) => a.number - b.number).at(-1)?.id ?? null; } catch { return null; }
};
const ponisti = (poruka, izlaz) => {
  d1(novi.map((n) => `DELETE FROM agent_tokeni WHERE id = '${n.id}';`).join('\n'));
  console.error(`${poruka}${izlaz ? `\n${String(izlaz).slice(-400)}` : ''}\nUpisani tokeni su obrisani; AGENT_TOKENS nije mijenjan.`);
  process.exit(1);
};
const prije = najnovija();
if (!prije) ponisti('Ne mogu pročitati verzije izvršitelja (wrangler versions list).');
const s = wr('versions secret put AGENT_TOKENS --message "Novi tokeni agenata"', JSON.stringify({ [zakupac]: mapa }));
if (s.status !== 0) ponisti('Secret AGENT_TOKENS nije postavljen:', s.stderr || s.stdout);
const nova = najnovija();
if (!nova || nova === prije) ponisti('Wrangler nije napravio novu verziju sa secretom.', s.stderr || s.stdout);
const dep = wr(`versions deploy ${nova}@100% --message "Novi tokeni agenata" --yes`);
if (dep.status !== 0) {
  // Tokeni su ispravni i spremljeni u verziji; samo deploy nije prošao, pa redove ne brišemo.
  console.error(`Verzija ${nova} s novim tokenima postoji, ali deploy nije prošao. Pokreni: npx wrangler versions deploy ${nova}@100% ${KONF}\n${(dep.stderr || dep.stdout || '').slice(-400)}`);
  process.exit(1);
}
console.log(`AGENT_TOKENS postavljen za ${agenti.length} agenata (${agenti.join(', ')}); deployana verzija izvršitelja ${nova}.`);
