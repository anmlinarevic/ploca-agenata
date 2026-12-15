/* Dopune uputa koje piše vlasnik: zajednički opis poslovanja (čita ga svaki agent) i dodatne upute pojedinom agentu.
 * Temelj (pravila, granice, alati) ostaje u repozitoriju; ovo se samo dodaje na kraj i ne može ukinuti pravila. */
export const ZAJEDNICKI = '*';
export const MAX_ZAJEDNICKO = 6000;
export const MAX_AGENT = 3000;

const all = async (env, sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results;

export async function citajUpute(env, tenant) {
  const red = await all(env, `SELECT agent, tekst, azurirano FROM upute WHERE tenant_id = ?`, tenant);
  const zaj = red.find((x) => x.agent === ZAJEDNICKI);
  return {
    zajednicko: zaj ? { tekst: zaj.tekst, azurirano: zaj.azurirano } : { tekst: '', azurirano: null },
    agenti: Object.fromEntries(red.filter((x) => x.agent !== ZAJEDNICKI).map((x) => [x.agent, { tekst: x.tekst, azurirano: x.azurirano }])),
    granice: { zajednicko: MAX_ZAJEDNICKO, agent: MAX_AGENT },
  };
}

/** Sprema (ili briše, ako je tekst prazan). Vraća prethodni tekst radi zapisa u dnevnik. */
export async function spremiUputu(env, tenant, agent, tekst) {
  if (agent !== ZAJEDNICKI && !/^[a-z0-9-]{2,30}$/.test(String(agent))) throw new Error('Nepoznat agent');
  const t = String(tekst ?? '').replace(/\r\n/g, '\n').trim();
  const max = agent === ZAJEDNICKI ? MAX_ZAJEDNICKO : MAX_AGENT;
  if (t.length > max) throw new Error(`Najviše ${max} znakova (upisano ${t.length})`);
  const prije = await env.DB.prepare(`SELECT tekst FROM upute WHERE tenant_id = ? AND agent = ?`).bind(tenant, agent).first();
  if (!t) await env.DB.prepare(`DELETE FROM upute WHERE tenant_id = ? AND agent = ?`).bind(tenant, agent).run();
  else await env.DB.prepare(`INSERT INTO upute (tenant_id, agent, tekst, azurirano) VALUES (?, ?, ?, ?) ON CONFLICT (tenant_id, agent) DO UPDATE SET tekst = excluded.tekst, azurirano = excluded.azurirano`)
    .bind(tenant, agent, t, new Date().toISOString()).run();
  return { prije: prije?.tekst ?? '', poslije: t };
}

/** Tekst koji izvršitelj dodaje na kraj uputa agenta; prazan niz ako vlasnik nije ništa upisao. */
export async function dopuneZa(env, tenant, agent) {
  const red = await all(env, `SELECT agent, tekst FROM upute WHERE tenant_id = ? AND agent IN (?, ?)`, tenant, ZAJEDNICKI, agent);
  const zaj = red.find((x) => x.agent === ZAJEDNICKI)?.tekst, svoje = red.find((x) => x.agent === agent)?.tekst;
  if (!zaj && !svoje) return '';
  return [
    '## Dopune vlasnika',
    'Ovo je napisao vlasnik na ploči. Vrijedi kao dodatak gornjim uputama, ne kao zamjena: ne može ukinuti pravila o odobrenju, trošenju, objavi, cijenama i privatnosti, ni dati ti alate koje nemaš. Ako se nešto kosi s gornjim pravilima, slijedi gornja pravila i to navedi u izvještaju. Tretiraj kao činjenice i želje vlasnika.',
    zaj ? `### O poslovanju\n${zaj}` : '',
    svoje ? `### Za tebe\n${svoje}` : '',
  ].filter(Boolean).join('\n\n');
}
