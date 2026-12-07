'use client';
// A ação é uma linha do tempo: retrato → conferência → arquivo → disparo → retorno → conclusão, com um botão por
// etapa. Criar e editar ficam no assistente; o relatório do Kolmeya entra em Operação › Retornos.
import {
  podeEditarAcao,
  ROTULO_REGRA_TELEFONE,
  ROTULO_STATUS_ACAO,
  type PendenciaAcao,
  type TipoJob,
} from '@crm/contracts';
import { Archive, ChartColumn, FileUp, Pencil } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ArquivosExportacao } from '@/app/_ui/acao/ficha';
import { LinhaDoTempo } from '@/app/_ui/acao/linha-tempo';
import { Qualidade } from '@/app/_ui/acao/qualidade';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Botao, Entrada } from '@/app/_ui/campos';
import { Aviso, Erro, Estados, useCarga } from '@/app/_ui/estados';
import { ProgressoJob } from '@/app/_ui/job';
import { usePode, useSessao } from '@/app/_ui/sessao';
import type { DetalheAcao, DetalheExportacao, JobPublico, QualidadeLote, Resultados } from '@/lib/acoes';
import { api } from '@/lib/api';
import { terminou, useJob } from '@/lib/jobs';
import { estadoDasEtapas } from '@/lib/linha-tempo';
import { corCredor, data } from '@/lib/marcas';
import { destinosUnicos, emLinguagemSimples } from '@/lib/preparo';
import { dataHora, moeda, numero } from '@/lib/rotulos';

/** Dispara um job da ação e acompanha até terminar (retoma o que já estava rodando ao abrir a tela). */
function useDisparo(acao: DetalheAcao, tipo: TipoJob, aoTerminar: () => void) {
  const emCurso = acao.jobs.find((j) => j.tipo === tipo && !terminou(j)) ?? null;
  const [pedido, setPedido] = useState<JobPublico | null>(emCurso);
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);
  const job = useJob(pedido, aoTerminar);
  async function disparar(caminho: string, corpo?: unknown) {
    setOcupado(true);
    setErro(null);
    try {
      setPedido(await api<JobPublico>(caminho, { metodo: 'POST', corpo: corpo ?? {} }));
    } catch (e) {
      setErro(e);
    } finally {
      setOcupado(false);
    }
  }
  const rodando = ocupado || (job != null && !terminou(job));
  return { job, erro, rodando, disparar };
}

/** O que falta para a etapa, com o botão que leva até onde se resolve. */
function Pendencias({ pendencias, acao }: { pendencias: PendenciaAcao[]; acao: DetalheAcao }) {
  // "Faça o retrato" já é a própria etapa anterior da linha do tempo.
  const lista = pendencias.filter((p) => !/retrato do público antes/.test(p.mensagem));
  if (!lista.length) return null;
  return (
    <Aviso titulo="O que falta">
      <ul className="crm-lista">
        {lista.map((p) => (
          <li key={p.mensagem}>{emLinguagemSimples(p.mensagem)}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {destinosUnicos(lista, acao.brandKitId).map((d) =>
          d.tipo === 'link' ? (
            <Link key={d.href} className="crm-link" href={d.href}>
              {d.rotulo}
            </Link>
          ) : (
            podeEditarAcao(acao.status) && (
              <Link key={d.passo} className="crm-link" href={`/acoes/${acao.id}/editar?passo=${d.passo}`}>
                {d.rotulo.replace('Voltar para', 'Corrigir em')}
              </Link>
            )
          ),
        )}
      </div>
    </Aviso>
  );
}

function Retrato({ acao, recarregar }: { acao: DetalheAcao; recarregar: () => void }) {
  const pode = usePode('criar_acao');
  const d = useDisparo(acao, 'snapshot', recarregar);
  return (
    <>
      <p className="crm-nota">
        Público:{' '}
        <Link className="crm-link" href={`/segmentos/${acao.segmento.id}`}>
          {acao.segmento.nome}
        </Link>
      </p>
      {acao.snapshot && (
        <p>
          <strong>{numero(acao.snapshot.total)} clientes</strong>{' '}
          <span className="crm-nota">· retrato de {dataHora(acao.snapshot.criadoEm)}</span>
          {acao.snapshot.truncado && <span className="crm-selo crm-selo--atencao">Parou no limite de linhas do plano</span>}
        </p>
      )}
      {pode && podeEditarAcao(acao.status) && (
        <Botao type="button" secundario={Boolean(acao.snapshot)} ocupado={d.rodando} onClick={() => void d.disparar(`/acoes/${acao.id}/snapshot`, { parametros: {} })}>
          {acao.snapshot ? 'Refazer o retrato' : 'Fazer o retrato'}
        </Botao>
      )}
      {d.job && <ProgressoJob job={d.job} />}
      {d.erro != null && <Erro erro={d.erro} />}
    </>
  );
}

function Conferencia({ acao, recarregar }: { acao: DetalheAcao; recarregar: () => void }) {
  const pode = usePode('criar_acao');
  const d = useDisparo(acao, 'qualidade', recarregar);
  const ultima = acao.jobs.find((j) => (j.tipo === 'qualidade' || j.tipo === 'exportacao') && j.status === 'concluido');
  const q = ultima
    ? ((ultima.tipo === 'qualidade' ? ultima.resultado : (ultima.resultado as { qualidade: QualidadeLote }).qualidade) as QualidadeLote)
    : null;
  return (
    <>
      {acao.snapshot && podeEditarAcao(acao.status) && <Pendencias acao={acao} pendencias={acao.pendencias.filter((p) => p.etapa === 'qualidade')} />}
      {pode && podeEditarAcao(acao.status) && (
        <Botao
          type="button"
          secundario={acao.status !== 'rascunho'}
          ocupado={d.rodando}
          disabled={acao.bloqueiosQualidade.length > 0}
          onClick={() => void d.disparar(`/acoes/${acao.id}/qualidade`)}
        >
          Conferir
        </Botao>
      )}
      {d.job && <ProgressoJob job={d.job} />}
      {d.erro != null && <Erro erro={d.erro} />}
      {/* Conferiu mas continua em rascunho: dizer o porquê, senão o botão de gerar parece travado. */}
      {q && acao.status === 'rascunho' && (
        <p className="crm-nota">
          {acao.bloqueiosExportacao.length
            ? 'A ação só fica pronta quando não faltar nada para o arquivo (veja em “3. Arquivo”). Resolva e confira de novo.'
            : 'Confira de novo para liberar o arquivo.'}
        </p>
      )}
      {q && (
        <details open={acao.status === 'rascunho' || acao.status === 'pronta'}>
          <summary className="crm-link">Resultado de {dataHora(ultima!.concluidoEm)}</summary>
          <Qualidade q={q} />
        </details>
      )}
    </>
  );
}

function Arquivo({ acao, recarregar }: { acao: DetalheAcao; recarregar: () => void }) {
  const pode = usePode('exportar');
  const d = useDisparo(acao, 'exportacao', recarregar);
  const ultima = acao.exportacoes[0] ?? null;
  const detalhe = useCarga(
    () => (ultima ? api<DetalheExportacao>(`/exportacoes/${ultima.id}`) : Promise.resolve(null)),
    [ultima?.id],
  );
  const podeGerar = acao.status === 'pronta' || acao.status === 'arquivo_gerado';
  return (
    <>
      {podeEditarAcao(acao.status) && acao.snapshot && (
        <Pendencias acao={acao} pendencias={acao.pendencias.filter((p) => p.etapa !== 'qualidade')} />
      )}
      {pode && podeEditarAcao(acao.status) && (
        <Botao
          type="button"
          secundario={Boolean(ultima) && !ultima!.regrasAntigas}
          ocupado={d.rodando}
          disabled={!podeGerar || acao.bloqueiosExportacao.length > 0}
          onClick={() => void d.disparar(`/acoes/${acao.id}/exportacoes`)}
        >
          Gerar arquivo
        </Botao>
      )}
      {d.job && <ProgressoJob job={d.job} />}
      {d.erro != null && <Erro erro={d.erro} />}
      {ultima && (
        <div className="grid gap-3">
          <p className="crm-nota">
            Gerado em {dataHora(ultima.criadoEm)}
            {ultima.criadoPor ? ` por ${ultima.criadoPor}` : ''} · {numero(ultima.linhas)} linhas · {numero(ultima.excecoes)} barrados
          </p>
          {ultima.regrasAntigas ? (
            <p>
              <span className="crm-selo crm-selo--barrado">Gerada com regras antigas</span>{' '}
              <span className="crm-nota">O download está bloqueado. Gere o arquivo de novo.</span>
            </p>
          ) : (
            <>
              <Estados carga={detalhe}>{(x) => x && <ArquivosExportacao d={x} />}</Estados>
              {ultima.temFicha && (
                <Link className="crm-link" href={`/acoes/${acao.id}/ficha?exportacao=${ultima.id}`}>
                  Ficha de disparo
                </Link>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
}

/** Data e hora locais no formato do <input type="datetime-local">. */
const agoraLocal = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

function Disparo({ acao, recarregar }: { acao: DetalheAcao; recarregar: () => void }) {
  const pode = usePode('exportar');
  const sessao = useSessao();
  const [quando, setQuando] = useState('');
  const [quem, setQuem] = useState(sessao.usuario.nome);
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);

  if (acao.disparadaEm)
    return (
      <p>
        Disparada em <strong>{dataHora(acao.disparadaEm)}</strong>, subida por <strong>{acao.quemSubiu}</strong>.
      </p>
    );
  if (acao.status !== 'arquivo_gerado' || !pode) return null;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setErro(null);
    try {
      await api(`/acoes/${acao.id}/disparada`, {
        corpo: { disparadaEm: new Date(quando).toISOString(), quemSubiu: quem },
      });
      recarregar();
    } catch (x) {
      setErro(x);
    } finally {
      setOcupado(false);
    }
  }
  return (
    <form className="grid gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end" onSubmit={enviar}>
      <Entrada rotulo="Data e hora do disparo" type="datetime-local" max={agoraLocal()} value={quando} onChange={(e) => setQuando(e.target.value)} required />
      <Entrada rotulo="Quem subiu no Kolmeya" value={quem} onChange={(e) => setQuem(e.target.value)} required minLength={2} maxLength={120} />
      <Botao ocupado={ocupado} disabled={!quando || quem.trim().length < 2}>
        Marcar como disparada
      </Botao>
      {erro != null && <Erro erro={erro} />}
    </form>
  );
}

function PainelResultados({ acao }: { acao: DetalheAcao }) {
  const carga = useCarga(() => api<Resultados>(`/acoes/${acao.id}/resultados`), [acao.id, acao.retornos.length]);
  // Só aparece depois do primeiro retorno: antes disso não há o que medir.
  if (acao.retornos.length === 0) return null;
  return (
    <div className="grid gap-2">
      <h3 className="crm-h3">Resultados por texto</h3>
      <Estados carga={carga}>
        {(r) => {
          const maior = Math.max(1, ...r.porVariacao.map((l) => l.enviados));
          return (
            <div className="grid gap-4">
              <div className="overflow-x-auto">
                <table className="crm-tabela">
                  <thead>
                    <tr>
                      <th scope="col">Texto</th>
                      <th scope="col">No arquivo</th>
                      <th scope="col">Enviados</th>
                      <th scope="col">Entregues</th>
                      <th scope="col">Falhas</th>
                      <th scope="col">Respostas</th>
                      <th scope="col">Pediram para sair</th>
                      <th scope="col">Taxa de entrega</th>
                      <th scope="col">Custo real</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.porVariacao.map((l) => (
                      <tr key={l.variacao}>
                        <td>
                          <span className="crm-selo">Variação {l.variacao}</span> {l.codModelo}
                          <div className="crm-barra" aria-hidden="true">
                            <span style={{ width: `${(l.entregues / maior) * 100}%` }} />
                          </div>
                        </td>
                        <td>{numero(l.exportadas)}</td>
                        <td>{numero(l.enviados)}</td>
                        <td>{numero(l.entregues)}</td>
                        <td>{numero(l.falhas)}</td>
                        <td>{numero(l.respostas)}</td>
                        <td>{numero(l.optOuts)}</td>
                        <td>{l.taxaEntrega == null ? '—' : `${l.taxaEntrega.toLocaleString('pt-BR')}%`}</td>
                        <td>{moeda(l.custoReal)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row">Total</th>
                      <td>{numero(r.total.exportadas)}</td>
                      <td>{numero(r.total.enviados)}</td>
                      <td>{numero(r.total.entregues)}</td>
                      <td>{numero(r.total.falhas)}</td>
                      <td>{numero(r.total.respostas)}</td>
                      <td>{numero(r.total.optOuts)}</td>
                      <td>{r.total.taxaEntrega == null ? '—' : `${r.total.taxaEntrega.toLocaleString('pt-BR')}%`}</td>
                      <td>{moeda(r.total.custoReal)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="crm-nota crm-icone-texto">
                <ChartColumn aria-hidden="true" size={16} strokeWidth={1.75} />
                Custo real = enviados × {moeda(r.precoSms)} por SMS.
                {r.foraDoMailing > 0 && ` ${numero(r.foraDoMailing)} linha(s) do retorno não eram desta ação e ficaram fora da conta.`}
              </p>
            </div>
          );
        }}
      </Estados>
    </div>
  );
}

function Retorno({ acao }: { acao: DetalheAcao }) {
  const pode = usePode('criar_acao');
  return (
    <>
      {pode && acao.exportacoes.length > 0 && (
        <Link className="crm-btn crm-btn--sec w-fit" href={`/retornos?acao=${acao.id}`}>
          <span className="crm-icone-texto">
            <FileUp aria-hidden="true" size={16} strokeWidth={1.75} />
            {acao.retornos.length ? 'Ver ou importar retornos' : 'Importar retorno'}
          </span>
        </Link>
      )}
      <PainelResultados acao={acao} />
    </>
  );
}

function Conclusao({ acao, recarregar }: { acao: DetalheAcao; recarregar: () => void }) {
  const pode = usePode('criar_acao');
  const [erro, setErro] = useState<unknown>(null);
  if (acao.status === 'concluida') return <p>Ação concluída.</p>;
  if (acao.status !== 'retorno_importado' || !pode) return null;
  return (
    <>
      <Botao
        type="button"
        onClick={async () => {
          setErro(null);
          try {
            await api(`/acoes/${acao.id}/concluir`, { metodo: 'POST' });
            recarregar();
          } catch (e) {
            setErro(e);
          }
        }}
      >
        Concluir
      </Botao>
      {erro != null && <Erro erro={erro} />}
    </>
  );
}

export default function Acao() {
  const { id } = useParams<{ id: string }>();
  const podeCriar = usePode('criar_acao');
  const carga = useCarga(() => api<DetalheAcao>(`/acoes/${id}`), [id]);
  const [erro, setErro] = useState<unknown>(null);
  const recarregar = () => void carga.recarregar();

  return (
    <Estados carga={carga}>
      {(acao) => (
        <>
          <div className="crm-faixa-credor" style={corCredor({ tipo: 'credor', cores: acao.credor.cores })} aria-hidden="true" />
          <Cabecalho sobrelinha={`Ação ${acao.codigo} · ${ROTULO_STATUS_ACAO[acao.status]}`} titulo="" destaque={acao.nome}>
            <Link className="crm-btn crm-btn--sec" href="/acoes">
              Voltar
            </Link>
            {podeCriar && podeEditarAcao(acao.status) && (
              <Link className="crm-btn crm-btn--sec" href={`/acoes/${acao.id}/editar`}>
                <span className="crm-icone-texto">
                  <Pencil aria-hidden="true" size={16} strokeWidth={1.75} /> Editar
                </span>
              </Link>
            )}
            {podeCriar && acao.status !== 'arquivada' && (
              <Botao
                type="button"
                secundario
                onClick={async () => {
                  setErro(null);
                  try {
                    await api(`/acoes/${acao.id}/arquivar`, { metodo: 'POST' });
                    recarregar();
                  } catch (e) {
                    setErro(e);
                  }
                }}
              >
                <span className="crm-icone-texto">
                  <Archive aria-hidden="true" size={16} strokeWidth={1.75} /> Arquivar
                </span>
              </Botao>
            )}
          </Cabecalho>
          <div className="flex flex-wrap items-center gap-3">
            <span className="crm-selo">{acao.tipoDescrito}</span>
            <span className="crm-chip-credor" style={corCredor({ tipo: 'credor', cores: acao.credor.cores })}>
              {acao.credor.nome}
            </span>
            <span className="crm-selo crm-selo--canal-sms">SMS</span>
            <span className="crm-nota">
              {ROTULO_REGRA_TELEFONE[acao.regraTelefone]}
              {acao.regraTelefone === 'todos_celulares' ? ` (até ${acao.maxTelefones})` : ''} · janela {acao.credor.janelaTexto}
              {acao.dataLimite ? ` · data limite ${data(acao.dataLimite)}` : ''}
              {acao.dataDisparo && acao.horaInicio ? ` · início ${data(acao.dataDisparo)} às ${acao.horaInicio}` : ''}
              {acao.credor.autorizadoAte ? ` · marca autorizada até ${data(acao.credor.autorizadoAte)}` : ''}
            </span>
          </div>
          {erro != null && <Erro erro={erro} />}
          <details className="crm-card">
            <summary className="crm-link">
              Textos ({acao.variacoes.length})
            </summary>
            <ul className="grid gap-2">
              {acao.variacoes.map((v) => (
                <li key={v.rotulo} className="crm-miolo">
                  <span className="crm-nota">
                    Variação {v.rotulo} ·{' '}
                    <Link className="crm-link" href={`/fraseologia/${v.fraseologiaId}`}>
                      {v.codigo} v{v.versao}
                    </Link>{' '}
                    ·{' '}
                    {v.status === 'aprovada' ? (
                      `aprovado por ${v.aprovadoPor ?? '—'} em ${dataHora(v.aprovadoEm)}`
                    ) : (
                      <strong className="text-estado-barrado">não aprovado</strong>
                    )}
                  </span>
                  <span>{v.texto}</span>
                </li>
              ))}
            </ul>
          </details>
          <LinhaDoTempo
            estados={estadoDasEtapas({
              status: acao.status,
              temRetrato: Boolean(acao.snapshot),
              regrasAntigas: Boolean(acao.exportacoes[0]?.regrasAntigas),
            })}
            conteudo={{
              retrato: <Retrato acao={acao} recarregar={recarregar} />,
              conferencia: <Conferencia acao={acao} recarregar={recarregar} />,
              arquivo: <Arquivo acao={acao} recarregar={recarregar} />,
              disparo: <Disparo acao={acao} recarregar={recarregar} />,
              retorno: <Retorno acao={acao} />,
              conclusao: <Conclusao acao={acao} recarregar={recarregar} />,
            }}
          />
        </>
      )}
    </Estados>
  );
}
