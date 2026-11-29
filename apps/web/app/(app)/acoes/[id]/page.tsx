'use client';
// Ação de ponta a ponta: público (snapshot no worker) → qualidade do lote → arquivo + ficha de disparo →
// download de uso único → retorno com opt-out → painel por variação. Processamento pesado mostra o progresso.
import {
  ROTULO_EVENTO_RETORNO,
  ROTULO_FASE,
  ROTULO_MOTIVO_EXCECAO,
  ROTULO_REGRA_TELEFONE,
  ROTULO_STATUS_ACAO,
  type EventoRetorno,
  type MotivoExcecao,
  type TipoJob,
} from '@crm/contracts';
import {
  Archive,
  ChartColumn,
  CircleCheck,
  FileDown,
  FileUp,
  Layers,
  MessageSquareText,
  TriangleAlert,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { FormularioAcao, type ValoresAcao } from '@/app/_ui/acao/formulario';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Botao, Entrada } from '@/app/_ui/campos';
import { Aviso, Erro, Estados, Sucesso, useCarga, Vazio } from '@/app/_ui/estados';
import { ProgressoJob } from '@/app/_ui/job';
import { usePode } from '@/app/_ui/sessao';
import {
  bytes,
  type DetalheAcao,
  baixarArquivo,
  type DetalheExportacao,
  type JobPublico,
  type QualidadeLote,
  type Resultados,
  type ResumoRetorno,
} from '@/lib/acoes';
import { api } from '@/lib/api';
import { terminou, useJob } from '@/lib/jobs';
import { classeFase, corCredor, data } from '@/lib/marcas';
import { dataHora, moeda, numero } from '@/lib/rotulos';

function Secao({
  id,
  titulo,
  children,
  acoes,
}: {
  id: string;
  titulo: string;
  children: ReactNode;
  acoes?: ReactNode;
}) {
  return (
    <section className="crm-secao" aria-labelledby={id}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={id} className="crm-h2">
          {titulo}
        </h2>
        {acoes}
      </div>
      {children}
    </section>
  );
}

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

function Barras({ titulo, itens }: { titulo: string; itens: [string, number][] }) {
  const max = Math.max(1, ...itens.map(([, n]) => n));
  return (
    <figure className="grid gap-2">
      <figcaption className="crm-rotulo">{titulo}</figcaption>
      <div className="crm-barras">
        {itens.map(([rotulo, n]) => (
          <div key={rotulo} className="crm-barras__linha">
            <span>{rotulo}</span>
            <span className="crm-barras__trilho" aria-hidden="true">
              <span className="crm-barras__valor block" style={{ width: `${(n / max) * 100}%` }} />
            </span>
            <span>{numero(n)}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

function Qualidade({ q }: { q: QualidadeLote }) {
  const motivos = Object.entries(q.porMotivo) as [MotivoExcecao, number][];
  return (
    <div className="grid gap-4">
      <div className="crm-grade-indicadores">
        <div className="crm-card crm-kpi--forte">
          <span className="crm-rotulo">Linhas OK</span>
          <strong className="crm-h2">{numero(q.linhas)}</strong>
          <span className="crm-nota">{q.percentualOk.toLocaleString('pt-BR')}% dos contatos</span>
        </div>
        <div className="crm-card">
          <span className="crm-rotulo">Barrados</span>
          <strong className="crm-h2">{numero(q.excecoes)}</strong>
          <span className="crm-nota">vão para o relatório de exceções</span>
        </div>
        <div className="crm-card">
          <span className="crm-rotulo">Maior mensagem</span>
          <strong className="crm-h2">{q.maiorMensagem ? `${q.maiorMensagem.unidades}/160` : '—'}</strong>
          <span className="crm-nota">{q.maiorMensagem?.codModelo ?? ''}</span>
        </div>
        <div className="crm-card">
          <span className="crm-rotulo">Telefones repetidos</span>
          <strong className="crm-h2">{numero(q.telefonesRepetidos)}</strong>
          <span className="crm-nota">
            {numero(q.leads)} leads · {numero(q.entradas)} contatos
          </span>
        </div>
      </div>
      <p className="crm-nota">
        Conferência: {numero(q.entradas)} contatos = {numero(q.linhas)} linhas + {numero(q.excecoes)}{' '}
        exceções. Janela do credor: {q.janela}.
      </p>
      {motivos.length > 0 && (
        <div className="overflow-x-auto">
          <table className="crm-tabela">
            <thead>
              <tr>
                <th scope="col">Motivo do bloqueio</th>
                <th scope="col">Contatos</th>
              </tr>
            </thead>
            <tbody>
              {motivos.map(([m, n]) => (
                <tr key={m}>
                  <td>{ROTULO_MOTIVO_EXCECAO[m]}</td>
                  <td>{numero(n)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <Barras
          titulo="Variações A/B (linhas)"
          itens={Object.entries(q.porVariacao).map(([r, v]) => [`${r} · ${v.codModelo}`, v.linhas])}
        />
        {Object.keys(q.porWhatsapp).length > 0 && (
          <Barras titulo="Rodízio de WhatsApp" itens={Object.entries(q.porWhatsapp)} />
        )}
      </div>
      {Object.keys(q.porEstrato).length > 0 && (
        <div className="overflow-x-auto">
          <table className="crm-tabela">
            <thead>
              <tr>
                <th scope="col">Faixa de atraso</th>
                {Object.keys(q.porVariacao).map((r) => (
                  <th key={r} scope="col">
                    {r}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.entries(q.porEstrato).map(([faixa, porVar]) => (
                <tr key={faixa}>
                  <td>{faixa}</td>
                  {Object.keys(q.porVariacao).map((r) => (
                    <td key={r}>{numero(porVar[r] ?? 0)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {q.amostra.length > 0 && (
        <div className="grid gap-2">
          <h3 className="crm-h3">Amostra lida</h3>
          <ul className="grid gap-2">
            {q.amostra.map((a, i) => (
              <li key={i} className="crm-miolo">
                <span className="crm-nota">
                  {a.telefone} · {a.codModelo} ({a.variacao}) · {a.unidades}/160
                </span>
                <span>{a.texto}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Publico({ acao, recarregar }: { acao: DetalheAcao; recarregar: () => void }) {
  const pode = usePode('criar_acao');
  const d = useDisparo(acao, 'snapshot', recarregar);
  return (
    <Secao
      id="publico"
      titulo="Público"
      acoes={
        pode && (
          <Botao
            type="button"
            ocupado={d.rodando}
            onClick={() => void d.disparar(`/acoes/${acao.id}/snapshot`, { parametros: {} })}
          >
            {acao.snapshot ? 'Gerar novo snapshot' : 'Gerar snapshot'}
          </Botao>
        )
      }
    >
      <p className="crm-nota">
        Segmento{' '}
        <Link className="crm-link" href={`/segmentos/${acao.segmento.id}`}>
          {acao.segmento.nome}
        </Link>
        . O snapshot congela o público com data e hora e roda no worker.
      </p>
      {acao.snapshot ? (
        <p>
          <strong>{numero(acao.snapshot.total)} leads</strong>{' '}
          <span className="crm-nota">
            · v{acao.snapshot.versaoSegmento} do segmento · {dataHora(acao.snapshot.criadoEm)}
          </span>
          {acao.snapshot.truncado && (
            <span className="crm-selo crm-selo--atencao">Parou no limite de linhas do plano</span>
          )}
        </p>
      ) : (
        !d.job && (
          <Vazio compacto icone={Layers} titulo="Sem snapshot" acao={null}>
            {pode
              ? 'Gere o snapshot para conferir a qualidade e exportar.'
              : 'Um Analista precisa gerar o snapshot.'}
          </Vazio>
        )
      )}
      {d.job && <ProgressoJob job={d.job} />}
      {d.erro != null && <Erro erro={d.erro} />}
    </Secao>
  );
}

function Textos({ acao }: { acao: DetalheAcao }) {
  return (
    <Secao id="textos" titulo="Textos (A/B)">
      {acao.variacoes.length === 0 ? (
        <Vazio
          compacto
          icone={MessageSquareText}
          titulo="Nenhum texto na ação"
          acao={
            <a href="#editar" className="crm-btn crm-btn--sec">
              Editar ação
            </a>
          }
        >
          Escolha pelo menos um texto aprovado.
        </Vazio>
      ) : (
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
      )}
    </Secao>
  );
}

function LoteEExportacao({ acao, recarregar }: { acao: DetalheAcao; recarregar: () => void }) {
  const podeCriar = usePode('criar_acao');
  const podeExportar = usePode('exportar');
  const qualidade = useDisparo(acao, 'qualidade', recarregar);
  const exportacao = useDisparo(acao, 'exportacao', recarregar);
  const ultimaQualidade = [...acao.jobs].find(
    (j) => (j.tipo === 'qualidade' || j.tipo === 'exportacao') && j.status === 'concluido',
  );
  const q = ultimaQualidade
    ? ((ultimaQualidade.tipo === 'qualidade'
        ? ultimaQualidade.resultado
        : (ultimaQualidade.resultado as { qualidade: QualidadeLote }).qualidade) as QualidadeLote)
    : null;
  const bloqueiosSoDeExportar = acao.bloqueiosExportacao.filter((b) => !acao.bloqueiosQualidade.includes(b));

  return (
    <Secao id="lote" titulo="Qualidade do lote e exportação">
      {acao.bloqueiosExportacao.length === 0 ? (
        <Sucesso>
          <span className="crm-icone-texto">
            <CircleCheck aria-hidden="true" size={16} strokeWidth={1.75} /> Pronta para exportar no perfil{' '}
            {acao.perfil?.nome}.
          </span>
        </Sucesso>
      ) : (
        <Aviso titulo="Antes de exportar">
          <ul className="crm-lista">
            {acao.bloqueiosExportacao.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </Aviso>
      )}
      <div className="flex flex-wrap gap-3">
        {podeCriar && (
          <Botao
            type="button"
            secundario
            ocupado={qualidade.rodando}
            disabled={acao.bloqueiosQualidade.length > 0}
            onClick={() => void qualidade.disparar(`/acoes/${acao.id}/qualidade`)}
          >
            Conferir qualidade
          </Botao>
        )}
        {podeExportar && (
          <Botao
            type="button"
            ocupado={exportacao.rodando}
            disabled={acao.bloqueiosExportacao.length > 0}
            onClick={() => void exportacao.disparar(`/acoes/${acao.id}/exportacoes`)}
          >
            Gerar arquivo
          </Botao>
        )}
      </div>
      {bloqueiosSoDeExportar.length > 0 && acao.bloqueiosQualidade.length === 0 && (
        <p className="crm-nota">
          A qualidade pode ser conferida antes de resolver o que bloqueia a exportação.
        </p>
      )}
      {qualidade.job && <ProgressoJob job={qualidade.job} />}
      {exportacao.job && <ProgressoJob job={exportacao.job} />}
      {qualidade.erro != null && <Erro erro={qualidade.erro} />}
      {exportacao.erro != null && <Erro erro={exportacao.erro} />}
      {q ? (
        <>
          <p className="crm-nota">Último resultado: {dataHora(ultimaQualidade!.concluidoEm)}</p>
          <Qualidade q={q} />
        </>
      ) : (
        <Vazio compacto icone={TriangleAlert} titulo="Qualidade ainda não conferida" acao={null}>
          Confira o lote antes de exportar: % OK, barrados por motivo, maior mensagem e amostra.
        </Vazio>
      )}
    </Secao>
  );
}

function BotaoBaixar({ caminho, children }: { caminho: string; children: ReactNode }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<unknown>(null);
  return (
    <span className="grid gap-1">
      <Botao
        type="button"
        secundario
        ocupado={ocupado}
        onClick={async () => {
          setOcupado(true);
          setErro(null);
          try {
            await baixarArquivo(caminho);
          } catch (e) {
            setErro(e);
          } finally {
            setOcupado(false);
          }
        }}
      >
        <span className="crm-icone-texto">
          <FileDown aria-hidden="true" size={16} strokeWidth={1.75} /> {children}
        </span>
      </Botao>
      {erro != null && <Erro erro={erro} />}
    </span>
  );
}

function Exportacoes({ acao }: { acao: DetalheAcao }) {
  const podeExportar = usePode('exportar');
  const [aberta, setAberta] = useState<string | null>(acao.exportacoes[0]?.id ?? null);
  const detalhe = useCarga(
    () => (aberta ? api<DetalheExportacao>(`/exportacoes/${aberta}`) : Promise.resolve(null)),
    [aberta],
  );

  // Sem exportação, o próximo passo é a seção "Lote e exportação" logo acima: não repete o estado vazio.
  if (acao.exportacoes.length === 0) return null;

  return (
    <Secao id="exportacoes" titulo="Arquivos gerados">
      <p className="crm-nota">
        Um arquivo por texto (variação). Cada link de download vale 15 minutos, uma vez, só para você.
      </p>
      <div className="overflow-x-auto">
        <table className="crm-tabela">
          <thead>
            <tr>
              <th scope="col">Gerada</th>
              <th scope="col">Linhas</th>
              <th scope="col">Exceções</th>
              <th scope="col">Arquivos</th>
              <th scope="col">Disponível até</th>
              <th scope="col">
                <span className="sr-only">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {acao.exportacoes.map((e) => (
              <tr key={e.id}>
                <td>
                  {dataHora(e.criadoEm)}
                  <div className="crm-nota">{e.criadoPor}</div>
                </td>
                <td>{numero(e.linhas)}</td>
                <td>{numero(e.excecoes)}</td>
                <td>{e.arquivos}</td>
                <td>
                  {e.status === 'pronta' ? dataHora(e.expiraEm) : <span className="crm-selo">Arquivos removidos</span>}
                </td>
                <td className="flex flex-wrap justify-end gap-2">
                  <Botao type="button" secundario onClick={() => setAberta(aberta === e.id ? null : e.id)}>
                    {aberta === e.id ? 'Fechar' : 'Ver arquivos'}
                  </Botao>
                  {e.temFicha && (
                    <Link className="crm-btn crm-btn--sec" href={`/acoes/${acao.id}/ficha?exportacao=${e.id}`}>
                      Ficha de disparo
                    </Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {aberta && (
        <Estados carga={detalhe}>
          {(d) =>
            d && (
              <div className="crm-card grid gap-3">
                <strong>
                  {d.manifesto.contagens.conferencia ? 'Contagem conferida' : 'A contagem NÃO confere'}:{' '}
                  {numero(d.manifesto.contagens.entradas)} contatos = {numero(d.manifesto.contagens.linhas)} linhas +{' '}
                  {numero(d.manifesto.contagens.excecoes)} exceções
                </strong>
                <ul className="grid gap-2">
                  {d.arquivos.map((a, i) => (
                    <li key={a.sha256} className="flex flex-wrap items-center gap-3">
                      {podeExportar && a.disponivel && (
                        <BotaoBaixar caminho={`/exportacoes/${d.id}/arquivos/${i}/link`}>Baixar</BotaoBaixar>
                      )}
                      <span className="crm-texto-quebra">
                        {a.variacao && <span className="crm-selo">Variação {a.variacao}</span>} {a.nome}
                      </span>
                      <span className="crm-nota">
                        {numero(a.linhas)} linhas · {bytes(a.bytes)}
                      </span>
                    </li>
                  ))}
                  <li className="flex flex-wrap items-center gap-3">
                    {podeExportar && d.excecoes.disponivel && (
                      <BotaoBaixar caminho={`/exportacoes/${d.id}/arquivos/excecoes/link`}>Baixar</BotaoBaixar>
                    )}
                    <span className="crm-texto-quebra">{d.excecoes.nome}</span>
                    <span className="crm-nota">{numero(d.excecoes.linhas)} exceções (telefone e CPF mascarados)</span>
                  </li>
                </ul>
                {!d.disponivel && (
                  <p className="crm-nota">Os arquivos já foram removidos. Fica só o manifesto; gere uma nova exportação.</p>
                )}
                <details>
                  <summary className="crm-link">Detalhes técnicos (manifesto e SHA-256)</summary>
                  <ul className="grid gap-1">
                    {[...d.arquivos, d.excecoes].map((a) => (
                      <li key={a.sha256} className="crm-nota crm-texto-quebra">
                        {a.nome} · <code>{a.sha256}</code>
                      </li>
                    ))}
                  </ul>
                  <pre className="crm-nota crm-texto-quebra">{JSON.stringify(d.manifesto, null, 2)}</pre>
                </details>
              </div>
            )
          }
        </Estados>
      )}
    </Secao>
  );
}

function PainelResultados({ acao }: { acao: DetalheAcao }) {
  const carga = useCarga(() => api<Resultados>(`/acoes/${acao.id}/resultados`), [acao.id, acao.retornos.length]);
  // Só aparece depois do primeiro retorno: antes disso não há o que medir.
  if (acao.retornos.length === 0) return null;
  return (
    <Secao id="resultados" titulo="Resultados por texto">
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
    </Secao>
  );
}

function Retorno({ acao, recarregar }: { acao: DetalheAcao; recarregar: () => void }) {
  const pode = usePode('criar_acao');
  const d = useDisparo(acao, 'retorno', recarregar);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [colunas, setColunas] = useState({ colunaTelefone: '', colunaStatus: '', colunaResposta: '', colunaCpf: '' });

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (!arquivo) return;
    const form = new FormData();
    form.append('arquivo', arquivo);
    for (const [k, v] of Object.entries(colunas)) if (v.trim()) form.append(k, v.trim());
    void d.disparar(`/acoes/${acao.id}/retornos`, form);
  }

  return (
    <Secao id="retorno" titulo="Retorno do Kolmeya">
      <p className="crm-nota">
        Suba o relatório “Disparos” baixado do Kolmeya (ou outro CSV com telefone e status). “SAIR” e afins entram
        na lista de supressão e geram o arquivo de blacklist para subir no Kolmeya. O arquivo enviado é apagado
        depois de processado.
      </p>
      {pode && (
        <form className="grid gap-3 md:grid-cols-3 md:items-end" onSubmit={enviar}>
          <Entrada
            rotulo="Relatório (CSV, TXT ou XLSX)"
            type="file"
            accept=".csv,.txt,.xlsx,text/csv,text/plain"
            onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
            required
          />
          <Entrada
            rotulo="Coluna do telefone (opcional)"
            value={colunas.colunaTelefone}
            onChange={(e) => setColunas({ ...colunas, colunaTelefone: e.target.value })}
            placeholder="detecta sozinho"
          />
          <Entrada
            rotulo="Coluna do status (opcional)"
            value={colunas.colunaStatus}
            onChange={(e) => setColunas({ ...colunas, colunaStatus: e.target.value })}
            placeholder="detecta sozinho"
          />
          <Entrada
            rotulo="Coluna da resposta (opcional)"
            value={colunas.colunaResposta}
            onChange={(e) => setColunas({ ...colunas, colunaResposta: e.target.value })}
            placeholder="detecta sozinho"
          />
          <Entrada
            rotulo="Coluna do CPF (opcional)"
            value={colunas.colunaCpf}
            onChange={(e) => setColunas({ ...colunas, colunaCpf: e.target.value })}
            placeholder="detecta sozinho"
          />
          <Botao ocupado={d.rodando} disabled={!arquivo}>
            Importar retorno
          </Botao>
        </form>
      )}
      {d.job && <ProgressoJob job={d.job} />}
      {d.erro != null && <Erro erro={d.erro} />}
      {acao.retornos.length === 0 ? (
        !pode && (
          <Vazio compacto icone={FileUp} titulo="Nenhum retorno importado" acao={null}>
            Um Analista importa o relatório do Kolmeya.
          </Vazio>
        )
      ) : (
        <div className="overflow-x-auto">
          <table className="crm-tabela">
            <thead>
              <tr>
                <th scope="col">Arquivo</th>
                <th scope="col">Linhas</th>
                {(
                  ['entregue', 'nao_entregue', 'invalido', 'clique', 'resposta', 'opt_out'] as EventoRetorno[]
                ).map((e) => (
                  <th key={e} scope="col">
                    {ROTULO_EVENTO_RETORNO[e]}
                  </th>
                ))}
                <th scope="col">Opt-outs novos</th>
                <th scope="col">
                  <span className="sr-only">Blacklist</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {acao.retornos.map((r) => (
                <tr key={r.id}>
                  <td>
                    <span className="crm-texto-quebra">{r.nomeArquivo}</span>
                    <div className="crm-nota">{dataHora(r.criadoEm)}</div>
                    {r.resumo && <AvisosRetorno resumo={r.resumo} />}
                  </td>
                  {r.resumo ? (
                    <>
                      <td>{numero(r.resumo.linhas)}</td>
                      {(
                        [
                          'entregue',
                          'nao_entregue',
                          'invalido',
                          'clique',
                          'resposta',
                          'opt_out',
                        ] as EventoRetorno[]
                      ).map((e) => (
                        <td key={e}>{numero((r.resumo as ResumoRetorno).porEvento[e] ?? 0)}</td>
                      ))}
                      <td>{numero(r.resumo.optOutsNovos)}</td>
                      <td>
                        {r.blacklist?.disponivel && (
                          <BotaoBaixar caminho={`/retornos/${r.id}/blacklist/link`}>
                            Blacklist ({numero(r.blacklist.linhas)})
                          </BotaoBaixar>
                        )}
                      </td>
                    </>
                  ) : (
                    <td colSpan={9} className="crm-nota">
                      Processando…
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Secao>
  );
}

/** Item 5: mostra o que não foi reconhecido em vez de esconder. */
function AvisosRetorno({ resumo }: { resumo: ResumoRetorno }) {
  const desconhecidos = Object.entries(resumo.statusNaoReconhecidos ?? {});
  if (!desconhecidos.length && !resumo.cpfDivergente && !resumo.foraDoMailing) return null;
  return (
    <ul className="crm-nota grid gap-1">
      {desconhecidos.length > 0 && (
        <li className="text-estado-atencao-texto">
          Status não reconhecidos: {desconhecidos.map(([v, n]) => `“${v}” (${numero(n)})`).join(', ')}
        </li>
      )}
      {(resumo.cpfDivergente ?? 0) > 0 && <li>{numero(resumo.cpfDivergente)} com CPF diferente do enviado</li>}
      {resumo.foraDoMailing > 0 && <li>{numero(resumo.foraDoMailing)} telefone(s) fora do arquivo desta ação</li>}
    </ul>
  );
}

function Editar({ acao, aoSalvar }: { acao: DetalheAcao; aoSalvar: () => void }) {
  const inicial: ValoresAcao = {
    nome: acao.nome,
    fase: acao.fase,
    brandKitId: acao.brandKitId,
    segmentoId: acao.segmentoId,
    perfilId: acao.perfilId,
    variacoes: acao.variacoes.map((v) => v.fraseologiaId),
    regraTelefone: acao.regraTelefone,
    maxTelefones: acao.maxTelefones,
    estratificarPor: acao.estratificarPor,
    dataLimite: acao.dataLimite,
    link: acao.link,
    dataDisparo: acao.dataDisparo,
    horaInicio: acao.horaInicio,
    modoLote: acao.modoLote,
  };
  return (
    <details id="editar" className="crm-secao">
      <summary className="crm-h3 cursor-pointer">Editar ação</summary>
      <p className="crm-nota">
        Trocar o segmento descarta o snapshot atual. Exportações anteriores ficam com o manifesto delas.
      </p>
      <FormularioAcao
        inicial={inicial}
        rotuloBotao="Salvar alterações"
        salvar={async (v) => {
          await api(`/acoes/${acao.id}`, { metodo: 'PUT', corpo: v });
          aoSalvar();
        }}
      />
    </details>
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
          <div
            className="crm-faixa-credor"
            style={corCredor({ tipo: 'credor', cores: acao.credor.cores })}
            aria-hidden="true"
          />
          <Cabecalho
            sobrelinha={`Ação ${acao.codigo} · ${ROTULO_STATUS_ACAO[acao.status]}`}
            titulo=""
            destaque={acao.nome}
          >
            <Link className="crm-btn crm-btn--sec" href="/acoes">
              Voltar
            </Link>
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
            <span className={classeFase(acao.fase)}>{ROTULO_FASE[acao.fase]}</span>
            <span className="crm-chip-credor" style={corCredor({ tipo: 'credor', cores: acao.credor.cores })}>
              {acao.credor.nome}
            </span>
            <span className="crm-selo crm-selo--canal-sms">SMS</span>
            <span className="crm-nota">
              {ROTULO_REGRA_TELEFONE[acao.regraTelefone]}
              {acao.regraTelefone === 'todos_celulares' ? ` (até ${acao.maxTelefones})` : ''} · janela{' '}
              {acao.credor.janelaTexto}
              {acao.dataLimite ? ` · data limite ${data(acao.dataLimite)}` : ''}
              {acao.dataDisparo && acao.horaInicio ? ` · início ${data(acao.dataDisparo)} às ${acao.horaInicio}` : ''}
              {acao.credor.autorizadoAte ? ` · marca autorizada até ${data(acao.credor.autorizadoAte)}` : ''}
            </span>
          </div>
          {erro != null && <Erro erro={erro} />}
          <Publico acao={acao} recarregar={recarregar} />
          <Textos acao={acao} />
          <LoteEExportacao acao={acao} recarregar={recarregar} />
          <Exportacoes acao={acao} />
          <Retorno acao={acao} recarregar={recarregar} />
          <PainelResultados acao={acao} />
          {podeCriar && acao.status !== 'arquivada' && <Editar acao={acao} aoSalvar={recarregar} />}
        </>
      )}
    </Estados>
  );
}
