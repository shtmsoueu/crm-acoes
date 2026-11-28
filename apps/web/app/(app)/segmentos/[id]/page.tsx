'use client';
// Segmento: executar (prévia = contagem + funil + 20 linhas mascaradas), congelar snapshot,
// histórico de versões imutáveis e criação de nova versão.
import type { DefinicaoParametro, Funil as TFunil, JobPublico, LeadMascarado, ResultadoPreview, ResultadoValidacaoSql, ValoresParametros } from '@crm/contracts';
import { Layers } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Botao, Entrada, Selecao } from '@/app/_ui/campos';
import { Aviso, Carregando, Erro, Estados, Sucesso, useCarga, Vazio } from '@/app/_ui/estados';
import { EditorDefinicao, limparDefinicao, type Definicao, type TipoFonte } from '@/app/_ui/segmento/editor';
import { ErroDetalhado } from '@/app/_ui/segmento/erro';
import { Amostra, Funil } from '@/app/_ui/segmento/funil';
import { ProgressoJob } from '@/app/_ui/job';
import { usePode } from '@/app/_ui/sessao';
import { terminou, useJob } from '@/lib/jobs';
import { api } from '@/lib/api';
import { dataHora, numero, ROTULO_TIPO_CONEXAO } from '@/lib/rotulos';

interface Versao {
  id: string;
  numero: number;
  definicao: Definicao;
  comentario: string | null;
  criadoEm: string;
  criadoPor: string | null;
}
interface Segmento {
  id: string;
  nome: string;
  descricao: string | null;
  versaoAtual: number;
  conexaoId: string;
  conexaoNome: string;
  conexaoTipo: TipoFonte;
  colunasArquivo: string[] | null;
  versoes: Versao[];
}
interface ItemSnapshot {
  id: string;
  versao: number;
  total: number;
  truncado: boolean;
  parametros: ValoresParametros;
  criadoEm: string;
  criadoPor: string | null;
}
interface DetalheSnapshot extends ItemSnapshot {
  funil: TFunil;
  amostra: LeadMascarado[];
}

function converter(p: DefinicaoParametro, v: string): string | number | boolean | null {
  if (v === '') return null;
  if (p.tipo === 'inteiro' || p.tipo === 'decimal') return Number(v.replace(',', '.'));
  if (p.tipo === 'booleano') return v === 'true';
  return v;
}

function Resumo({ total, funil, truncado, limite }: { total: number; funil: TFunil; truncado: boolean; limite?: number }) {
  return (
    <>
      <div className="crm-grade-indicadores">
        <div className="crm-card crm-kpi--forte">
          <span className="crm-rotulo">Leads prontos</span>
          <span className="crm-numero">{numero(total)}</span>
        </div>
        <div className="crm-card">
          <span className="crm-rotulo">Extraídos</span>
          <span className="crm-numero">{numero(funil.entrada)}</span>
        </div>
        <div className="crm-card crm-kpi--suave">
          <span className="crm-rotulo">Descartados</span>
          <span className="crm-numero">{numero(funil.entrada - funil.saida)}</span>
        </div>
        <div className="crm-card">
          <span className="crm-rotulo">Aproveitamento</span>
          <span className="crm-numero">{funil.entrada ? `${Math.round((funil.saida / funil.entrada) * 100)}%` : '—'}</span>
        </div>
      </div>
      {truncado && (
        <Aviso titulo="Resultado cortado no limite do plano">
          A consulta parou em {numero(limite ?? funil.entrada)} linhas. Refine o SQL ou os filtros para não perder leads.
        </Aviso>
      )}
    </>
  );
}

function Executar({ seg, aoCongelar }: { seg: Segmento; aoCongelar: () => void }) {
  const podeExecutar = usePode('criar_acao');
  const [numeroVersao, setNumeroVersao] = useState(seg.versaoAtual);
  const versao = seg.versoes.find((v) => v.numero === numeroVersao) ?? seg.versoes[0]!;
  const [valores, setValores] = useState<Record<string, string>>({});
  const [resultado, setResultado] = useState<ResultadoPreview | null>(null);
  const [pedido, setPedido] = useState<JobPublico | null>(null);
  const job = useJob(pedido, (j) => {
    if (j.status === 'concluido') aoCongelar();
  });
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState<'previa' | 'snapshot' | null>(null);

  if (!podeExecutar) return <Aviso>Executar prévia e congelar snapshot exige o papel Analista, Admin ou Owner.</Aviso>;

  const corpo = () => ({
    versao: numeroVersao,
    parametros: Object.fromEntries(versao.definicao.parametros.map((p) => [p.nome, converter(p, valores[p.nome] ?? (p.padrao == null ? '' : String(p.padrao)))])),
  });

  async function previa(e: FormEvent) {
    e.preventDefault();
    setOcupado('previa');
    setErro(null);
    setPedido(null);
    try {
      setResultado(await api<ResultadoPreview>(`/segmentos/${seg.id}/previa`, { corpo: corpo() }));
    } catch (e) {
      setErro(e);
      setResultado(null);
    } finally {
      setOcupado(null);
    }
  }

  async function congelar() {
    setOcupado('snapshot');
    setErro(null);
    try {
      // O snapshot roda no worker: a API devolve o job e a tela acompanha o progresso.
      setPedido(await api<JobPublico>(`/segmentos/${seg.id}/snapshots`, { corpo: corpo() }));
    } catch (e) {
      setErro(e);
    } finally {
      setOcupado(null);
    }
  }

  return (
    <section className="crm-secao" aria-labelledby="executar">
      <h2 id="executar" className="crm-h2">
        Prévia do público
      </h2>
      <form className="grid gap-3 md:grid-cols-4 md:items-end" onSubmit={previa}>
        <Selecao
          rotulo="Versão"
          value={numeroVersao}
          onChange={(e) => {
            setNumeroVersao(Number(e.target.value));
            setResultado(null);
          }}
        >
          {seg.versoes.map((v) => (
            <option key={v.numero} value={v.numero}>
              v{v.numero}
              {v.numero === seg.versaoAtual ? ' (atual)' : ''}
            </option>
          ))}
        </Selecao>
        {versao.definicao.parametros.map((p) =>
          p.tipo === 'booleano' ? (
            <Selecao key={p.nome} rotulo={`:${p.nome}${p.obrigatorio ? ' *' : ''}`} value={valores[p.nome] ?? String(p.padrao ?? '')} onChange={(e) => setValores({ ...valores, [p.nome]: e.target.value })}>
              <option value="">—</option>
              <option value="true">Sim</option>
              <option value="false">Não</option>
            </Selecao>
          ) : (
            <Entrada
              key={p.nome}
              rotulo={`:${p.nome}${p.obrigatorio ? ' *' : ''}`}
              type={p.tipo === 'data' ? 'date' : 'text'}
              inputMode={p.tipo === 'inteiro' || p.tipo === 'decimal' ? 'decimal' : undefined}
              placeholder={p.padrao == null ? undefined : String(p.padrao)}
              value={valores[p.nome] ?? ''}
              onChange={(e) => setValores({ ...valores, [p.nome]: e.target.value })}
            />
          ),
        )}
        <Botao type="submit" ocupado={ocupado === 'previa'}>
          Gerar prévia
        </Botao>
      </form>
      {ocupado === 'previa' && <Carregando texto="Consultando a fonte e higienizando…" />}
      {erro != null && <ErroDetalhado erro={erro} />}
      {resultado && (
        <div className="grid gap-4">
          <Resumo total={resultado.total} funil={resultado.funil} truncado={resultado.truncado} limite={resultado.limiteLinhas} />
          <h3 className="crm-h3">Funil de higienização (v{resultado.versao})</h3>
          <Funil funil={resultado.funil} />
          <h3 className="crm-h3">Amostra mascarada ({numero(resultado.amostra.length)} de {numero(resultado.total)})</h3>
          <Amostra leads={resultado.amostra} />
          <div className="flex flex-wrap items-center gap-4">
            <Botao type="button" ocupado={ocupado === 'snapshot' || (job != null && !terminou(job))} onClick={() => void congelar()}>
              Congelar snapshot
            </Botao>
            <span className="crm-nota">Executa de novo e guarda o resultado com data e hora. Não pode ser alterado depois.</span>
          </div>
          {job && <ProgressoJob job={job} />}
          {job?.status === 'concluido' && <Sucesso>Snapshot criado com {numero((job.resultado as { total: number }).total)} leads.</Sucesso>}
        </div>
      )}
    </section>
  );
}

function Snapshots({ segId, versaoCarga }: { segId: string; versaoCarga: number }) {
  const carga = useCarga(() => api<ItemSnapshot[]>(`/segmentos/${segId}/snapshots`), [segId, versaoCarga]);
  const [aberto, setAberto] = useState<string | null>(null);
  const detalhe = useCarga(() => (aberto ? api<DetalheSnapshot>(`/snapshots/${aberto}`) : Promise.resolve(null)), [aberto]);

  return (
    <section className="crm-secao" aria-labelledby="snapshots">
      <h2 id="snapshots" className="crm-h2">
        Snapshots
      </h2>
      <Estados
        carga={carga}
        vazio={
          <Vazio
            icone={Layers}
            titulo="Nenhum snapshot"
            acao={
              <a href="#executar" className="crm-btn crm-btn--sec">
                Gerar prévia
              </a>
            }
          >
            Gere a prévia e congele o resultado para registrar “para quem foi enviado”.
          </Vazio>
        }
      >
        {(lista) => (
          <div className="overflow-x-auto">
            <table className="crm-tabela">
              <thead>
                <tr>
                  <th scope="col">Quando</th>
                  <th scope="col">Versão</th>
                  <th scope="col">Leads</th>
                  <th scope="col">Parâmetros</th>
                  <th scope="col">Por</th>
                  <th scope="col">
                    <span className="sr-only">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {lista.map((s) => (
                  <tr key={s.id}>
                    <td>{dataHora(s.criadoEm)}</td>
                    <td>v{s.versao}</td>
                    <td>
                      {numero(s.total)}
                      {s.truncado && <span className="crm-selo crm-selo--atencao ml-2">cortado</span>}
                    </td>
                    <td className="crm-nota">
                      {Object.entries(s.parametros ?? {})
                        .map(([k, v]) => `:${k}=${String(v)}`)
                        .join(' ') || '—'}
                    </td>
                    <td>{s.criadoPor ?? '—'}</td>
                    <td>
                      <button type="button" className="crm-link" onClick={() => setAberto(aberto === s.id ? null : s.id)}>
                        {aberto === s.id ? 'Fechar' : 'Ver'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Estados>
      {aberto && (
        <Estados carga={detalhe}>
          {(d) =>
            d && (
              <div className="grid gap-4">
                <Resumo total={d.total} funil={d.funil} truncado={d.truncado} />
                <Funil funil={d.funil} />
                <Amostra leads={d.amostra} />
              </div>
            )
          }
        </Estados>
      )}
    </section>
  );
}

function NovaVersao({ seg, aoCriar }: { seg: Segmento; aoCriar: () => void }) {
  const atual = seg.versoes.find((v) => v.numero === seg.versaoAtual)!;
  const ehBanco = seg.conexaoTipo !== 'arquivo';
  const [definicao, setDefinicao] = useState<Definicao>(atual.definicao);
  const [comentario, setComentario] = useState('');
  const [sqlValido, setSqlValido] = useState(!ehBanco);
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);
  // Para bancos, as colunas vêm da validação do SQL salvo (o editor libera o mapeamento após validar).
  const colunas = useCarga(
    () =>
      ehBanco
        ? api<ResultadoValidacaoSql>('/sql/validar', { corpo: { sql: atual.definicao.sql ?? '', dialeto: seg.conexaoTipo } }).then((r) => {
            setSqlValido(r.ok);
            return r.ok ? r.colunas : [];
          })
        : Promise.resolve(seg.colunasArquivo ?? []),
    [atual.id],
  );

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!sqlValido) {
      setErro(new Error('Valide o SQL antes de salvar.'));
      return;
    }
    setOcupado(true);
    setErro(null);
    try {
      await api(`/segmentos/${seg.id}/versoes`, { corpo: { definicao: limparDefinicao(definicao), comentario: comentario || undefined } });
      setComentario('');
      aoCriar();
    } catch (e) {
      setErro(e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form className="grid gap-4" onSubmit={salvar} noValidate>
      <Estados carga={colunas}>
        {(cols) => <EditorDefinicao tipo={seg.conexaoTipo} colunasIniciais={cols} valor={definicao} aoMudar={setDefinicao} aoValidar={setSqlValido} />}
      </Estados>
      <Entrada rotulo="O que mudou (opcional)" value={comentario} onChange={(e) => setComentario(e.target.value)} />
      {erro != null && <ErroDetalhado erro={erro} />}
      <Botao type="submit" ocupado={ocupado}>
        Salvar como v{seg.versaoAtual + 1}
      </Botao>
    </form>
  );
}

export default function DetalheSegmento() {
  const { id } = useParams<{ id: string }>();
  const podeEditar = usePode('criar_acao');
  const carga = useCarga(() => api<Segmento>(`/segmentos/${id}`), [id]);
  const [editando, setEditando] = useState(false);
  const [contadorSnap, setContadorSnap] = useState(0);
  const [aviso, setAviso] = useState<string | null>(null);

  if (carga.erro) return <Erro erro={carga.erro} tentarDeNovo={carga.recarregar} />;
  if (!carga.dados) return <Carregando />;
  const seg = carga.dados;

  return (
    <>
      <Cabecalho sobrelinha={`Segmento · v${seg.versaoAtual}`} titulo="" destaque={seg.nome}>
        <Link className="crm-btn crm-btn--sec" href="/segmentos">
          Voltar
        </Link>
      </Cabecalho>
      <p className="crm-nota">
        Fonte: {seg.conexaoNome} ({ROTULO_TIPO_CONEXAO[seg.conexaoTipo]}){seg.descricao ? ` · ${seg.descricao}` : ''}
      </p>
      {aviso && <Sucesso>{aviso}</Sucesso>}

      <Executar key={seg.versaoAtual} seg={seg} aoCongelar={() => setContadorSnap((n) => n + 1)} />
      <Snapshots segId={seg.id} versaoCarga={contadorSnap} />

      <section className="crm-secao" aria-labelledby="versoes">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="versoes" className="crm-h2">
            Versões
          </h2>
          {podeEditar && !editando && (
            <Botao type="button" secundario onClick={() => setEditando(true)}>
              Criar nova versão
            </Botao>
          )}
        </div>
        <p className="crm-nota">Toda alteração vira uma versão nova; as anteriores não mudam e continuam executáveis.</p>
        <div className="overflow-x-auto">
          <table className="crm-tabela">
            <thead>
              <tr>
                <th scope="col">Versão</th>
                <th scope="col">Comentário</th>
                <th scope="col">Parâmetros</th>
                <th scope="col">Por</th>
                <th scope="col">Quando</th>
              </tr>
            </thead>
            <tbody>
              {seg.versoes.map((v) => (
                <tr key={v.id}>
                  <td>
                    v{v.numero}
                    {v.numero === seg.versaoAtual && <span className="crm-selo crm-selo--ok ml-2">atual</span>}
                  </td>
                  <td>{v.comentario ?? '—'}</td>
                  <td className="crm-nota">{v.definicao.parametros.map((p) => `:${p.nome}`).join(' ') || '—'}</td>
                  <td>{v.criadoPor ?? '—'}</td>
                  <td>{dataHora(v.criadoEm)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {editando && (
          <div className="grid gap-3">
            <h3 className="crm-h3">Nova versão (a partir da v{seg.versaoAtual})</h3>
            <NovaVersao
              seg={seg}
              aoCriar={() => {
                setEditando(false);
                setAviso(`Versão v${seg.versaoAtual + 1} criada.`);
                void carga.recarregar();
              }}
            />
            <button type="button" className="crm-link w-fit" onClick={() => setEditando(false)}>
              Cancelar
            </button>
          </div>
        )}
      </section>
    </>
  );
}
