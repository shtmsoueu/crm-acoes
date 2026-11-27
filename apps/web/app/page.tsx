import type { StatusSaude } from '@crm/contracts';
import Link from 'next/link';
import { obterSaude } from '@/lib/saude';

export const dynamic = 'force-dynamic';

const ROTULO: Record<StatusSaude, string> = { ok: 'OK', degradado: 'Atenção', fora: 'Barrado' };
const SELO: Record<StatusSaude, string> = { ok: 'crm-selo--ok', degradado: 'crm-selo--atencao', fora: 'crm-selo--barrado' };

function Indicador({ titulo, status, detalhe }: { titulo: string; status: StatusSaude; detalhe: string }) {
  return (
    <div className="crm-card">
      <span className="crm-rotulo">{titulo}</span>
      {/* Cor nunca é o único sinal (DV-10): selo sempre com rótulo escrito. */}
      <span className={`crm-selo ${SELO[status]} w-fit`}>{ROTULO[status]}</span>
      <span className="crm-nota">{detalhe}</span>
    </div>
  );
}

export default async function Inicio() {
  const saude = await obterSaude();
  const banco = saude.api?.banco;

  return (
    <>
      <header className="crm-barra-topo">
        <strong className="text-destaque">CRM de Ações</strong>
        <nav className="flex items-center gap-4" aria-label="Acesso">
          <Link className="crm-link" href="/entrar">
            Entrar
          </Link>
          <Link className="crm-btn" href="/cadastro">
            Criar conta
          </Link>
        </nav>
      </header>
      <main className="crm-pagina">
        <div>
          <p className="crm-sobrelinha">Diagnóstico</p>
          <h1 className="crm-titulo">
            Saúde do <b>sistema</b>
          </h1>
        </div>
        <section className="crm-secao" aria-labelledby="titulo-saude">
          <h2 id="titulo-saude" className="crm-h2">
            Web → API → Banco
          </h2>
          <div className="crm-grade-indicadores">
            <Indicador titulo="Web" status="ok" detalhe="Next.js respondendo" />
            <Indicador
              titulo="API"
              status={saude.api ? saude.api.status : 'fora'}
              detalhe={saude.api ? `versão ${saude.api.versao}` : (saude.erro ?? 'sem resposta')}
            />
            <Indicador
              titulo="Banco"
              status={banco?.status ?? 'fora'}
              detalhe={banco?.latenciaMs != null ? `${banco.latenciaMs.toLocaleString('pt-BR')} ms` : 'sem resposta'}
            />
            <Indicador
              titulo="Isolamento (RLS)"
              status={banco?.rlsAtivo ? 'ok' : banco ? 'degradado' : 'fora'}
              detalhe={banco?.rlsAtivo ? 'ativo e forçado nas tabelas' : 'não confirmado'}
            />
          </div>
          <p className="crm-nota">
            Verificado em {new Date(saude.api?.horario ?? Date.now()).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.
          </p>
        </section>
      </main>
    </>
  );
}
