'use client';
// Passo 4 do assistente (item 27): depois de salvar, tudo acontece aqui, em sequência e com progresso:
// retrato do público → conferência (resumo + exceções) → arquivo → ficha de disparo.
// Se algo barra, o motivo aparece em linguagem simples com o botão para o passo que resolve.
import type { JobPublico, PendenciaAcao } from '@crm/contracts';
import { CircleCheck, Circle, LoaderCircle, Printer, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArquivosExportacao, FichaConteudo } from '@/app/_ui/acao/ficha';
import { Qualidade } from '@/app/_ui/acao/qualidade';
import { Erro, Sucesso } from '@/app/_ui/estados';
import { ProgressoJob } from '@/app/_ui/job';
import { usePode } from '@/app/_ui/sessao';
import type { DetalheAcao, DetalheExportacao, QualidadeLote } from '@/lib/acoes';
import { api } from '@/lib/api';
import { acompanharJob } from '@/lib/jobs';
import {
  destinosUnicos,
  emLinguagemSimples,
  ESPERA,
  ETAPAS_PREPARO,
  estadosAte,
  pendenciasDa,
  type EstadoEtapa,
  type EtapaPreparo,
  type PassoAssistente,
} from '@/lib/preparo';

interface Barrado {
  etapa: EtapaPreparo;
  pendencias: PendenciaAcao[];
  /** Motivo que não veio como pendência (job que falhou, permissão). */
  texto?: string;
}

const ICONE: Record<EstadoEtapa, typeof Circle> = {
  espera: Circle,
  rodando: LoaderCircle,
  ok: CircleCheck,
  barrou: TriangleAlert,
};
const SELO: Record<EstadoEtapa, string> = {
  espera: 'crm-selo',
  rodando: 'crm-selo',
  ok: 'crm-selo crm-selo--ok',
  barrou: 'crm-selo crm-selo--barrado',
};
const ROTULO_ESTADO: Record<EstadoEtapa, string> = {
  espera: 'Aguardando',
  rodando: 'Em andamento',
  ok: 'Pronto',
  barrou: 'Parou aqui',
};

export function PrepararArquivo({
  acaoId,
  kitId,
  aoCorrigir,
}: {
  acaoId: string;
  kitId: string;
  aoCorrigir: (passo: PassoAssistente) => void;
}) {
  const podeExportar = usePode('exportar');
  const [estados, setEstados] = useState<Record<EtapaPreparo, EstadoEtapa>>(ESPERA);
  const [job, setJob] = useState<JobPublico | null>(null);
  const [qualidade, setQualidade] = useState<QualidadeLote | null>(null);
  const [exportacao, setExportacao] = useState<DetalheExportacao | null>(null);
  const [barrado, setBarrado] = useState<Barrado | null>(null);
  const [erro, setErro] = useState<unknown>(null);
  const [rodando, setRodando] = useState(false);
  const vivo = useRef(true);
  const etapa = useRef<EtapaPreparo>('retrato');

  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);

  const executar = useCallback(async () => {
    const ir = (e: EtapaPreparo) => {
      etapa.current = e;
      setJob(null);
      setEstados(estadosAte(e, 'rodando'));
    };
    const barrar = (b: Barrado) => {
      setBarrado(b);
      setEstados(estadosAte(b.etapa, 'barrou'));
    };
    const acompanhar = async (pedido: Promise<JobPublico>) =>
      acompanharJob(await pedido, (j) => setJob(j), () => vivo.current);
    const post = (caminho: string, corpo: unknown = {}) =>
      api<JobPublico>(caminho, { metodo: 'POST', corpo });

    setRodando(true);
    setBarrado(null);
    setErro(null);
    setQualidade(null);
    setExportacao(null);
    try {
      // 1. Retrato do público (só se a ação ainda não tem um: trocar o segmento descarta o anterior).
      ir('retrato');
      let acao = await api<DetalheAcao>(`/acoes/${acaoId}`);
      if (!acao.snapshot) {
        const j = await acompanhar(post(`/acoes/${acaoId}/snapshot`, { parametros: {} }));
        if (!vivo.current) return;
        if (j.status === 'falhou')
          return barrar({ etapa: 'retrato', pendencias: [], texto: j.erro ?? 'Não foi possível fazer o retrato do público.' });
        acao = await api<DetalheAcao>(`/acoes/${acaoId}`);
      }
      if (!acao.snapshot || acao.snapshot.total === 0)
        return barrar({
          etapa: 'retrato',
          pendencias: [
            { mensagem: 'O segmento não trouxe nenhum cliente. Escolha outro segmento.', onde: 'publico', etapa: 'qualidade' },
          ],
        });

      // 2. Conferência da qualidade: resumo, exceções e amostra.
      ir('qualidade');
      const pq = pendenciasDa(acao.pendencias, 'qualidade');
      if (pq.length) return barrar({ etapa: 'qualidade', pendencias: pq });
      const jq = await acompanhar(post(`/acoes/${acaoId}/qualidade`));
      if (!vivo.current) return;
      if (jq.status === 'falhou')
        return barrar({ etapa: 'qualidade', pendencias: [], texto: jq.erro ?? 'A conferência não terminou.' });
      const q = jq.resultado as QualidadeLote;
      setQualidade(q);
      if (q.linhas === 0)
        return barrar({
          etapa: 'qualidade',
          pendencias: [
            {
              mensagem: 'Nenhum contato passou na conferência. Veja os motivos na tabela abaixo.',
              onde: 'publico',
              etapa: 'qualidade',
            },
          ],
        });

      // 3. Arquivo do Kolmeya (um por texto).
      ir('arquivo');
      const pe = pendenciasDa(acao.pendencias, 'arquivo');
      if (pe.length) return barrar({ etapa: 'arquivo', pendencias: pe });
      if (!podeExportar)
        return barrar({
          etapa: 'arquivo',
          pendencias: [],
          texto: 'A ação está salva e conferida. Uma pessoa com permissão de exportar precisa gerar o arquivo.',
        });
      const je = await acompanhar(post(`/acoes/${acaoId}/exportacoes`));
      if (!vivo.current) return;
      if (je.status === 'falhou')
        return barrar({ etapa: 'arquivo', pendencias: [], texto: je.erro ?? 'O arquivo não foi gerado.' });
      const { exportacaoId } = je.resultado as { exportacaoId: string };

      // 4. Ficha de disparo, aberta aqui mesmo.
      ir('ficha');
      const d = await api<DetalheExportacao>(`/exportacoes/${exportacaoId}`);
      if (!vivo.current) return;
      setExportacao(d);
      setEstados({ retrato: 'ok', qualidade: 'ok', arquivo: 'ok', ficha: 'ok' });
    } catch (e) {
      if (!vivo.current) return;
      setErro(e);
      setEstados(estadosAte(etapa.current, 'barrou'));
    } finally {
      if (vivo.current) {
        setRodando(false);
        setJob(null);
      }
    }
  }, [acaoId, podeExportar]);

  // Começa sozinho ao abrir (uma vez por montagem, mesmo no modo estrito do React).
  const iniciado = useRef(false);
  useEffect(() => {
    if (iniciado.current) return;
    iniciado.current = true;
    void executar();
  }, [executar]);

  const destinos = barrado ? destinosUnicos(barrado.pendencias, kitId) : [];

  return (
    <div className="grid gap-4">
      <ol className="grid gap-2" aria-label="Preparo do arquivo" aria-live="polite">
        {ETAPAS_PREPARO.map((e, i) => {
          const Icone = ICONE[estados[e.id]];
          return (
            <li key={e.id} className="flex flex-wrap items-center gap-2">
              <span className={SELO[estados[e.id]]}>
                <span className="crm-icone-texto">
                  <Icone
                    aria-hidden="true"
                    size={16}
                    strokeWidth={1.75}
                    className={estados[e.id] === 'rodando' ? 'animate-spin motion-reduce:animate-none' : undefined}
                  />
                  {ROTULO_ESTADO[estados[e.id]]}
                </span>
              </span>
              <strong>
                {i + 1}. {e.titulo}
              </strong>
              <span className="crm-nota">{e.explicacao}</span>
            </li>
          );
        })}
      </ol>

      {job && <ProgressoJob job={job} />}

      {barrado && (
        <div className="crm-alerta crm-alerta--barrado" role="alert">
          <strong>Parou em “{ETAPAS_PREPARO.find((e) => e.id === barrado.etapa)!.titulo}”. O que falta:</strong>
          <ul className="crm-lista">
            {barrado.texto && <li>{emLinguagemSimples(barrado.texto)}</li>}
            {barrado.pendencias.map((p) => (
              <li key={p.mensagem}>{emLinguagemSimples(p.mensagem)}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {destinos.map((d) =>
              d.tipo === 'passo' ? (
                <button
                  key={d.rotulo}
                  type="button"
                  className="crm-btn crm-btn--sec crm-btn--sem-seta"
                  onClick={() => aoCorrigir(d.passo)}
                >
                  {d.rotulo}
                </button>
              ) : (
                <Link key={d.href} className="crm-btn crm-btn--sec" href={d.href} target="_blank" rel="noopener">
                  {d.rotulo} (nova aba)
                </Link>
              ),
            )}
            <button type="button" className="crm-btn crm-btn--sec crm-btn--sem-seta" onClick={() => void executar()}>
              Tentar de novo
            </button>
          </div>
          {destinos.some((d) => d.tipo === 'link') && (
            <span className="crm-nota">Depois de ajustar na outra aba, volte aqui e clique em “Tentar de novo”.</span>
          )}
        </div>
      )}
      {erro != null && <Erro erro={erro} tentarDeNovo={rodando ? undefined : () => void executar()} />}

      {qualidade && (
        <section className="grid gap-3" aria-labelledby="preparo-qualidade">
          <h3 id="preparo-qualidade" className="crm-h3">
            Resultado da conferência
          </h3>
          <Qualidade q={qualidade} />
        </section>
      )}

      {exportacao && (
        <section className="grid gap-4" aria-labelledby="preparo-arquivo">
          <Sucesso>
            <span className="crm-icone-texto">
              <CircleCheck aria-hidden="true" size={16} strokeWidth={1.75} /> Arquivo pronto. Baixe e siga a ficha
              para subir no Kolmeya. Cada link de download vale 15 minutos, uma vez.
            </span>
          </Sucesso>
          <h3 id="preparo-arquivo" className="crm-h3">
            Arquivos
          </h3>
          <ArquivosExportacao d={exportacao} />
          {exportacao.ficha ? (
            <div className="grid gap-4">
              <div className="flex flex-wrap gap-2">
                <Link
                  className="crm-btn crm-btn--sec"
                  href={`/acoes/${acaoId}/ficha?exportacao=${exportacao.id}`}
                  target="_blank"
                  rel="noopener"
                >
                  <span className="crm-icone-texto">
                    <Printer aria-hidden="true" size={16} strokeWidth={1.75} /> Abrir a ficha para salvar em PDF (nova aba)
                  </span>
                </Link>
              </div>
              <FichaConteudo d={exportacao} />
            </div>
          ) : (
            <p className="crm-nota">Este formato não é do Kolmeya, por isso não tem ficha de disparo.</p>
          )}
        </section>
      )}

      {!rodando && (
        <p>
          <Link className="crm-link" href={`/acoes/${acaoId}`}>
            Ir para a ação
          </Link>{' '}
          <span className="crm-nota">(painel de resultados e retorno do Kolmeya)</span>
        </p>
      )}
    </div>
  );
}
