'use client';
// Assistente de ação: 4 passos curtos para CRIAR ou EDITAR. Retrato, conferência, arquivo e disparo ficam na
// página da ação (Etapa 1). Tipo de ação sem pré-seleção; só textos APROVADOS do credor entram.
import {
  descreverJanela,
  EtapaVencimento,
  faixaDoDia,
  horaDentroDaJanela,
  janelaEfetiva,
  ModoLote,
  ObjetivoAtivo,
  REGUA_ATIVO_PADRAO,
  reguaPadrao,
  ROTULO_ETAPA_VENCIMENTO,
  ROTULO_MODO_LOTE,
  ROTULO_OBJETIVO_ATIVO,
  ROTULO_REGRA_TELEFONE,
  ROTULO_TIPO_ACAO,
  ROTULOS_VARIACAO,
  TipoAcao,
  usaRegua,
  type AcaoEntrada,
  type DegrauRegua,
  type ProntidaoCredor,
  type RegraTelefone,
  type TextoDaAcao,
} from '@crm/contracts';
import { validarSmsDf01 } from '@crm/sms-counter';
import { CircleCheck, Palette, TriangleAlert, Users } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { exigidosPelosTextos, problemaDoLink } from '@/lib/preparo';
import { Botao, Caixa, Entrada, Selecao } from '@/app/_ui/campos';
import { Erro, Estados, useCarga, Vazio } from '@/app/_ui/estados';
import { EstudioTexto, type Prefixado } from '@/app/_ui/estudio-texto';
import { api, ErroHttp } from '@/lib/api';
import type { Perfil } from '@/lib/acoes';
import type { Fraseologia, KitResumo } from '@/lib/marcas';

interface ItemSegmento {
  id: string;
  nome: string;
}

export type ValoresAcao = Required<
  Omit<AcaoEntrada, 'tipo' | 'objetivo' | 'variacoes' | 'regua' | 'perfilId' | 'dataLimite' | 'link' | 'dataDisparo' | 'horaInicio'>
> & {
  tipo: TipoAcao | '';
  objetivo: ObjetivoAtivo | '';
  variacoes: TextoDaAcao[];
  regua: DegrauRegua[];
  perfilId: string | null;
  dataLimite: string | null;
  link: string | null;
  dataDisparo: string | null;
  horaInicio: string | null;
};

export const ACAO_VAZIA: ValoresAcao = {
  nome: '',
  tipo: '',
  objetivo: '',
  brandKitId: '',
  segmentoId: '',
  perfilId: null,
  variacoes: [],
  regua: [],
  regraTelefone: 'melhor_celular',
  maxTelefones: 1,
  estratificarPor: 'faixa_atraso',
  dataLimite: null,
  link: null,
  dataDisparo: null,
  horaInicio: null,
  modoLote: '1000_min',
};

/** O que vai para a API: campos de um tipo não vazam para o outro. */
export const corpoDaAcao = (v: ValoresAcao) => ({ ...v, objetivo: v.tipo === 'ativo' && v.objetivo ? v.objetivo : null });

const rotuloGrupo = (chave: string) =>
  ROTULO_ETAPA_VENCIMENTO[chave as EtapaVencimento] ??
  (chave.endsWith('+') ? `Acima de ${chave.slice(0, -1)} dias` : `${chave.replace('-', ' a ')} dias`);

const PASSOS = [
  { titulo: 'Público', explicacao: 'Para quem vai a mensagem: o credor e o segmento de clientes.' },
  { titulo: 'Mensagem', explicacao: 'O tipo de ação e os textos já aprovados. Dois textos na mesma etapa ou faixa fazem um teste A/B.' },
  { titulo: 'Disparo', explicacao: 'Quando começa e em que formato o arquivo sai para o Kolmeya.' },
  { titulo: 'Revisar', explicacao: 'Revise e salve. Na página da ação você faz o retrato, confere e gera o arquivo.' },
] as const;

/** Campo do erro da API → passo onde ele está. */
const PASSO_DO_CAMPO: Record<string, number> = {
  nome: 0,
  brandKitId: 0,
  segmentoId: 0,
  tipo: 1,
  objetivo: 1,
  regua: 1,
  variacoes: 1,
  perfilId: 2,
  dataDisparo: 2,
  horaInicio: 2,
  modoLote: 2,
  regraTelefone: 2,
  maxTelefones: 2,
  dataLimite: 2,
  link: 2,
};

function Contador({ texto }: { texto: string }) {
  const v = validarSmsDf01(texto);
  const ok = v.status === 'OK';
  return (
    <span className={`crm-nota ${ok ? '' : 'text-estado-barrado'}`}>
      {v.analise.unidades} de 160 caracteres no pior caso{ok ? '' : ` · ${v.problemas.map((p) => p.detalhe).join('; ')}`}
    </span>
  );
}

/** Passo 1: o que falta no credor para disparar, com o link para corrigir cada item. */
function CredorPronto({ kitId }: { kitId: string }) {
  const carga = useCarga(() => api<ProntidaoCredor>(`/acoes/prontidao-credor/${kitId}`), [kitId]);
  return (
    <div className="crm-card md:col-span-2">
      <strong>Credor pronto para disparo?</strong>
      <Estados carga={carga}>
        {(p) => (
          <div className="grid gap-2">
            <ul className="grid gap-1">
              {p.itens.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-2">
                  <span className={i.ok ? 'crm-selo crm-selo--ok' : 'crm-selo crm-selo--barrado'}>
                    <span className="crm-icone-texto">
                      {i.ok ? <CircleCheck aria-hidden="true" size={14} /> : <TriangleAlert aria-hidden="true" size={14} />}
                      {i.ok ? 'Ok' : 'Falta'}
                    </span>
                  </span>
                  <span>{i.titulo}</span>
                  {!i.ok && (
                    <>
                      <span className="crm-nota">{i.falta}</span>
                      <Link className="crm-link" href={i.href} target="_blank" rel="noopener">
                        Corrigir (nova aba)
                      </Link>
                    </>
                  )}
                </li>
              ))}
            </ul>
            {!p.pronto && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="crm-nota">Dá para salvar a ação assim; o arquivo só sai com tudo resolvido.</span>
                <button type="button" className="crm-link" onClick={() => void carga.recarregar()}>
                  Conferir de novo
                </button>
              </div>
            )}
          </div>
        )}
      </Estados>
    </div>
  );
}

/** "Gerar agora": o gerador num painel lateral, já preenchido, sem sair do assistente. */
function PainelGerar({ kits, inicial, aoSalvar, aoFechar }: { kits: KitResumo[]; inicial: Prefixado; aoSalvar: (codigo: string) => void; aoFechar: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="crm-painel-lateral" aria-label="Gerar texto" onClose={aoFechar}>
      <div className="grid gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="crm-h2">Gerar texto</h2>
          <button type="button" className="crm-btn crm-btn--sec crm-btn--sem-seta" onClick={() => ref.current?.close()}>
            Fechar
          </button>
        </div>
        <EstudioTexto kits={kits} inicial={inicial} enviarAoSalvar aoSalvar={aoSalvar} />
      </div>
    </dialog>
  );
}

export function FormularioAcao({
  inicial,
  rotuloBotao,
  salvar,
  passoInicial = 0,
}: {
  inicial: ValoresAcao;
  rotuloBotao: string;
  salvar: (v: ValoresAcao) => Promise<void>;
  passoInicial?: number;
}) {
  const [v, setV] = useState<ValoresAcao>(inicial);
  const [passo, setPasso] = useState(passoInicial);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);
  // Etapas (vencimentos) ou faixas (ativo) marcadas; no Ativo, "um texto para todas" não marca nenhuma.
  const [grupos, setGrupos] = useState<string[]>(() => [...new Set(inicial.variacoes.flatMap((x) => (x.grupo ? [x.grupo] : [])))]);
  const [porFaixa, setPorFaixa] = useState(() => inicial.tipo === 'ativo' && inicial.variacoes.some((x) => x.grupo));
  const [painel, setPainel] = useState<Prefixado | null>(null);
  const [aguardando, setAguardando] = useState<string[]>([]);
  const base = useCarga(
    () =>
      Promise.all([
        api<KitResumo[]>('/marcas'),
        api<ItemSegmento[]>('/segmentos'),
        api<Perfil[]>('/perfis-exportacao'),
      ]).then(([kits, segmentos, perfis]) => {
        // Perfil padrão (Kolmeya, 3 colunas) já escolhido numa ação nova: é um padrão do sistema, não um campo obrigatório.
        const padrao = perfis.find((p) => p.padrao);
        if (padrao && !inicial.perfilId && !v.perfilId) setV((x) => ({ ...x, perfilId: padrao.id }));
        return { kits: kits.filter((k) => k.tipo === 'credor' && !k.arquivado), segmentos, perfis };
      }),
    [],
  );
  const textos = useCarga(
    () =>
      v.brandKitId && v.tipo
        ? api<Fraseologia[]>(`/fraseologias?brandKitId=${v.brandKitId}&tipo=${v.tipo}&vigentes=1`)
        : Promise.resolve([] as Fraseologia[]),
    [v.brandKitId, v.tipo],
  );
  const mudar = (p: Partial<ValoresAcao>) => setV((x) => ({ ...x, ...p }));
  const campos = erro instanceof ErroHttp ? erro.campos : {};
  const escolhidos = v.variacoes
    .map((x) => textos.dados?.find((t) => t.id === x.fraseologiaId))
    .filter(Boolean) as Fraseologia[];
  const exigidos = exigidosPelosTextos(escolhidos.map((t) => t.texto));
  const regua: DegrauRegua[] = v.regua.length ? v.regua : v.tipo ? [...reguaPadrao(v.tipo)] : [];
  const porGrupo = v.tipo === 'vencimentos' || porFaixa;
  const opcoesDeGrupo: string[] =
    v.tipo === 'vencimentos' ? [...EtapaVencimento.options] : v.tipo === 'ativo' && porFaixa ? REGUA_ATIVO_PADRAO.map((d) => d.chave) : [];
  const slots: (string | null)[] = porGrupo ? opcoesDeGrupo.filter((g) => grupos.includes(g)) : v.tipo ? [null] : [];

  function marcarGrupo(chave: string, marcado: boolean) {
    setGrupos((g) => (marcado ? [...g, chave] : g.filter((x) => x !== chave)));
    if (!marcado) mudar({ variacoes: v.variacoes.filter((x) => x.grupo !== chave) });
  }
  function mudarDias(chave: string, campo: 'min' | 'max', valor: string) {
    mudar({
      regua: regua.map((d) =>
        d.chave === chave ? { ...d, [campo]: valor === '' ? (campo === 'max' ? null : 0) : Number(valor) } : d,
      ),
    });
  }

  function faltaNoPasso(n: number, kits: KitResumo[]): string | null {
    if (n === 0) {
      if (v.nome.trim().length < 2) return 'Dê um nome à ação.';
      if (!v.brandKitId) return 'Escolha o credor.';
      if (!v.segmentoId) return 'Escolha o segmento.';
    }
    if (n === 1) {
      if (!v.tipo) return 'Escolha o tipo de ação.';
      if (v.tipo === 'ativo' && !v.objetivo) return 'Escolha o objetivo.';
      if (porGrupo && slots.length === 0) return v.tipo === 'vencimentos' ? 'Marque pelo menos uma etapa.' : 'Marque pelo menos uma faixa de atraso.';
      const semTexto = slots.find((g) => !v.variacoes.some((x) => x.grupo === g));
      if (semTexto !== undefined) return semTexto ? `Escolha o texto de “${rotuloGrupo(semTexto)}”.` : 'Marque pelo menos um texto aprovado.';
    }
    if (n === 2) {
      if (Boolean(v.dataDisparo) !== Boolean(v.horaInicio)) return 'Informe a data e o horário de início juntos.';
      const kit = kits.find((k) => k.id === v.brandKitId);
      if (kit && v.dataDisparo && v.horaInicio && !horaDentroDaJanela(kit.janelaDisparo, v.dataDisparo, v.horaInicio))
        return 'O horário de início está fora da janela do credor nesse dia.';
      if (exigidos.dataLimite && !v.dataLimite) return 'O texto escolhido usa a data limite: informe a data.';
      if (exigidos.link && !v.link) return 'O texto escolhido usa link: informe o link.';
      const link = kit && problemaDoLink(v.link, kit.nome, kit.dominiosPermitidos);
      if (link) return link;
    }
    return null;
  }

  function irPara(n: number, kits: KitResumo[]) {
    for (let i = 0; i < n; i++) {
      const falta = faltaNoPasso(i, kits);
      if (falta) {
        setPasso(i);
        setAviso(falta);
        return;
      }
    }
    setAviso(null);
    setPasso(n);
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setErro(null);
    try {
      await salvar(v);
    } catch (x) {
      setErro(x);
      if (x instanceof ErroHttp) {
        const primeiro = Object.keys(x.campos).map((c) => PASSO_DO_CAMPO[c] ?? 3);
        if (primeiro.length) setPasso(Math.min(...primeiro));
      }
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Estados carga={base}>
      {({ kits, segmentos, perfis }) => {
        const kit = kits.find((k) => k.id === v.brandKitId);
        const janela = kit ? janelaEfetiva(kit.janelaDisparo) : [];
        const faixa = kit && v.dataDisparo ? faixaDoDia(kit.janelaDisparo, v.dataDisparo) : null;
        const perfil = perfis.find((p) => p.id === v.perfilId);
        // Item 10: o campo fica à vista quando o texto o exige; senão, é opcional em "Mais opções".
        const campoDataLimite = (
          <Entrada
            rotulo="Data limite da oferta"
            type="date"
            value={v.dataLimite ?? ''}
            onChange={(e) => mudar({ dataLimite: e.target.value || null })}
            required={exigidos.dataLimite}
            erro={campos.dataLimite}
          />
        );
        const campoLink = (
          <Entrada
            rotulo={exigidos.link ? 'Link da oferta' : 'Link (se o cliente não tiver um próprio)'}
            type="url"
            value={v.link ?? ''}
            onChange={(e) => mudar({ link: e.target.value || null })}
            required={exigidos.link}
            placeholder="https://"
            erro={(kit && problemaDoLink(v.link, kit.nome, kit.dominiosPermitidos)) || campos.link}
            ajuda={kit?.dominiosPermitidos.length ? `Só nos domínios: ${kit.dominiosPermitidos.join(', ')}` : 'O credor não tem domínio oficial cadastrado: sem link.'}
          />
        );
        return (
          <>
          <form className="grid gap-6" onSubmit={enviar} noValidate>
            <ol className="crm-passos" aria-label="Passos">
              {PASSOS.map((p, i) => (
                <li key={p.titulo}>
                  <button
                    type="button"
                    className="crm-passo"
                    aria-current={i === passo ? 'step' : undefined}
                    onClick={() => irPara(i, kits)}
                  >
                    <span className="crm-passo__num">{i + 1}</span> {p.titulo}
                  </button>
                </li>
              ))}
            </ol>

            <section className="crm-secao" aria-labelledby="passo-titulo">
              <h2 id="passo-titulo" className="crm-h2">
                {passo + 1}. {PASSOS[passo]!.titulo}
              </h2>
              <p className="crm-nota">{PASSOS[passo]!.explicacao}</p>

              {passo === 0 && (
                <div className="grid gap-3 md:grid-cols-2">
                  <Entrada
                    rotulo="Nome da ação"
                    value={v.nome}
                    onChange={(e) => mudar({ nome: e.target.value })}
                    required
                    erro={campos.nome}
                    placeholder="Ex.: Atraso 31–60 dezembro"
                  />
                  {kits.length === 0 ? (
                    <Vazio
                      compacto
                      icone={Palette}
                      titulo="Cadastre o credor"
                      acao={
                        <Link href="/marcas" className="crm-btn crm-btn--sec">
                          Abrir Marcas
                        </Link>
                      }
                    >
                      A ação precisa da marca do credor.
                    </Vazio>
                  ) : (
                    <Selecao
                      rotulo="Credor"
                      value={v.brandKitId}
                      onChange={(e) => mudar({ brandKitId: e.target.value, variacoes: [] })}
                      required
                      erro={campos.brandKitId}
                    >
                      <option value="">Escolha…</option>
                      {kits.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.nome}
                          {k.liberacao.liberada ? '' : ' (sem autorização: não exporta)'}
                        </option>
                      ))}
                    </Selecao>
                  )}
                  {segmentos.length === 0 ? (
                    <Vazio
                      compacto
                      icone={Users}
                      titulo="Crie o segmento"
                      acao={
                        <Link href="/segmentos/novo" className="crm-btn crm-btn--sec">
                          Novo segmento
                        </Link>
                      }
                    >
                      O segmento define o público da ação.
                    </Vazio>
                  ) : (
                    <Selecao
                      rotulo="Público (segmento)"
                      value={v.segmentoId}
                      onChange={(e) => mudar({ segmentoId: e.target.value })}
                      required
                      erro={campos.segmentoId}
                      ajuda={
                        v.segmentoId ? (
                          <Link href={`/segmentos/${v.segmentoId}`} target="_blank">
                            Ver a prévia do segmento
                          </Link>
                        ) : undefined
                      }
                    >
                      <option value="">Escolha…</option>
                      {segmentos.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.nome}
                        </option>
                      ))}
                    </Selecao>
                  )}
                  {v.brandKitId && <CredorPronto kitId={v.brandKitId} />}
                </div>
              )}

              {passo === 1 && (
                <div className="grid gap-4">
                  <div className="grid gap-3 md:grid-cols-2">
                    <Selecao
                      rotulo="Tipo de ação"
                      value={v.tipo}
                      onChange={(e) => {
                        mudar({ tipo: e.target.value as TipoAcao | '', objetivo: '', variacoes: [], regua: [] });
                        setGrupos([]);
                        setPorFaixa(false);
                      }}
                      required
                      erro={campos.tipo}
                      ajuda={v.tipo === 'vencimentos' ? 'Parcelas de acordo: antes, no dia e depois do vencimento.' : v.tipo === 'ativo' ? 'Dívida em atraso, com oferta.' : undefined}
                    >
                      <option value="">Escolha…</option>
                      {TipoAcao.options.map((t) => (
                        <option key={t} value={t}>
                          {ROTULO_TIPO_ACAO[t]}
                        </option>
                      ))}
                    </Selecao>
                    {v.tipo === 'ativo' && (
                      <Selecao
                        rotulo="Objetivo"
                        value={v.objetivo}
                        onChange={(e) => mudar({ objetivo: e.target.value as ObjetivoAtivo | '', variacoes: [] })}
                        required
                        erro={campos.objetivo}
                      >
                        <option value="">Escolha…</option>
                        {ObjetivoAtivo.options.map((o) => (
                          <option key={o} value={o}>
                            {ROTULO_OBJETIVO_ATIVO[o]}
                          </option>
                        ))}
                      </Selecao>
                    )}
                    {v.tipo === 'ativo' && (
                      <Selecao
                        rotulo="Textos"
                        value={porFaixa ? 'faixa' : 'todas'}
                        onChange={(e) => {
                          setPorFaixa(e.target.value === 'faixa');
                          setGrupos([]);
                          mudar({ variacoes: [] });
                        }}
                      >
                        <option value="todas">Um texto para todas as faixas</option>
                        <option value="faixa">Um texto por faixa de atraso</option>
                      </Selecao>
                    )}
                  </div>

                  {opcoesDeGrupo.length > 0 && (
                    <fieldset className="crm-card">
                      <legend className="crm-rotulo">{v.tipo === 'vencimentos' ? 'Etapas desta ação' : 'Faixas de atraso desta ação'}</legend>
                      <ul className="grid gap-2">
                        {opcoesDeGrupo.map((chave) => {
                          const d = regua.find((x) => x.chave === chave);
                          return (
                            <li key={chave} className="flex flex-wrap items-end gap-3">
                              <Caixa checked={grupos.includes(chave)} onChange={(e) => marcarGrupo(chave, e.target.checked)} rotulo={rotuloGrupo(chave)} />
                              {grupos.includes(chave) && d && (
                                <>
                                  <Entrada rotulo={`De (dias) · ${rotuloGrupo(chave)}`} type="number" value={d.min} onChange={(e) => mudarDias(chave, 'min', e.target.value)} />
                                  <Entrada rotulo={`Até (dias) · ${rotuloGrupo(chave)}`} type="number" value={d.max ?? ''} placeholder="sem limite" onChange={(e) => mudarDias(chave, 'max', e.target.value)} />
                                </>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                      <span className="crm-nota">
                        {v.tipo === 'vencimentos' && 'Dias de atraso negativos são antes do vencimento. '}
                        {usaRegua(v.tipo as TipoAcao, v.tipo === 'ativo' ? grupos : slots)
                          ? 'Cada cliente recebe o texto da faixa dos seus dias de atraso; quem fica fora é barrado.'
                          : 'Com uma etapa só, todos os clientes do público recebem o texto dela.'}
                      </span>
                      {campos.regua && <span className="crm-nota text-estado-barrado">{campos.regua}</span>}
                    </fieldset>
                  )}

                  {v.tipo && (v.tipo === 'vencimentos' || v.objetivo) && v.brandKitId && (
                    <Estados carga={textos}>
                      {(lista) => (
                        <div className="grid gap-4">
                          {slots.map((grupo) => {
                            const daqui = lista.filter((t) => (v.tipo === 'vencimentos' ? t.fase === grupo : t.objetivo === v.objetivo));
                            return (
                              <section key={grupo ?? 'todas'} className="grid gap-2" aria-label={grupo ? rotuloGrupo(grupo) : 'Textos'}>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <h3 className="crm-h3">{grupo ? rotuloGrupo(grupo) : 'Textos'}</h3>
                                  <button
                                    type="button"
                                    className="crm-btn crm-btn--sec"
                                    onClick={() =>
                                      setPainel({
                                        brandKitId: v.brandKitId,
                                        tipo: v.tipo,
                                        etapa: v.tipo === 'vencimentos' ? (grupo as EtapaVencimento) : '',
                                        objetivo: v.objetivo,
                                      })
                                    }
                                  >
                                    Gerar agora
                                  </button>
                                </div>
                                {daqui.length === 0 && (
                                  <p className="crm-nota">Nenhum texto aprovado aqui. Gere agora; outra pessoa da equipe precisa aprovar.</p>
                                )}
                                <ul className="grid gap-2">
                                  {daqui.map((t) => {
                                    const i = v.variacoes.findIndex((x) => x.fraseologiaId === t.id && x.grupo === grupo);
                                    return (
                                      <li key={t.id} className="crm-card">
                                        <Caixa
                                          checked={i >= 0}
                                          disabled={i < 0 && v.variacoes.length >= ROTULOS_VARIACAO.length}
                                          onChange={(e) =>
                                            mudar({
                                              variacoes: e.target.checked
                                                ? [...v.variacoes, { fraseologiaId: t.id, grupo }]
                                                : v.variacoes.filter((_, j) => j !== i),
                                            })
                                          }
                                          rotulo={
                                            <span className="grid gap-1">
                                              <strong>
                                                {i >= 0 && <span className="crm-selo">Variação {ROTULOS_VARIACAO[i]}</span>} {t.codigo} v{t.versao}
                                              </strong>
                                              <span className="crm-texto-quebra">{t.texto}</span>
                                              <Contador texto={t.texto} />
                                            </span>
                                          }
                                        />
                                      </li>
                                    );
                                  })}
                                </ul>
                              </section>
                            );
                          })}
                        </div>
                      )}
                    </Estados>
                  )}
                  {!v.brandKitId && <p className="crm-nota">Escolha o credor no passo 1 para ver os textos.</p>}
                  {aguardando.length > 0 && (
                    <p className="crm-nota" role="status">
                      Aguardando aprovação: {aguardando.join(', ')}. O texto aparece aqui depois de aprovado.{' '}
                      <button type="button" className="crm-link" onClick={() => void textos.recarregar()}>
                        Atualizar
                      </button>
                    </p>
                  )}
                  {campos.variacoes && <span className="crm-nota text-estado-barrado">{campos.variacoes}</span>}
                </div>
              )}

              {passo === 2 && (
                <div className="grid gap-4">
                  <p className="crm-nota">
                    Janela do credor (já limitada a 08:00–20:00): <strong>{kit ? descreverJanela(janela) : '—'}</strong>
                    {v.dataDisparo && (
                      <>
                        {' · '}nesse dia: <strong>{faixa ? `${faixa.inicio} às ${faixa.fim}` : 'sem disparo'}</strong>
                      </>
                    )}
                  </p>
                  <div className="grid gap-3 md:grid-cols-3">
                    <Entrada
                      rotulo="Data do disparo"
                      type="date"
                      value={v.dataDisparo ?? ''}
                      onChange={(e) => mudar({ dataDisparo: e.target.value || null })}
                      erro={campos.dataDisparo}
                    />
                    <Entrada
                      rotulo="Horário de início"
                      type="time"
                      value={v.horaInicio ?? ''}
                      onChange={(e) => mudar({ horaInicio: e.target.value || null })}
                      erro={campos.horaInicio}
                    />
                    <Selecao
                      rotulo="Ritmo de envio"
                      value={v.modoLote}
                      onChange={(e) => mudar({ modoLote: e.target.value as ModoLote })}
                    >
                      {ModoLote.options.map((m) => (
                        <option key={m} value={m}>
                          {ROTULO_MODO_LOTE[m]}
                        </option>
                      ))}
                    </Selecao>
                    <Selecao
                      rotulo="Formato do arquivo"
                      value={v.perfilId ?? ''}
                      onChange={(e) => mudar({ perfilId: e.target.value || null })}
                      erro={campos.perfilId}
                      ajuda={perfil?.aguardandoExemplo ? 'Formato a confirmar com um arquivo de exemplo do Kolmeya.' : undefined}
                    >
                      <option value="">Escolher depois</option>
                      {perfis.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nome}
                        </option>
                      ))}
                    </Selecao>
                  </div>
                  {(exigidos.dataLimite || exigidos.link) && (
                    <div className="grid gap-3 md:grid-cols-3">
                      {exigidos.dataLimite && campoDataLimite}
                      {exigidos.link && campoLink}
                    </div>
                  )}
                  <details className="crm-card">
                    <summary>Mais opções</summary>
                    <div className="mt-3 grid gap-3 md:grid-cols-3">
                      <Selecao
                        rotulo="Telefones por cliente"
                        value={v.regraTelefone}
                        onChange={(e) => {
                          const regra = e.target.value as RegraTelefone;
                          mudar({
                            regraTelefone: regra,
                            maxTelefones: regra === 'melhor_celular' ? 1 : Math.max(2, v.maxTelefones),
                          });
                        }}
                      >
                        {Object.entries(ROTULO_REGRA_TELEFONE).map(([k, r]) => (
                          <option key={k} value={k}>
                            {r}
                          </option>
                        ))}
                      </Selecao>
                      {v.regraTelefone === 'todos_celulares' && (
                        <Entrada
                          rotulo="Máximo de celulares por cliente"
                          type="number"
                          min={1}
                          max={5}
                          value={v.maxTelefones}
                          onChange={(e) => mudar({ maxTelefones: Number(e.target.value) })}
                          erro={campos.maxTelefones}
                        />
                      )}
                      <Selecao
                        rotulo="Divisão entre os textos"
                        value={v.estratificarPor}
                        onChange={(e) => mudar({ estratificarPor: e.target.value as ValoresAcao['estratificarPor'] })}
                      >
                        <option value="faixa_atraso">Equilibrada por faixa de atraso</option>
                        <option value="nenhum">Sorteio simples</option>
                      </Selecao>
                      {!exigidos.dataLimite && campoDataLimite}
                      {!exigidos.link && campoLink}
                    </div>
                  </details>
                </div>
              )}

              {passo === 3 && (
                <dl className="crm-resumo">
                  <dt>Nome</dt>
                  <dd>{v.nome || '—'}</dd>
                  <dt>Credor</dt>
                  <dd>{kit?.nome ?? '—'}</dd>
                  <dt>Público</dt>
                  <dd>{segmentos.find((s) => s.id === v.segmentoId)?.nome ?? '—'}</dd>
                  <dt>Tipo de ação</dt>
                  <dd>
                    {v.tipo ? ROTULO_TIPO_ACAO[v.tipo] : '—'}
                    {v.tipo === 'ativo' && v.objetivo ? ` · ${ROTULO_OBJETIVO_ATIVO[v.objetivo]}` : ''}
                    {slots.some(Boolean) ? ` · ${(slots.filter(Boolean) as string[]).map(rotuloGrupo).join(', ')}` : ''}
                  </dd>
                  <dt>Textos</dt>
                  <dd>
                    {escolhidos.length
                      ? escolhidos.map((t, i) => `${ROTULOS_VARIACAO[i]}: ${t.codigo}`).join(' · ')
                      : `${v.variacoes.length} escolhido(s)`}
                  </dd>
                  <dt>Início</dt>
                  <dd>
                    {v.dataDisparo && v.horaInicio
                      ? `${v.dataDisparo.split('-').reverse().join('/')} às ${v.horaInicio} · ${ROTULO_MODO_LOTE[v.modoLote]}`
                      : 'A definir'}
                  </dd>
                  <dt>Formato</dt>
                  <dd>{perfil?.nome ?? 'A definir'}</dd>
                </dl>
              )}
            </section>

            {aviso && (
              <p className="crm-nota text-estado-barrado" role="alert">
                {aviso}
              </p>
            )}
            {erro != null && <Erro erro={erro} />}
            <div className="flex flex-wrap items-center gap-3">
              {passo > 0 && (
                <button type="button" className="crm-btn crm-btn--sec crm-btn--sem-seta" onClick={() => irPara(passo - 1, kits)}>
                  Voltar
                </button>
              )}
              {passo < PASSOS.length - 1 ? (
                <button type="button" className="crm-btn" onClick={() => irPara(passo + 1, kits)}>
                  Continuar
                </button>
              ) : (
                <Botao ocupado={ocupado}>{rotuloBotao}</Botao>
              )}
              <span className="crm-nota">Tudo fica registrado na auditoria.</span>
            </div>
          </form>
            {painel && (
              <PainelGerar
                kits={kits}
                inicial={painel}
                aoSalvar={(codigo) => setAguardando((x) => [...new Set([...x, codigo])])}
                aoFechar={() => {
                  setPainel(null);
                  void textos.recarregar();
                }}
              />
            )}
          </>
        );
      }}
    </Estados>
  );
}
