'use client';
// Gerador de textos (doc 04 §5/§7): gera variações (IA só com placeholders), valida por código e salva com código
// obrigatório. Usado na tela "Novo texto" e no painel "Gerar agora" do assistente (Etapa 1, item 9).
import {
  EtapaVencimento,
  ObjetivoAtivo,
  ROTULO_ETAPA_VENCIMENTO,
  ROTULO_OBJETIVO_ATIVO,
  ROTULO_TIPO_ACAO,
  TipoAcao,
  TOM_FASE,
  variaveisDoTipo,
} from '@crm/contracts';
import { transliterarPtBr } from '@crm/sms-counter';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Celular } from '@/app/_ui/celular';
import { AreaTexto, Botao, Entrada, Selecao } from '@/app/_ui/campos';
import { Aviso, Erro, Sucesso } from '@/app/_ui/estados';
import { api } from '@/lib/api';
import { classeValidacao, rotuloValidacao, type KitResumo, type Validacao } from '@/lib/marcas';

interface Contexto {
  brandKitId: string;
  tipo: TipoAcao | '';
  etapa: EtapaVencimento | null;
  objetivo: ObjetivoAtivo | null;
}

const completo = (c: Contexto) => Boolean(c.brandKitId && c.tipo && (c.tipo === 'vencimentos' ? c.etapa : c.objetivo));

interface Variacao {
  texto: string;
  codigo: string;
  origem: 'ia' | 'manual';
  validacao: Validacao | null;
  salva?: string;
}

interface RespostaGeracao {
  provedor: string;
  tentativas: number;
  falhas: string[];
  variaveis: string[];
  valoresPiorCaso: Record<string, string> | null;
  variacoes: { texto: string; validacao: Validacao; codigoSugerido: string }[];
}

/** Revalida no servidor (regras do kit, ofertas vigentes, pior caso do tenant) 400 ms depois da última tecla. */
function useValidacaoServidor(
  texto: string,
  contexto: Contexto,
  inicial: Validacao | null,
  aoValores: (v: Record<string, string> | null) => void,
) {
  const [v, setV] = useState<Validacao | null>(inicial);
  useEffect(() => {
    if (!texto.trim() || !completo(contexto)) return setV(null);
    const t = setTimeout(() => {
      api<{ validacao: Validacao; valoresPiorCaso: Record<string, string> | null }>('/fraseologias/validar', { corpo: { ...contexto, texto } })
        .then((r) => {
          setV(r.validacao);
          aoValores(r.valoresPiorCaso);
        })
        .catch(() => setV(null));
    }, 400);
    return () => clearTimeout(t);
  }, [texto, contexto.brandKitId, contexto.tipo, contexto.etapa, contexto.objetivo]);
  return v;
}

function CartaoVariacao({
  v,
  indice,
  selecionada,
  contexto,
  aoMudar,
  aoSelecionar,
  aoSalvar,
  aoValores,
  enviarAoSalvar,
}: {
  enviarAoSalvar: boolean;
  v: Variacao;
  indice: number;
  selecionada: boolean;
  contexto: Contexto;
  aoMudar: (p: Partial<Variacao>) => void;
  aoSelecionar: () => void;
  aoSalvar: (id: string) => void;
  aoValores: (v: Record<string, string> | null) => void;
}) {
  const validacao = useValidacaoServidor(v.texto, contexto, v.validacao, aoValores);
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);

  async function salvar() {
    setOcupado(true);
    setErro(null);
    try {
      const r = await api<{ id: string }>('/fraseologias', { corpo: { ...contexto, codigo: v.codigo, texto: v.texto, origem: v.origem } });
      // No painel do assistente o texto já volta enviado para aprovação.
      if (enviarAoSalvar) await api(`/fraseologias/${r.id}/enviar`, { metodo: 'POST' });
      aoSalvar(r.id);
    } catch (e) {
      setErro(e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <article className="crm-card grid gap-2" aria-current={selecionada ? 'true' : undefined} style={selecionada ? { outline: 'var(--crm-borda) solid var(--crm-acao-fundo)' } : undefined}>
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <span className="crm-rotulo">
          Variação {indice + 1} · {v.origem === 'ia' ? 'IA' : 'manual'}
        </span>
        {validacao && <span className={classeValidacao(validacao)}>{rotuloValidacao(validacao)}</span>}
      </div>
      <AreaTexto
        rotulo="Texto (use {primeiro_nome}, {link}…; acentos são removidos)"
        rows={4}
        value={v.texto}
        disabled={Boolean(v.salva)}
        onChange={(e) => aoMudar({ texto: e.target.value })}
        onBlur={(e) => aoMudar({ texto: transliterarPtBr(e.target.value) })}
      />
      {validacao && (validacao.problemas.length > 0 || validacao.alertas.length > 0) && (
        <ul className="crm-lista crm-nota">
          {validacao.problemas.map((p, i) => (
            <li key={`p${i}`} className="text-estado-barrado">
              {p.status}: {p.detalhe}
            </li>
          ))}
          {validacao.alertas.map((a, i) => (
            <li key={`a${i}`}>Alerta: {a.detalhe}</li>
          ))}
        </ul>
      )}
      <div className="grid gap-2 md:grid-cols-[200px_auto_auto] items-end">
        <Entrada rotulo="Código (Cod_Modelo)" value={v.codigo} disabled={Boolean(v.salva)} onChange={(e) => aoMudar({ codigo: e.target.value.toUpperCase() })} required />
        <Botao type="button" secundario onClick={aoSelecionar}>
          Ver no celular
        </Botao>
        {v.salva ? (
          <Link className="crm-link" href={`/fraseologia/${v.salva}`} target={enviarAoSalvar ? '_blank' : undefined}>
            {enviarAoSalvar ? 'Enviado para aprovação: abrir' : 'Salva: abrir'}
          </Link>
        ) : (
          <Botao type="button" ocupado={ocupado} disabled={!v.codigo.trim() || !v.texto.trim()} onClick={() => void salvar()}>
            {enviarAoSalvar ? 'Salvar e enviar para aprovação' : 'Salvar rascunho'}
          </Botao>
        )}
      </div>
      {erro != null && <Erro erro={erro} />}
    </article>
  );
}

/** O que já vem escolhido (painel do assistente, ou link da biblioteca). */
export interface Prefixado {
  brandKitId?: string;
  tipo?: TipoAcao | '';
  etapa?: EtapaVencimento | '';
  objetivo?: ObjetivoAtivo | '';
}

export function EstudioTexto({
  kits,
  inicial = {},
  enviarAoSalvar = false,
  aoSalvar,
}: {
  kits: KitResumo[];
  inicial?: Prefixado;
  /** Painel "Gerar agora": salva e envia para aprovação de uma vez. */
  enviarAoSalvar?: boolean;
  aoSalvar?: (codigo: string) => void;
}) {
  // Item 20: só carteiras (kits de credor); o kit da assessoria não gera texto de cobrança.
  const ativos = kits.filter((k) => !k.arquivado && k.tipo === 'credor');
  const [brandKitId, setBrandKitId] = useState(ativos.some((k) => k.id === inicial.brandKitId) ? inicial.brandKitId! : '');
  const [tipo, setTipo] = useState<TipoAcao | ''>(inicial.tipo ?? '');
  const [etapa, setEtapa] = useState<EtapaVencimento | ''>(inicial.etapa ?? '');
  const [objetivo, setObjetivo] = useState<ObjetivoAtivo | ''>(inicial.objetivo ?? '');
  const [variacoes, setVariacoes] = useState<Variacao[]>([]);
  const [selecionada, setSelecionada] = useState(0);
  const [info, setInfo] = useState<RespostaGeracao | null>(null);
  // Mesmo pior caso que o validador do servidor usou (P38), para o celular não contradizer o selo.
  const [valores, setValores] = useState<Record<string, string> | null>(null);
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);
  const kit = ativos.find((k) => k.id === brandKitId);
  const contexto = useMemo<Contexto>(
    () => ({
      brandKitId,
      tipo,
      etapa: tipo === 'vencimentos' && etapa ? etapa : null,
      objetivo: tipo === 'ativo' && objetivo ? objetivo : null,
    }),
    [brandKitId, tipo, etapa, objetivo],
  );
  // Os campos obrigatórios começam vazios; os botões só liberam quando tudo foi escolhido.
  const pronto = completo(contexto);

  async function gerar() {
    setOcupado(true);
    setErro(null);
    try {
      const r = await api<RespostaGeracao>('/fraseologias/gerar', { corpo: { ...contexto, quantidade: 5 } });
      setInfo(r);
      setValores(r.valoresPiorCaso);
      setVariacoes(r.variacoes.map((x) => ({ texto: x.texto, codigo: x.codigoSugerido, origem: 'ia', validacao: x.validacao })));
      setSelecionada(0);
    } catch (e) {
      setErro(e);
    } finally {
      setOcupado(false);
    }
  }

  async function manual() {
    const q = new URLSearchParams({ brandKitId, tipo, ...(contexto.etapa ? { etapa: contexto.etapa } : {}), ...(contexto.objetivo ? { objetivo: contexto.objetivo } : {}) });
    const { codigo } = await api<{ codigo: string }>(`/fraseologias/codigo-sugerido?${q}`).catch(() => ({ codigo: '' }));
    setVariacoes([...variacoes, { texto: '', codigo, origem: 'manual', validacao: null }]);
    setSelecionada(variacoes.length);
  }

  const atual = variacoes[selecionada];

  return (
    <div className={enviarAoSalvar ? 'grid gap-6' : 'grid gap-6 lg:grid-cols-[1fr_340px] items-start'}>
      <div className="grid gap-4">
        <section className="crm-card grid gap-3 md:grid-cols-2">
          <Selecao rotulo="Credor" value={brandKitId} onChange={(e) => setBrandKitId(e.target.value)} required>
            <option value="">Escolha…</option>
            {ativos.map((k) => (
              <option key={k.id} value={k.id}>
                {k.nome}
              </option>
            ))}
          </Selecao>
          <Selecao rotulo="Tipo de ação" value={tipo} onChange={(e) => setTipo(e.target.value as TipoAcao | '')} required>
            <option value="">Escolha…</option>
            {TipoAcao.options.map((t) => (
              <option key={t} value={t}>
                {ROTULO_TIPO_ACAO[t]}
              </option>
            ))}
          </Selecao>
          {tipo === 'vencimentos' && (
            <Selecao rotulo="Etapa" value={etapa} onChange={(e) => setEtapa(e.target.value as EtapaVencimento | '')} ajuda={etapa ? `Tom: ${TOM_FASE[etapa]}` : undefined} required>
              <option value="">Escolha…</option>
              {EtapaVencimento.options.map((x) => (
                <option key={x} value={x}>
                  {ROTULO_ETAPA_VENCIMENTO[x]}
                </option>
              ))}
            </Selecao>
          )}
          {tipo === 'ativo' && (
            <Selecao rotulo="Objetivo" value={objetivo} onChange={(e) => setObjetivo(e.target.value as ObjetivoAtivo | '')} required>
              <option value="">Escolha…</option>
              {ObjetivoAtivo.options.map((o) => (
                <option key={o} value={o}>
                  {ROTULO_OBJETIVO_ATIVO[o]}
                </option>
              ))}
            </Selecao>
          )}
          {tipo && (
            <p className="md:col-span-2 crm-nota">
              Variáveis deste tipo: {variaveisDoTipo(tipo).map((x) => `{${x}}`).join(' ')}.{' '}
              {tipo === 'ativo' ? 'As ofertas vigentes do credor entram no texto.' : 'Lembrete de parcela não leva oferta.'}
            </p>
          )}
          <div className="md:col-span-2 flex flex-wrap gap-2">
            <Botao type="button" ocupado={ocupado} disabled={!pronto} onClick={() => void gerar()}>
              Gerar variações
            </Botao>
            <Botao type="button" secundario disabled={!pronto} onClick={() => void manual()}>
              Escrever à mão
            </Botao>
          </div>
          <p className="md:col-span-2 crm-nota">
            {enviarAoSalvar ? 'Ao salvar, o texto vai para aprovação.' : 'Depois de salvar, envie para aprovação.'} Outra pessoa da
            equipe precisa aprovar o texto antes de ele entrar numa ação.
          </p>
          <p className="md:col-span-2 crm-nota">A IA recebe só o contexto da marca e marcadores como {'{primeiro_nome}'}: nenhum dado de cliente sai da plataforma.</p>
        </section>

        {erro != null && <Erro erro={erro} />}
        {info && (
          <p className="crm-nota">
            Provedor: {info.provedor === 'fake' ? 'modelos de teste (sem IA)' : info.provedor} · {info.tentativas} tentativa{info.tentativas > 1 ? 's' : ''} · variáveis: {info.variaveis.map((x) => `{${x}}`).join(' ')}
          </p>
        )}
        {info && info.variacoes.filter((x) => x.validacao.status === 'OK').length < 3 && (
          <Aviso titulo="Menos de 3 variações aprovadas pelo validador">Ajuste o objetivo, as ofertas do kit ou escreva à mão.</Aviso>
        )}

        {variacoes.map((v, i) => (
          <CartaoVariacao
            key={i}
            v={v}
            indice={i}
            selecionada={i === selecionada}
            contexto={contexto}
            aoMudar={(p) => setVariacoes(variacoes.map((x, j) => (j === i ? { ...x, ...p } : x)))}
            aoSelecionar={() => setSelecionada(i)}
            enviarAoSalvar={enviarAoSalvar}
            aoSalvar={(id) => {
              setVariacoes(variacoes.map((x, j) => (j === i ? { ...x, salva: id } : x)));
              aoSalvar?.(v.codigo);
            }}
            aoValores={setValores}
          />
        ))}
        {variacoes.some((v) => v.salva) && (
          <Sucesso>{enviarAoSalvar ? 'Texto enviado para aprovação.' : 'Rascunho salvo. Envie para revisão na biblioteca.'}</Sucesso>
        )}
      </div>

      <aside className={enviarAoSalvar ? undefined : 'lg:sticky lg:top-16'}>
        <Celular texto={atual?.texto ?? ''} remetente={kit?.nome ?? 'Remetente'} valores={valores ?? undefined} />
      </aside>
    </div>
  );
}
