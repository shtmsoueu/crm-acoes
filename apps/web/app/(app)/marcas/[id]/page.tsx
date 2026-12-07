'use client';
// Doc 03 §6/§6.1: editor do Brand Kit (identidade, autorização, regras verbais, ofertas, canais e logo).
import { descreverJanela, RAIOS_BLOCO, ROTULO_STATUS_MARCA, SIGLA_DIA, type FaixaJanela, ROTULO_TIPO_CANAL, ROTULO_TIPO_OFERTA, TipoCanal, TipoOferta, hojeBr, type RegraVerbal, type StatusMarca } from '@crm/contracts';
import { MINIMO_TEXTO_AA, razaoContraste } from '@crm/ui';
import tokens from '@crm/ui/tokens.json';
import Link from 'next/link';
import { BookText, Clock, Palette, ShieldCheck, Smartphone, Tag } from 'lucide-react';
import { use, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { AreaTexto, Botao, Entrada, Selecao } from '@/app/_ui/campos';
import { Aviso, Erro, Estados, Sucesso, useCarga, Vazio } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { api, BASE, ErroHttp } from '@/lib/api';
import { classeSituacao, corCredor, data, ROTULO_SITUACAO, type KitCompleto } from '@/lib/marcas';

const BRANCO = tokens.primitivo.neutro.branco;
const TINTA = tokens.primitivo.neutro.tinta;
const lista = (s: string) =>
  s
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

/** Envia, mostra erro/sucesso e atualiza o kit com a resposta. */
function useEnvio(aoAtualizar: (k: KitCompleto) => void) {
  const [erro, setErro] = useState<unknown>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  async function enviar(fn: () => Promise<KitCompleto | undefined>, mensagem: string) {
    setOcupado(true);
    setErro(null);
    setOk(null);
    try {
      const k = await fn();
      if (k) aoAtualizar(k);
      setOk(mensagem);
      return true;
    } catch (e) {
      setErro(e instanceof ErroHttp && Object.keys(e.campos).length ? new Error(`${e.message} ${Object.values(e.campos).join(' ')}`) : e);
      return false;
    } finally {
      setOcupado(false);
    }
  }
  const retorno = (
    <>
      {erro != null && <Erro erro={erro} />}
      {ok && <Sucesso>{ok}</Sucesso>}
    </>
  );
  return { enviar, ocupado, retorno };
}

function Secao({ titulo, children, ajuda }: { titulo: string; ajuda?: ReactNode; children: ReactNode }) {
  return (
    <section className="crm-card grid gap-3">
      <h2 className="crm-h3">{titulo}</h2>
      {ajuda && <p className="crm-nota">{ajuda}</p>}
      {children}
    </section>
  );
}

// ---------- Identidade ----------

function Identidade({ kit, pode, aoAtualizar }: { kit: KitCompleto; pode: boolean; aoAtualizar: (k: KitCompleto) => void }) {
  const [f, setF] = useState(kit);
  const [cores, setCores] = useState(Object.entries(kit.cores));
  const [proibidas, setProibidas] = useState(kit.palavrasProibidas.join(', '));
  const [dominios, setDominios] = useState(kit.dominiosPermitidos.join(', '));
  const [janela, setJanela] = useState<FaixaJanela[]>(kit.janelaDisparo);
  const { enviar, ocupado, retorno } = useEnvio(aoAtualizar);
  useEffect(() => {
    setF(kit);
    setCores(Object.entries(kit.cores));
    setJanela(kit.janelaDisparo);
  }, [kit]);
  const mudar = (p: Partial<KitCompleto>) => setF({ ...f, ...p });
  const nulo = (s: string | null) => (s?.trim() ? s.trim() : null);

  function salvar(e: FormEvent) {
    e.preventDefault();
    void enviar(
      () =>
        api<KitCompleto>(`/marcas/${kit.id}`, {
          metodo: 'PUT',
          corpo: {
            tipo: kit.tipo,
            nome: f.nome,
            cores: Object.fromEntries(cores.filter(([n]) => n.trim()).map(([n, c]) => [n.trim(), c.trim()])),
            fonte: nulo(f.fonte),
            assinaturaPosicao: f.assinaturaPosicao,
            tomVoz: nulo(f.tomVoz),
            palavrasProibidas: lista(proibidas),
            assinaturaPadrao: nulo(f.assinaturaPadrao),
            dominiosPermitidos: lista(dominios),
            diretrizFotografia: nulo(f.diretrizFotografia),
            regraLogo: nulo(f.regraLogo),
            raioBloco: f.raioBloco,
            statusMarca: f.statusMarca,
            observacao: nulo(f.observacao),
            janelaDisparo: janela,
            prefixoCodigo: kit.tipo === 'credor' ? nulo(f.prefixoCodigo ?? null)?.toUpperCase() ?? null : null,
          },
        }),
      'Brand Kit salvo.',
    );
  }

  return (
    <Secao titulo="Identidade" ajuda="As cores do credor só aparecem na faixa de contexto, no chip e nas peças; nunca em botões ou menus do sistema.">
      <form onSubmit={salvar} className="grid gap-3">
        <fieldset disabled={!pode} className="grid gap-3 md:grid-cols-2">
          <Entrada rotulo="Nome" value={f.nome} onChange={(e) => mudar({ nome: e.target.value })} required />
          {kit.tipo === 'credor' && (
            <Entrada
              rotulo="Prefixo da carteira no código do texto"
              value={f.prefixoCodigo ?? ''}
              onChange={(e) => mudar({ prefixoCodigo: e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) })}
              maxLength={3}
              placeholder="Ex.: S, C, AR, TW"
              ajuda={`De 1 a 3 letras, único na empresa. Os códigos ficam ${f.prefixoCodigo || 'S'}-ATR-01, ${f.prefixoCodigo || 'S'}-ATR-02…`}
            />
          )}
          <Selecao rotulo="Status do kit" value={f.statusMarca} onChange={(e) => mudar({ statusMarca: e.target.value as StatusMarca })}>
            {Object.entries(ROTULO_STATUS_MARCA).map(([v, r]) => (
              <option key={v} value={v}>
                {r}
              </option>
            ))}
          </Selecao>
          <Entrada rotulo="Fonte" value={f.fonte ?? ''} onChange={(e) => mudar({ fonte: e.target.value })} />
          <Selecao rotulo="Assinatura da assessoria" value={f.assinaturaPosicao ?? 'topo'} onChange={(e) => mudar({ assinaturaPosicao: e.target.value as 'topo' | 'rodape' })}>
            <option value="topo">No topo</option>
            <option value="rodape">No rodapé</option>
          </Selecao>
          <Selecao rotulo="Raio dos blocos (e-mail)" value={f.raioBloco} onChange={(e) => mudar({ raioBloco: Number(e.target.value) as 16 | 24 | 32 })}>
            {RAIOS_BLOCO.map((r) => (
              <option key={r} value={r}>
                {r} px
              </option>
            ))}
          </Selecao>
          <Entrada rotulo="Assinatura padrão" value={f.assinaturaPadrao ?? ''} onChange={(e) => mudar({ assinaturaPadrao: e.target.value })} />
          <AreaTexto rotulo="Tom de voz" rows={3} value={f.tomVoz ?? ''} onChange={(e) => mudar({ tomVoz: e.target.value })} />
          <AreaTexto rotulo="Palavras proibidas (separe por vírgula)" rows={3} value={proibidas} onChange={(e) => setProibidas(e.target.value)} />
          <Entrada rotulo="Domínios de link permitidos (vírgula)" value={dominios} onChange={(e) => setDominios(e.target.value)} placeholder="negocie.exemplo.com.br" />
          <Entrada rotulo="Regra de uso do logo" value={f.regraLogo ?? ''} onChange={(e) => mudar({ regraLogo: e.target.value })} />
          <AreaTexto rotulo="Diretriz de fotografia" rows={2} value={f.diretrizFotografia ?? ''} onChange={(e) => mudar({ diretrizFotografia: e.target.value })} />
          <AreaTexto rotulo="Observação" rows={2} value={f.observacao ?? ''} onChange={(e) => mudar({ observacao: e.target.value })} />
        </fieldset>

        <fieldset disabled={!pode} className="grid gap-2">
          <legend className="crm-rotulo">Cores</legend>
          {cores.length === 0 && (
            <Vazio
              compacto
              icone={Palette}
              titulo="Nenhuma cor cadastrada"
              acao={
                pode ? (
                  <Botao type="button" secundario onClick={() => setCores([['primaria', '']])}>
                    Adicionar cor
                  </Botao>
                ) : null
              }
            >
              Sem cor, a faixa de contexto e o chip do credor usam o neutro do sistema.
            </Vazio>
          )}
          {cores.map(([nome, cor], i) => {
            const valida = /^#[0-9A-Fa-f]{6}$/.test(cor);
            const cBranco = valida ? razaoContraste(cor, BRANCO) : 0;
            const cTinta = valida ? razaoContraste(cor, TINTA) : 0;
            return (
              <div key={i} className="grid gap-2 md:grid-cols-[160px_140px_1fr_auto] items-end">
                <Entrada rotulo="Nome" value={nome} onChange={(e) => setCores(cores.map((x, j) => (j === i ? [e.target.value, x[1]] : x)))} />
                <Entrada rotulo="Hex" value={cor} onChange={(e) => setCores(cores.map((x, j) => (j === i ? [x[0], e.target.value] : x)))} />
                <p className="crm-nota">
                  {valida && (
                    <>
                      <span className="crm-chip-credor" style={{ '--crm-credor-cor': cor } as React.CSSProperties}>
                        amostra
                      </span>{' '}
                      Contraste com branco {cBranco.toFixed(1)}:1 · com texto escuro {cTinta.toFixed(1)}:1
                      {Math.max(cBranco, cTinta) < MINIMO_TEXTO_AA && <strong className="text-estado-barrado"> · Não use como fundo de texto (abaixo de 4,5:1).</strong>}
                      {cBranco < MINIMO_TEXTO_AA && cTinta >= MINIMO_TEXTO_AA && <span> · Texto sobre ela deve ser escuro.</span>}
                    </>
                  )}
                  {!valida && cor && <span className="text-estado-barrado">Use #RRGGBB.</span>}
                </p>
                <Botao type="button" secundario onClick={() => setCores(cores.filter((_, j) => j !== i))}>
                  Remover
                </Botao>
              </div>
            );
          })}
          <div>
            <Botao type="button" secundario onClick={() => setCores([...cores, ['', '']])}>
              Adicionar cor
            </Botao>
          </div>
        </fieldset>

        <JanelaDisparo janela={janela} pode={pode} aoMudar={setJanela} />

        {pode && (
          <div>
            <Botao ocupado={ocupado}>Salvar identidade</Botao>
          </div>
        )}
        {retorno}
      </form>
    </Secao>
  );
}

// ---------- Autorização ----------

function Autorizacoes({ kit, pode, aoAtualizar }: { kit: KitCompleto; pode: boolean; aoAtualizar: (k: KitCompleto) => void }) {
  const vazio = { contrato: '', responsavel: '', assinadaEm: hojeBr(), vigenciaInicio: hojeBr(), vigenciaFim: '', observacao: '' };
  const [f, setF] = useState(vazio);
  const { enviar, ocupado, retorno } = useEnvio(aoAtualizar);

  if (kit.tipo === 'tenant') {
    return (
      <Secao titulo="Autorização de uso">
        <p className="crm-nota">É a marca da própria assessoria: não precisa de autorização.</p>
      </Secao>
    );
  }

  return (
    <Secao
      titulo="Autorização de uso"
      ajuda="Sem autorização vigente, a exportação de peças deste credor fica bloqueada e o logo não é usado (o nome vai por escrito). Avisamos 30 dias antes do vencimento."
    >
      <p>
        <span className={classeSituacao(kit.situacao.situacao)}>{ROTULO_SITUACAO[kit.situacao.situacao]}</span>{' '}
        <span className="crm-nota">{kit.liberacao.motivo}</span>
      </p>
      {kit.autorizacoes.length === 0 && (
        <Vazio compacto icone={ShieldCheck} titulo="Nenhuma autorização registrada" acao={pode ? <a href={`#aut-${kit.id}`} className="crm-btn crm-btn--sec">Registrar autorização</a> : null}>
          Sem autorização vigente, a exportação da ação fica bloqueada e a peça sai sem logo.
        </Vazio>
      )}
      {kit.autorizacoes.length > 0 && (
        <div className="overflow-x-auto">
          <table className="crm-tabela">
            <thead>
              <tr>
                <th scope="col">Contrato</th>
                <th scope="col">Responsável</th>
                <th scope="col">Vigência</th>
                <th scope="col">Situação</th>
                {pode && (
                  <th scope="col">
                    <span className="sr-only">Ações</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {kit.autorizacoes.map((a) => (
                <tr key={a.id}>
                  <td>{a.contrato}</td>
                  <td>{a.responsavel}</td>
                  <td>
                    {data(a.vigenciaInicio)} a {data(a.vigenciaFim)}
                  </td>
                  <td>{a.revogadaEm ? 'Revogada' : a.vigente ? 'Vigente' : a.vigenciaFim < hojeBr() ? 'Vencida' : 'Futura'}</td>
                  {pode && (
                    <td>
                      {!a.revogadaEm && (
                        <Botao type="button" secundario disabled={ocupado} onClick={() => void enviar(() => api<KitCompleto>(`/marcas/${kit.id}/autorizacoes/${a.id}/revogar`, { metodo: 'POST' }), 'Autorização revogada.')}>
                          Revogar
                        </Botao>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pode && (
        <form
          id={`aut-${kit.id}`}
          className="grid gap-3 md:grid-cols-3 items-end"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await enviar(() => api<KitCompleto>(`/marcas/${kit.id}/autorizacoes`, { corpo: { ...f, observacao: f.observacao || null } }), 'Autorização registrada.')) setF(vazio);
          }}
        >
          <Entrada rotulo="Contrato ou termo" value={f.contrato} onChange={(e) => setF({ ...f, contrato: e.target.value })} required />
          <Entrada rotulo="Responsável no credor" value={f.responsavel} onChange={(e) => setF({ ...f, responsavel: e.target.value })} required />
          <Entrada rotulo="Assinada em" type="date" value={f.assinadaEm} onChange={(e) => setF({ ...f, assinadaEm: e.target.value })} required />
          <Entrada rotulo="Vigência de" type="date" value={f.vigenciaInicio} onChange={(e) => setF({ ...f, vigenciaInicio: e.target.value })} required />
          <Entrada rotulo="Vigência até" type="date" value={f.vigenciaFim} onChange={(e) => setF({ ...f, vigenciaFim: e.target.value })} required />
          <Botao ocupado={ocupado}>Registrar autorização</Botao>
        </form>
      )}
      {retorno}
    </Secao>
  );
}

// ---------- Regras verbais ----------

function Regras({ kit, pode, aoAtualizar }: { kit: KitCompleto; pode: boolean; aoAtualizar: (k: KitCompleto) => void }) {
  const [itens, setItens] = useState<RegraVerbal[]>(kit.regrasVerbais);
  const { enviar, ocupado, retorno } = useEnvio(aoAtualizar);
  useEffect(() => setItens(kit.regrasVerbais), [kit]);
  const mudar = (i: number, p: Partial<RegraVerbal>) => setItens(itens.map((r, j) => (j === i ? { ...r, ...p } : r)));

  return (
    <Secao titulo="Regras verbais" ajuda="“Usar” orienta a IA; “evitar” também vira termo barrado no validador.">
      <fieldset disabled={!pode} className="grid gap-2">
        {itens.length === 0 && (
          <Vazio
            compacto
            icone={BookText}
            titulo="Nenhuma regra verbal"
            acao={
              pode ? (
                <Botao type="button" secundario onClick={() => setItens([{ tipo: 'usar', termo: '', orientacao: '' }])}>
                  Adicionar regra
                </Botao>
              ) : null
            }
          >
            Regras “usar/evitar” do credor orientam a IA e o validador.
          </Vazio>
        )}
        {itens.map((r, i) => (
          <div key={i} className="grid gap-2 md:grid-cols-[120px_200px_1fr_auto] items-end">
            <Selecao rotulo="Tipo" value={r.tipo} onChange={(e) => mudar(i, { tipo: e.target.value as 'usar' | 'evitar' })}>
              <option value="usar">Usar</option>
              <option value="evitar">Evitar</option>
            </Selecao>
            <Entrada rotulo="Termo" value={r.termo} onChange={(e) => mudar(i, { termo: e.target.value })} />
            <Entrada rotulo="Orientação" value={r.orientacao ?? ''} onChange={(e) => mudar(i, { orientacao: e.target.value })} />
            <Botao type="button" secundario onClick={() => setItens(itens.filter((_, j) => j !== i))}>
              Remover
            </Botao>
          </div>
        ))}
      </fieldset>
      {pode && (
        <div className="flex gap-2 flex-wrap">
          <Botao type="button" secundario onClick={() => setItens([...itens, { tipo: 'usar', termo: '', orientacao: null }])}>
            Adicionar regra
          </Botao>
          <Botao
            type="button"
            ocupado={ocupado}
            onClick={() =>
              void enviar(
                () => api<KitCompleto>(`/marcas/${kit.id}/regras-verbais`, { metodo: 'PUT', corpo: { itens: itens.filter((r) => r.termo.trim()).map((r) => ({ ...r, orientacao: r.orientacao || null })) } }),
                'Regras salvas.',
              )
            }
          >
            Salvar regras
          </Botao>
        </div>
      )}
      {retorno}
    </Secao>
  );
}

// ---------- Ofertas e canais (DF-03) ----------

function Ofertas({ kit, pode, aoAtualizar }: { kit: KitCompleto; pode: boolean; aoAtualizar: (k: KitCompleto) => void }) {
  const vazio = { tipo: 'desconto_percentual' as TipoOferta, descricao: '', valor: '', fonte: '', validoDe: hojeBr(), validoAte: '' };
  const [f, setF] = useState(vazio);
  const { enviar, ocupado, retorno } = useEnvio(aoAtualizar);
  return (
    <Secao titulo="Ofertas" ajuda="Toda oferta tem fonte e validade. O validador barra texto com desconto ou parcelas acima do que está vigente aqui.">
      {kit.ofertas.length === 0 && (
        <Vazio compacto icone={Tag} titulo="Nenhuma oferta cadastrada" acao={pode ? <a href={`#oferta-${kit.id}`} className="crm-btn crm-btn--sec">Cadastrar oferta</a> : null}>
          Sem oferta vigente, o validador barra texto com desconto ou parcelas.
        </Vazio>
      )}
      {kit.ofertas.length > 0 && (
        <div className="overflow-x-auto">
          <table className="crm-tabela">
            <thead>
              <tr>
                <th scope="col">Tipo</th>
                <th scope="col">Descrição</th>
                <th scope="col">Valor</th>
                <th scope="col">Fonte</th>
                <th scope="col">Validade</th>
                <th scope="col">Situação</th>
                {pode && (
                  <th scope="col">
                    <span className="sr-only">Ações</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {kit.ofertas.map((o) => (
                <tr key={o.id}>
                  <td>{ROTULO_TIPO_OFERTA[o.tipo]}</td>
                  <td>{o.descricao}</td>
                  <td>{o.valor ?? "—"}</td>
                  <td>{o.fonte}</td>
                  <td>
                    {data(o.validoDe)} a {data(o.validoAte)}
                  </td>
                  <td>{o.encerradaEm ? 'Encerrada' : o.vigente ? <span className="crm-selo crm-selo--ok">Vigente</span> : <span className="crm-selo">Fora da validade</span>}</td>
                  {pode && (
                    <td>
                      {!o.encerradaEm && (
                        <Botao type="button" secundario disabled={ocupado} onClick={() => void enviar(() => api<KitCompleto>(`/marcas/${kit.id}/ofertas/${o.id}/encerrar`, { metodo: 'POST' }), 'Oferta encerrada.')}>
                          Encerrar
                        </Botao>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pode && (
        <form
          id={`oferta-${kit.id}`}
          className="grid gap-3 md:grid-cols-3 items-end"
          onSubmit={async (e) => {
            e.preventDefault();
            const corpo = { ...f, valor: f.tipo === 'selo' || f.valor === '' ? null : Number(f.valor.replace(',', '.')) };
            if (await enviar(() => api<KitCompleto>(`/marcas/${kit.id}/ofertas`, { corpo }), 'Oferta cadastrada.')) setF(vazio);
          }}
        >
          <Selecao rotulo="Tipo" value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as TipoOferta })}>
            {TipoOferta.options.map((t) => (
              <option key={t} value={t}>
                {ROTULO_TIPO_OFERTA[t]}
              </option>
            ))}
          </Selecao>
          <Entrada rotulo="Descrição" value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} required />
          <Entrada
            rotulo={f.tipo === 'desconto_percentual' ? 'Até (%)' : f.tipo === 'parcelas' ? 'Até (parcelas)' : f.tipo === 'valor_minimo' ? 'A partir de (R$)' : 'Valor'}
            value={f.valor}
            inputMode="decimal"
            disabled={f.tipo === 'selo'}
            onChange={(e) => setF({ ...f, valor: e.target.value })}
          />
          <Entrada rotulo="Fonte (regulamento, e-mail do credor…)" value={f.fonte} onChange={(e) => setF({ ...f, fonte: e.target.value })} required />
          <Entrada rotulo="Válida de" type="date" value={f.validoDe} onChange={(e) => setF({ ...f, validoDe: e.target.value })} required />
          <Entrada rotulo="Válida até" type="date" value={f.validoAte} onChange={(e) => setF({ ...f, validoAte: e.target.value })} required />
          <Botao ocupado={ocupado}>Cadastrar oferta</Botao>
        </form>
      )}
      {retorno}
    </Secao>
  );
}

function Canais({ kit, pode, aoAtualizar }: { kit: KitCompleto; pode: boolean; aoAtualizar: (k: KitCompleto) => void }) {
  const vazio = { tipo: 'link' as TipoCanal, valor: '', fonte: '', validoDe: hojeBr(), validoAte: '' };
  const [f, setF] = useState(vazio);
  const { enviar, ocupado, retorno } = useEnvio(aoAtualizar);
  return (
    <Secao titulo="Canais oficiais" ajuda="Links, WhatsApp e telefones que podem aparecer nas mensagens, com fonte e validade.">
      {kit.canais.length === 0 && (
        <Vazio compacto icone={Smartphone} titulo="Nenhum canal oficial" acao={pode ? <a href={`#canal-${kit.id}`} className="crm-btn crm-btn--sec">Cadastrar canal</a> : null}>
          WhatsApps vigentes e conferidos entram no rodízio do arquivo de disparo.
        </Vazio>
      )}
      {kit.canais.some((c) => !c.conferido && !c.encerradoEm) && (
        <p className="crm-nota">
          Os canais &quot;A confirmar&quot; vieram da ficha de marca. Confira cada um no site oficial do credor: até lá, eles não vão para o cliente.
        </p>
      )}
      {kit.canais.length > 0 && (
        <ul className="grid gap-2">
          {kit.canais.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2">
              <span className="crm-selo">{ROTULO_TIPO_CANAL[c.tipo]}</span>
              <span>{c.valor}</span>
              {!c.conferido && !c.encerradoEm && <span className="crm-selo crm-selo--atencao">A confirmar</span>}
              <span className="crm-nota">
                {c.fonte} · desde {data(c.validoDe)}
                {c.validoAte ? ` até ${data(c.validoAte)}` : ''} · {c.encerradoEm ? 'encerrado' : c.vigente ? 'vigente' : 'fora da validade'}
              </span>
              {pode && !c.encerradoEm && !c.conferido && (
                <Botao type="button" secundario disabled={ocupado} onClick={() => void enviar(() => api<KitCompleto>(`/marcas/${kit.id}/canais/${c.id}/conferir`, { metodo: 'POST' }), 'Canal conferido. Ele já pode ir nas mensagens.')}>
                  Conferi no site oficial
                </Botao>
              )}
              {pode && !c.encerradoEm && (
                <Botao type="button" secundario disabled={ocupado} onClick={() => void enviar(() => api<KitCompleto>(`/marcas/${kit.id}/canais/${c.id}/encerrar`, { metodo: 'POST' }), 'Canal encerrado.')}>
                  Encerrar
                </Botao>
              )}
            </li>
          ))}
        </ul>
      )}
      {pode && (
        <form
          id={`canal-${kit.id}`}
          className="grid gap-3 md:grid-cols-3 items-end"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await enviar(() => api<KitCompleto>(`/marcas/${kit.id}/canais`, { corpo: { ...f, validoAte: f.validoAte || null } }), 'Canal cadastrado.')) setF(vazio);
          }}
        >
          <Selecao rotulo="Tipo" value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as TipoCanal })}>
            {TipoCanal.options.map((t) => (
              <option key={t} value={t}>
                {ROTULO_TIPO_CANAL[t]}
              </option>
            ))}
          </Selecao>
          <Entrada rotulo="Valor" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} required />
          <Entrada rotulo="Fonte" value={f.fonte} onChange={(e) => setF({ ...f, fonte: e.target.value })} required />
          <Entrada rotulo="Válido de" type="date" value={f.validoDe} onChange={(e) => setF({ ...f, validoDe: e.target.value })} required />
          <Entrada rotulo="Válido até (opcional)" type="date" value={f.validoAte} onChange={(e) => setF({ ...f, validoAte: e.target.value })} />
          <Botao ocupado={ocupado}>Cadastrar canal</Botao>
        </form>
      )}
      {retorno}
    </Secao>
  );
}

// ---------- Logo (DT-06, DC-03) ----------

function Logos({ kit, pode, aoAtualizar }: { kit: KitCompleto; pode: boolean; aoAtualizar: (k: KitCompleto) => void }) {
  const { enviar, ocupado, retorno } = useEnvio(aoAtualizar);
  const variantes = ['horizontal', 'vertical', 'negativo'] as const;
  return (
    <Secao titulo="Logo" ajuda="Só PNG (até 1 MB), de preferência @2x com fundo transparente. O arquivo fica cifrado e só é servido com autorização vigente.">
      {!kit.liberacao.usaLogo && (
        <Aviso titulo="Logo não será usado">
          Sem autorização vigente, as peças saem com o nome “{kit.nome}” por escrito.
        </Aviso>
      )}
      <div className="grid gap-3 md:grid-cols-3">
        {variantes.map((v) => {
          const atual = kit.logos.find((l) => l.variante === v);
          return (
            <div key={v} className="grid gap-2 content-start">
              <span className="crm-rotulo">{v}</span>
              {atual ? (
                kit.liberacao.usaLogo ? (
                  <img src={`${BASE}/marcas/${kit.id}/logos/${v}?v=${atual.versao}`} alt={`Logo ${v} de ${kit.nome}`} className="max-h-16 w-auto" />
                ) : (
                  <span className="crm-nota">Versão {atual.versao} enviada (oculta sem autorização).</span>
                )
              ) : (
                <span className="crm-nota">Não enviado.</span>
              )}
              {pode && (
                <input
                  type="file"
                  accept="image/png"
                  aria-label={`Enviar logo ${v}`}
                  disabled={ocupado}
                  onChange={(e) => {
                    const arquivo = e.target.files?.[0];
                    if (!arquivo) return;
                    const corpo = new FormData();
                    corpo.append('arquivo', arquivo);
                    void enviar(() => api<KitCompleto>(`/marcas/${kit.id}/logos/${v}`, { corpo }), `Logo ${v} enviado.`);
                    e.target.value = '';
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
      {retorno}
    </Secao>
  );
}

export default function PaginaKit({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const pode = usePode('marcas');
  const carga = useCarga(() => api<KitCompleto>(`/marcas/${id}`), [id]);
  const atualizar = (k: KitCompleto) => carga.setDados(k);
  const [erroArquivar, setErroArquivar] = useState<unknown>(null);

  return (
    <Estados carga={carga}>
      {(kit) => {
        const editavel = pode && !kit.arquivado;
        return (
          <>
            <div className="crm-faixa-credor" style={corCredor(kit)} aria-hidden="true" />
            <Cabecalho sobrelinha={kit.tipo === 'tenant' ? 'Brand Kit do tenant' : 'Brand Kit de credor'} titulo={kit.nome}>
              <p className="crm-nota">
                <Link href="/marcas" className="crm-link">
                  ← Todas as marcas
                </Link>{' '}
                · {ROTULO_STATUS_MARCA[kit.statusMarca]}
                {kit.arquivado && ' · arquivado'}
              </p>
            </Cabecalho>
            {kit.observacao && <Aviso>{kit.observacao}</Aviso>}
            <Identidade kit={kit} pode={editavel} aoAtualizar={atualizar} />
            <Autorizacoes kit={kit} pode={editavel} aoAtualizar={atualizar} />
            <Logos kit={kit} pode={editavel} aoAtualizar={atualizar} />
            <Regras kit={kit} pode={editavel} aoAtualizar={atualizar} />
            <Ofertas kit={kit} pode={editavel} aoAtualizar={atualizar} />
            <Canais kit={kit} pode={editavel} aoAtualizar={atualizar} />
            {editavel && (
              <section className="grid gap-2">
                <div>
                  <Botao
                    type="button"
                    secundario
                    onClick={async () => {
                      try {
                        await api(`/marcas/${kit.id}/arquivar`, { metodo: 'POST' });
                        window.location.assign('/marcas');
                      } catch (e) {
                        setErroArquivar(e);
                      }
                    }}
                  >
                    Arquivar Brand Kit
                  </Botao>
                </div>
                {erroArquivar != null && <Erro erro={erroArquivar} />}
              </section>
            )}
          </>
        );
      }}
    </Estados>
  );
}

// ---------- Janela de disparo ----------

function JanelaDisparo({ janela, pode, aoMudar }: { janela: FaixaJanela[]; pode: boolean; aoMudar: (j: FaixaJanela[]) => void }) {
  const usados = new Set(janela.flatMap((f) => f.dias));
  const mudar = (i: number, p: Partial<FaixaJanela>) => aoMudar(janela.map((f, j) => (j === i ? { ...f, ...p } : f)));
  const livres = [1, 2, 3, 4, 5, 6, 7].filter((d) => !usados.has(d));
  return (
    <fieldset disabled={!pode} className="grid gap-2">
      <legend className="crm-rotulo">Janela de disparo</legend>
      <p className="crm-nota">Horário permitido para enviar. Fica registrado em cada arquivo e pode virar coluna do mailing. Atual: {descreverJanela(janela)}.</p>
      {janela.length === 0 && (
        <Vazio
          compacto
          icone={Clock}
          titulo="Sem janela cadastrada"
          acao={
            pode ? (
              <Botao type="button" secundario onClick={() => aoMudar([{ dias: [1, 2, 3, 4, 5], inicio: '08:00', fim: '20:00' }])}>
                Adicionar faixa
              </Botao>
            ) : null
          }
        >
          Confirme com o credor (e com a regra do estado) os horários de contato de cobrança.
        </Vazio>
      )}
      {janela.map((f, i) => (
        <div key={i} className="flex flex-wrap items-end gap-3">
          <div role="group" aria-label={`Dias da faixa ${i + 1}`} className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5, 6, 7].map((d) => {
              const ocupadoPorOutra = usados.has(d) && !f.dias.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  className="crm-chip"
                  aria-pressed={f.dias.includes(d)}
                  disabled={ocupadoPorOutra}
                  onClick={() => mudar(i, { dias: f.dias.includes(d) ? f.dias.filter((x) => x !== d) : [...f.dias, d].sort((a, b) => a - b) })}
                >
                  {SIGLA_DIA[d]}
                </button>
              );
            })}
          </div>
          <Entrada rotulo="De" type="time" value={f.inicio} onChange={(e) => mudar(i, { inicio: e.target.value })} required />
          <Entrada rotulo="Até" type="time" value={f.fim} onChange={(e) => mudar(i, { fim: e.target.value })} required />
          <Botao type="button" secundario onClick={() => aoMudar(janela.filter((_, j) => j !== i))}>
            Remover
          </Botao>
        </div>
      ))}
      {janela.length > 0 && livres.length > 0 && (
        <div>
          <Botao type="button" secundario onClick={() => aoMudar([...janela, { dias: [livres[0]!], inicio: '08:00', fim: '14:00' }])}>
            Adicionar faixa
          </Botao>
        </div>
      )}
    </fieldset>
  );
}
