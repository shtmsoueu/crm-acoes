// Health-check ponta a ponta: chama o WEB, que chama a API, que consulta o banco.
// Uso: WEB_URL=http://localhost:3000 node scripts/e2e-health.mjs
const web = process.env.WEB_URL ?? 'http://localhost:3000';

try {
  const res = await fetch(`${web}/api/health`, { signal: AbortSignal.timeout(10_000) });
  const corpo = await res.json();
  console.log(JSON.stringify(corpo, null, 2));
  const ok =
    res.status === 200 &&
    corpo.status === 'ok' &&
    corpo.api?.status === 'ok' &&
    corpo.api?.banco?.status === 'ok' &&
    corpo.api?.banco?.rlsAtivo === true;
  console.log(ok ? '\n[e2e] OK: web → api → banco (RLS ativo)' : `\n[e2e] FALHOU (HTTP ${res.status})`);
  process.exit(ok ? 0 : 1);
} catch (erro) {
  console.error(`[e2e] FALHOU: web inacessível em ${web} (${erro.message})`);
  process.exit(1);
}
