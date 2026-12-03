'use client';
// Assistente "Nova ação SMS" (item 27): 4 passos curtos, sem jargão. O mesmo componente edita a ação.
// Fase obrigatória e sem pré-seleção (item 8). Só textos APROVADOS do credor e da fase aparecem.
import {
  descreverJanela,
  Fase,
  faixaDoDia,
  horaDentroDaJanela,
  janelaEfetiva,
  ModoLote,
  ROTULO_FASE,
  ROTULO_MODO_LOTE,
  ROTULO_REGRA_TELEFONE,
  ROTULOS_VARIACAO,
  type AcaoEntrada,
  type RegraTelefone,
} from '@crm/contracts';
import { validarSmsDf01 } from '@crm/sms-counter';
import { MessageSquareText, Palette, Users } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { exigidosPelosTextos } from '@/lib/preparo';
import { Botao, Caixa, Entrada, Selecao } from '@/app/_ui/campos';
import { PrepararArquivo } from '@/app/_ui/acao/preparo';
import { Erro, Estados, useCarga, Vazio } from '@/app/_ui/estados';
import { api, ErroHttp } from '@/lib/api';
import type { Perfil } from '@/lib/acoes';
import type { Fraseologia, KitResumo } from '@/lib/marcas';

interface ItemSegmento {
  id: string;
  nome: string;
}

export type ValoresAcao = Required<
  Omit<AcaoEntrada, 'fase' | 'perfilId' | 'dataLimite' | 'link' | 'dataDisparo' | 'horaInicio'>
> & {
  fase: Fase | '';
  perfilId: string | null;
  dataLimite: string | null;
  link: string | null;
  dataDisparo: string | null;
  horaInicio: string | null;
};

export const ACAO_VAZIA: ValoresAcao = {
  nome: '',
  fase: '',
  brandKitId: '',
  segmentoId: '',
  perfilId: null,
  variacoes: [],
  regraTelefone: 'melhor_celular',
  maxTelefones: 1,
  estratificarPor: 'faixa_atraso',
  dataLimite: null,
  link: null,
  dataDisparo: null,
  horaInicio: null,
  modoLote: '1000_min',
};

const PASSOS = [
  { titulo: 'Público', explicacao: 'Para quem vai a mensagem: o credor e o segmento de clientes.' },
  { titulo: 'Mensagem', explicacao: 'A fase da cobrança e os textos já aprovados. Com mais de um texto, o público é dividido entre eles.' },
  { titulo: 'Disparo', explicacao: 'Quando começa e em que formato o arquivo sai para o Kolmeya.' },
  { titulo: 'Conferir e baixar', explicacao: 'Revise antes de salvar. Depois de salvar, gere o retrato do público, confira a qualidade e baixe o arquivo.' },
] as const;

/** No assistente de ação nova, o passo 4 faz tudo ali mesmo (item 27). */
const EXPLICACAO_PREPARO =
  'Revise e clique em salvar. O CRM faz o retrato do público, confere a qualidade, gera o arquivo e abre a ficha de disparo, tudo aqui, um depois do outro.';

/** Campo do erro da API → passo onde ele está. */
const PASSO_DO_CAMPO: Record<string, number> = {
  nome: 0,
  brandKitId: 0,
  segmentoId: 0,
  fase: 1,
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

export function FormularioAcao({
  inicial,
  rotuloBotao,
  salvar,
  preparar = false,
}: {
  inicial: ValoresAcao;
  rotuloBotao: string;
  /** Devolve o id da ação salva (usado quando `preparar` está ligado). */
  salvar: (v: ValoresAcao) => Promise<string | void>;
  /** Assistente de ação nova: o passo 4 salva e já prepara retrato, qualidade, arquivo e ficha. */
  preparar?: boolean;
}) {
  const [v, setV] = useState<ValoresAcao>(inicial);
  const [passo, setPasso] = useState(0);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);
  const [acaoId, setAcaoId] = useState<string | null>(null);
  const [rodada, setRodada] = useState(0);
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
      v.brandKitId && v.fase
        ? api<Fraseologia[]>(`/fraseologias?brandKitId=${v.brandKitId}&fase=${v.fase}&vigentes=1`)
        : Promise.resolve([] as Fraseologia[]),
    [v.brandKitId, v.fase],
  );
  const mudar = (p: Partial<ValoresAcao>) => setV((x) => ({ ...x, ...p }));
  const campos = erro instanceof ErroHttp ? erro.campos : {};
  const escolhidos = v.variacoes
    .map((id) => textos.dados?.find((t) => t.id === id))
    .filter(Boolean) as Fraseologia[];
  const exigidos = exigidosPelosTextos(escolhidos.map((t) => t.texto));

  function faltaNoPasso(n: number, kits: KitResumo[]): string | null {
    if (n === 0) {
      if (v.nome.trim().length < 2) return 'Dê um nome à ação.';
      if (!v.brandKitId) return 'Escolha o credor.';
      if (!v.segmentoId) return 'Escolha o segmento.';
    }
    if (n === 1) {
      if (!v.fase) return 'Escolha a fase da régua.';
      if (v.variacoes.length === 0) return 'Marque pelo menos um texto aprovado.';
    }
    if (n === 2) {
      if (Boolean(v.dataDisparo) !== Boolean(v.horaInicio)) return 'Informe a data e o horário de início juntos.';
      const kit = kits.find((k) => k.id === v.brandKitId);
      if (kit && v.dataDisparo && v.horaInicio && !horaDentroDaJanela(kit.janelaDisparo, v.dataDisparo, v.horaInicio))
        return 'O horário de início está fora da janela do credor nesse dia.';
      if (exigidos.dataLimite && !v.dataLimite) return 'O texto escolhido usa a data limite: informe a data.';
      if (exigidos.link && !v.link) return 'O texto escolhido usa link: informe o link.';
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
      const id = await salvar(v);
      if (preparar && id) {
        setAcaoId(id);
        setRodada((r) => r + 1);
      }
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
            erro={campos.link}
            ajuda={kit?.dominiosPermitidos.length ? `Só nos domínios: ${kit.dominiosPermitidos.join(', ')}` : 'O credor não tem domínio oficial cadastrado: sem link.'}
          />
        );
        return (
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
              <p className="crm-nota">
                {preparar && passo === PASSOS.length - 1 ? EXPLICACAO_PREPARO : PASSOS[passo]!.explicacao}
              </p>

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
                      rotulo="Segmento (público)"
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
                </div>
              )}

              {passo === 1 && (
                <div className="grid gap-4">
                  <div className="grid gap-3 md:grid-cols-2">
                    <Selecao
                      rotulo="Fase da régua"
                      value={v.fase}
                      onChange={(e) => mudar({ fase: e.target.value as Fase | '', variacoes: [] })}
                      required
                      erro={campos.fase}
                    >
                      <option value="">Escolha…</option>
                      {Fase.options.map((f) => (
                        <option key={f} value={f}>
                          {ROTULO_FASE[f]}
                        </option>
                      ))}
                    </Selecao>
                  </div>
                  {!v.fase ? null : (
                    <Estados
                      carga={textos}
                      vazio={
                        <Vazio
                          compacto
                          icone={MessageSquareText}
                          titulo="Nenhum texto aprovado para este credor e fase"
                          acao={
                            <Link
                              href={`/fraseologia/nova?brandKitId=${v.brandKitId}&fase=${v.fase}`}
                              className="crm-btn crm-btn--sec"
                              target="_blank"
                            >
                              Gerar texto
                            </Link>
                          }
                        >
                          Gere ou escreva o texto. Outra pessoa da equipe precisa aprovar antes de ele aparecer aqui.
                        </Vazio>
                      }
                    >
                      {(lista) => (
                        <>
                          <ul className="grid gap-2">
                            {lista.map((t) => {
                              const i = v.variacoes.indexOf(t.id);
                              return (
                                <li key={t.id} className="crm-card">
                                  <Caixa
                                    checked={i >= 0}
                                    disabled={i < 0 && v.variacoes.length >= ROTULOS_VARIACAO.length}
                                    onChange={(e) =>
                                      mudar({
                                        variacoes: e.target.checked
                                          ? [...v.variacoes, t.id]
                                          : v.variacoes.filter((x) => x !== t.id),
                                      })
                                    }
                                    rotulo={
                                      <span className="grid gap-1">
                                        <strong>
                                          {i >= 0 && <span className="crm-selo">Variação {ROTULOS_VARIACAO[i]}</span>}{' '}
                                          {t.codigo} v{t.versao}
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
                          <p className="crm-nota">
                            Falta um texto?{' '}
                            <Link href={`/fraseologia/nova?brandKitId=${v.brandKitId}&fase=${v.fase}`} target="_blank">
                              Gerar texto
                            </Link>{' '}
                            (outra pessoa precisa aprovar).
                          </p>
                        </>
                      )}
                    </Estados>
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
                  <dt>Segmento</dt>
                  <dd>{segmentos.find((s) => s.id === v.segmentoId)?.nome ?? '—'}</dd>
                  <dt>Fase</dt>
                  <dd>{v.fase ? ROTULO_FASE[v.fase] : '—'}</dd>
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
              {passo === 3 && preparar && acaoId && rodada > 0 && (
                <PrepararArquivo
                  key={rodada}
                  acaoId={acaoId}
                  kitId={v.brandKitId}
                  aoCorrigir={(n) => {
                    setAviso(null);
                    setPasso(n);
                  }}
                />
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
                <Botao ocupado={ocupado}>
                  {preparar ? (acaoId ? 'Salvar e preparar de novo' : 'Salvar e preparar arquivo') : rotuloBotao}
                </Botao>
              )}
              <span className="crm-nota">Tudo fica registrado na auditoria.</span>
            </div>
          </form>
        );
      }}
    </Estados>
  );
}
