'use client';
// Doc 04 §5/§7/§8.1: gera variações (IA só com placeholders), valida por código e salva com código obrigatório.
import { Fase, Objetivo, objetivoCombinaComFase, ROTULO_FASE, ROTULO_OBJETIVO, TOM_FASE } from '@crm/contracts';
import { transliterarPtBr } from '@crm/sms-counter';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Celular } from '@/app/_ui/celular';
import { AreaTexto, Botao, Entrada, Selecao } from '@/app/_ui/campos';
import { Aviso, Erro, Estados, SemPermissao, Sucesso, useCarga } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { api } from '@/lib/api';
import { classeValidacao, rotuloValidacao, type KitResumo, type Validacao } from '@/lib/marcas';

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
  contexto: { brandKitId: string; fase: Fase; segmentoId: string | null },
  inicial: Validacao | null,
  aoValores: (v: Record<string, string> | null) => void,
) {
  const [v, setV] = useState<Validacao | null>(inicial);
  useEffect(() => {
    if (!texto.trim() || !contexto.brandKitId || !contexto.fase) return setV(null);
    const t = setTimeout(() => {
      api<{ validacao: Validacao; valoresPiorCaso: Record<string, string> | null }>('/fraseologias/validar', { corpo: { ...contexto, texto } })
        .then((r) => {
          setV(r.validacao);
          aoValores(r.valoresPiorCaso);
        })
        .catch(() => setV(null));
    }, 400);
    return () => clearTimeout(t);
  }, [texto, contexto.brandKitId, contexto.fase, contexto.segmentoId]);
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
}: {
  v: Variacao;
  indice: number;
  selecionada: boolean;
  contexto: { brandKitId: string; fase: Fase; objetivo: Objetivo; segmentoId: string | null };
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
          <Link className="crm-link" href={`/fraseologia/${v.salva}`}>
            Salva: abrir
          </Link>
        ) : (
          <Botao type="button" ocupado={ocupado} disabled={!v.codigo.trim() || !v.texto.trim()} onClick={() => void salvar()}>
            Salvar rascunho
          </Botao>
        )}
      </div>
      {erro != null && <Erro erro={erro} />}
    </article>
  );
}

/** Contexto vindo do assistente da ação (?brandKitId=…&fase=…). Nada vem pré-selecionado sem isso (item 8). */
function daUrl(): { brandKitId: string; fase: Fase | '' } {
  if (typeof window === 'undefined') return { brandKitId: '', fase: '' };
  const q = new URLSearchParams(window.location.search);
  const fase = Fase.safeParse(q.get('fase'));
  return { brandKitId: q.get('brandKitId') ?? '', fase: fase.success ? fase.data : '' };
}

function Estudio({ kits }: { kits: KitResumo[] }) {
  // Item 20: só carteiras (kits de credor); o kit da assessoria não gera texto de cobrança.
  const ativos = kits.filter((k) => !k.arquivado && k.tipo === 'credor');
  const [inicial] = useState(daUrl);
  const [brandKitId, setBrandKitId] = useState(ativos.some((k) => k.id === inicial.brandKitId) ? inicial.brandKitId : '');
  const [fase, setFase] = useState<Fase | ''>(inicial.fase);
  const [objetivo, setObjetivo] = useState<Objetivo | ''>('');
  const [segmentoId, setSegmentoId] = useState('');
  const segmentos = useCarga(() => api<{ id: string; nome: string }[]>('/segmentos'), []);
  const [variacoes, setVariacoes] = useState<Variacao[]>([]);
  const [selecionada, setSelecionada] = useState(0);
  const [info, setInfo] = useState<RespostaGeracao | null>(null);
  // Mesmo pior caso que o validador do servidor usou (P38), para o celular não contradizer o selo.
  const [valores, setValores] = useState<Record<string, string> | null>(null);
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);
  const kit = ativos.find((k) => k.id === brandKitId);
  // Os campos obrigatórios começam vazios; os botões só liberam quando tudo foi escolhido.
  const contexto = useMemo(
    () => ({ brandKitId, fase: fase as Fase, objetivo: objetivo as Objetivo, segmentoId: segmentoId || null }),
    [brandKitId, fase, objetivo, segmentoId],
  );
  const pronto = Boolean(brandKitId && fase && objetivo);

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
    const { codigo } = await api<{ codigo: string }>(`/fraseologias/codigo-sugerido?fase=${fase}&brandKitId=${brandKitId}`).catch(() => ({
      codigo: '',
    }));
    setVariacoes([...variacoes, { texto: '', codigo, origem: 'manual', validacao: null }]);
    setSelecionada(variacoes.length);
  }

  const atual = variacoes[selecionada];

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px] items-start">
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
          <Selecao
            rotulo="Fase da régua"
            value={fase}
            onChange={(e) => setFase(e.target.value as Fase | '')}
            ajuda={fase ? `Tom: ${TOM_FASE[fase]}` : undefined}
            required
          >
            <option value="">Escolha…</option>
            {Fase.options.map((f) => (
              <option key={f} value={f}>
                {ROTULO_FASE[f]}
              </option>
            ))}
          </Selecao>
          <Selecao
            rotulo="Objetivo"
            value={objetivo}
            onChange={(e) => setObjetivo(e.target.value as Objetivo | '')}
            required
            ajuda={
              fase && objetivo && !objetivoCombinaComFase(objetivo, fase)
                ? `Atenção: “${ROTULO_OBJETIVO[objetivo]}” não combina com a fase ${ROTULO_FASE[fase]}.`
                : undefined
            }
          >
            <option value="">Escolha…</option>
            {Objetivo.options.map((o) => (
              <option key={o} value={o}>
                {ROTULO_OBJETIVO[o]}
              </option>
            ))}
          </Selecao>
          <Selecao rotulo="Segmento (define as variáveis disponíveis)" value={segmentoId} onChange={(e) => setSegmentoId(e.target.value)}>
            <option value="">Nenhum (variáveis padrão)</option>
            {(segmentos.dados ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.nome}
              </option>
            ))}
          </Selecao>
          <div className="md:col-span-2 flex flex-wrap gap-2">
            <Botao type="button" ocupado={ocupado} disabled={!pronto} onClick={() => void gerar()}>
              Gerar variações
            </Botao>
            <Botao type="button" secundario disabled={!pronto} onClick={() => void manual()}>
              Escrever à mão
            </Botao>
          </div>
          <p className="md:col-span-2 crm-nota">
            Depois de salvar, envie para aprovação: outra pessoa da equipe precisa aprovar o texto antes de ele entrar numa
            ação.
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
            aoSalvar={(id) => setVariacoes(variacoes.map((x, j) => (j === i ? { ...x, salva: id } : x)))}
            aoValores={setValores}
          />
        ))}
        {variacoes.some((v) => v.salva) && <Sucesso>Rascunho salvo. Envie para revisão na biblioteca.</Sucesso>}
      </div>

      <aside className="lg:sticky lg:top-16">
        <Celular texto={atual?.texto ?? ''} remetente={kit?.nome ?? 'Remetente'} valores={valores ?? undefined} />
      </aside>
    </div>
  );
}

export default function PaginaNovaFraseologia() {
  const pode = usePode('criar_acao');
  const kits = useCarga(() => api<KitResumo[]>('/marcas'), []);
  if (!pode) return <SemPermissao oQue="criar textos" />;
  return (
    <>
      <Cabecalho sobrelinha="Textos · SMS" titulo="Novo texto">
        <p className="crm-nota">
          <Link href="/fraseologia" className="crm-link">
            Voltar para a biblioteca
          </Link>{' '}
          · Contagem no pior caso feita por código: 1 SMS = 160 caracteres GSM-7, sem acento.
        </p>
      </Cabecalho>
      <Estados carga={kits}>{(k) => <Estudio kits={k} />}</Estados>
    </>
  );
}
