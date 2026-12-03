'use client';
// Operação › Retornos: o único lugar onde o relatório do Kolmeya entra (item 28 e Etapa 1). A ação sai do CODACAO
// (A0142_…) do nome do arquivo ou da coluna "job". Sem isso, a pessoa escolhe a ação.
import { ROTULO_EVENTO_RETORNO, type EventoRetorno, type JobPublico } from '@crm/contracts';
import { FileUp } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';
import { BotaoBaixar } from '@/app/_ui/acao/ficha';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Botao, Entrada, Selecao } from '@/app/_ui/campos';
import { Erro, Estados, useCarga, Vazio } from '@/app/_ui/estados';
import { ProgressoJob } from '@/app/_ui/job';
import { usePode } from '@/app/_ui/sessao';
import type { ItemRetorno, ResumoRetorno } from '@/lib/acoes';
import { api, ErroHttp } from '@/lib/api';
import { useJob } from '@/lib/jobs';
import { dataHora, numero } from '@/lib/rotulos';

interface Pedido extends JobPublico {
  retornoId: string;
  acaoId: string;
}

const EVENTOS: EventoRetorno[] = ['entregue', 'nao_entregue', 'invalido', 'clique', 'resposta', 'opt_out'];
const COLUNAS = [
  ['colunaTelefone', 'Coluna do telefone'],
  ['colunaStatus', 'Coluna do status'],
  ['colunaResposta', 'Coluna da resposta'],
  ['colunaCpf', 'Coluna do CPF'],
] as const;

/** ?acao=<id> vindo da página da ação. */
const acaoDaUrl = () => (typeof window === 'undefined' ? '' : (new URLSearchParams(window.location.search).get('acao') ?? ''));

/** Item 5: mostra o que não foi reconhecido em vez de esconder. */
function Avisos({ resumo }: { resumo: ResumoRetorno }) {
  const desconhecidos = Object.entries(resumo.statusNaoReconhecidos ?? {});
  if (!desconhecidos.length && !resumo.cpfDivergente && !resumo.foraDoMailing) return null;
  return (
    <ul className="crm-nota grid gap-1">
      {desconhecidos.length > 0 && (
        <li className="text-estado-atencao-texto">
          Status não reconhecidos: {desconhecidos.map(([v, n]) => `“${v}” (${numero(n)})`).join(', ')}
        </li>
      )}
      {(resumo.cpfDivergente ?? 0) > 0 && <li>{numero(resumo.cpfDivergente)} com CPF diferente do enviado (ignorados)</li>}
      {resumo.foraDoMailing > 0 && <li>{numero(resumo.foraDoMailing)} telefone(s) fora do arquivo desta ação</li>}
    </ul>
  );
}

function Historico({ lista }: { lista: ItemRetorno[] }) {
  // Sem coluna "Clique" quando nenhum relatório trouxe esse dado.
  const eventos = EVENTOS.filter((e) => e !== 'clique' || lista.some((r) => (r.resumo?.porEvento.clique ?? 0) > 0));
  return (
    <div className="overflow-x-auto">
      <table className="crm-tabela">
        <thead>
          <tr>
            <th scope="col">Ação e arquivo</th>
            <th scope="col">Linhas</th>
            {eventos.map((e) => (
              <th key={e} scope="col">
                {ROTULO_EVENTO_RETORNO[e]}
              </th>
            ))}
            <th scope="col">Saídas novas</th>
            <th scope="col">
              <span className="sr-only">Blacklist</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {lista.map((r) => (
            <tr key={r.id}>
              <td>
                <Link className="crm-link" href={`/acoes/${r.acaoId}`}>
                  {r.acaoCodigo} · {r.acaoNome}
                </Link>
                <div className="crm-nota crm-texto-quebra">
                  {r.nomeArquivo} · {dataHora(r.criadoEm)}
                </div>
                {r.resumo && <Avisos resumo={r.resumo} />}
              </td>
              {r.resumo ? (
                <>
                  <td>{numero(r.resumo.linhas)}</td>
                  {eventos.map((e) => (
                    <td key={e}>{numero(r.resumo!.porEvento[e] ?? 0)}</td>
                  ))}
                  <td>{numero(r.resumo.optOutsNovos)}</td>
                  <td>
                    {r.blacklist?.disponivel && (
                      <BotaoBaixar caminho={`/retornos/${r.id}/blacklist/link`}>Blacklist ({numero(r.blacklist.linhas)})</BotaoBaixar>
                    )}
                  </td>
                </>
              ) : (
                <td colSpan={eventos.length + 3} className="crm-nota">
                  Ainda não processado.
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Retornos() {
  const pode = usePode('criar_acao');
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [daPagina] = useState(acaoDaUrl);
  const [acaoId, setAcaoId] = useState('');
  const [colunas, setColunas] = useState<Record<string, string>>({});
  const historico = useCarga(() => api<ItemRetorno[]>('/retornos'), []);
  const acoes = useCarga(() => api<{ id: string; codigo: string; nome: string }[]>('/acoes'), []);
  const [escolher, setEscolher] = useState<{ id: string; codigo: string; nome: string }[] | null>(null);
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);
  const enviando = useRef(false);
  const job = useJob(pedido, () => void historico.recarregar());
  const escolhida = acoes.dados?.find((a) => a.id === daPagina) ?? null;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!arquivo || enviando.current) return;
    enviando.current = true;
    setOcupado(true);
    setErro(null);
    setPedido(null);
    try {
      const form = new FormData();
      form.append('arquivo', arquivo);
      for (const [k, valor] of Object.entries(colunas)) if (valor.trim()) form.append(k, valor.trim());
      if (escolhida) {
        const j = await api<JobPublico & { retornoId: string }>(`/acoes/${escolhida.id}/retornos`, { metodo: 'POST', corpo: form });
        setPedido({ ...j, acaoId: escolhida.id });
      } else {
        if (acaoId) form.append('acaoId', acaoId);
        setPedido(await api<Pedido>('/retornos', { metodo: 'POST', corpo: form }));
      }
      setEscolher(null);
    } catch (x) {
      if (x instanceof ErroHttp && x.codigo === 'acao_nao_identificada') {
        setEscolher((x.detalhes as { acoes: { id: string; codigo: string; nome: string }[] }).acoes);
      }
      setErro(x);
    } finally {
      enviando.current = false;
      setOcupado(false);
    }
  }

  const resumo = job?.status === 'concluido' ? (job.resultado as ResumoRetorno) : null;
  const desconhecidos = Object.entries(resumo?.statusNaoReconhecidos ?? {});

  return (
    <>
      <Cabecalho sobrelinha="Operação" titulo="Retorno do" destaque="Kolmeya" />
      <p className="crm-nota">
        No Kolmeya, baixe o relatório “Disparos” (ou o de respostas) e suba aqui. O CRM acha a ação pelo código no nome
        do job (ex.: A0142_SERASA_…), confere telefone e CPF, manda quem pediu para sair para a lista de supressão e gera
        o arquivo de blacklist para você subir no Kolmeya.
      </p>
      {pode && (
      <form className="crm-secao grid gap-4" onSubmit={enviar}>
        {escolhida && (
          <p>
            Relatório da ação <strong>{escolhida.codigo} · {escolhida.nome}</strong>.{' '}
            <Link className="crm-link" href={`/acoes/${escolhida.id}`}>
              Voltar para a ação
            </Link>
          </p>
        )}
        <div className="grid gap-3 md:grid-cols-2 md:items-end">
          <Entrada
            rotulo="Relatório (CSV, TXT ou XLSX)"
            type="file"
            accept=".csv,.txt,.xlsx,text/csv,text/plain"
            onChange={(e) => {
              setArquivo(e.target.files?.[0] ?? null);
              setEscolher(null);
              setAcaoId('');
            }}
            required
          />
          {escolher && (
            <Selecao rotulo="Ação deste relatório" value={acaoId} onChange={(e) => setAcaoId(e.target.value)} required>
              <option value="">Escolha…</option>
              {escolher.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.codigo} · {a.nome}
                </option>
              ))}
            </Selecao>
          )}
        </div>
        <details className="crm-card">
          <summary>Mais opções</summary>
          <div className="mt-3 grid gap-3 md:grid-cols-4">
            {COLUNAS.map(([chave, rotulo]) => (
              <Entrada
                key={chave}
                rotulo={`${rotulo} (opcional)`}
                value={colunas[chave] ?? ''}
                onChange={(e) => setColunas({ ...colunas, [chave]: e.target.value })}
                placeholder="detecta sozinho"
              />
            ))}
          </div>
        </details>
        {erro != null && !(escolher && acaoId) && <Erro erro={erro} />}
        <Botao ocupado={ocupado} disabled={!arquivo || (escolher != null && !acaoId)}>
          Importar
        </Botao>
      </form>
      )}
      {job && (
        <section className="crm-secao" aria-label="Resultado">
          <ProgressoJob job={job} />
          {resumo && pedido && (
            <div className="grid gap-2">
              <p>
                {numero(resumo.linhas)} linhas lidas · {numero(resumo.eventos)} eventos ·{' '}
                {numero(resumo.optOutsNovos)} pedidos de saída novos
                {resumo.blacklist ? ` · arquivo de blacklist com ${numero(resumo.blacklist)} linha(s)` : ''}
              </p>
              {desconhecidos.length > 0 && (
                <p className="text-estado-atencao-texto">
                  Status não reconhecidos: {desconhecidos.map(([v, n]) => `“${v}” (${numero(n)})`).join(', ')}
                </p>
              )}
              {(resumo.cpfDivergente ?? 0) > 0 && (
                <p className="crm-nota">{numero(resumo.cpfDivergente)} linha(s) com CPF diferente do enviado (ignoradas).</p>
              )}
              <Link className="crm-btn" href={`/acoes/${pedido.acaoId}#etapa-retorno`}>
                Ver resultados na ação
              </Link>
            </div>
          )}
        </section>
      )}
      <section className="crm-secao" aria-labelledby="historico">
        <h2 id="historico" className="crm-h2">
          Retornos importados
        </h2>
        <Estados
          carga={historico}
          vazio={
            <Vazio compacto icone={FileUp} titulo="Nenhum retorno importado" acao={null}>
              {pode ? 'Suba o relatório do Kolmeya acima.' : 'Um Analista importa o relatório do Kolmeya.'}
            </Vazio>
          }
        >
          {(lista) => <Historico lista={lista} />}
        </Estados>
      </section>
    </>
  );
}
