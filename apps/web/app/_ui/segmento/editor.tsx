'use client';
// Editor da definição do segmento (doc 02 §5):
//  - SQL avançado (só bancos): validado por parser na API antes de salvar; parâmetros tipados :nome
//  - mapeamento das colunas para o lead canônico (automático pelo nome da coluna ou pelo modelo da fonte)
//  - filtros visuais (no-code), aplicados sobre o lead já canônico
import {
  CAMPOS_OBRIGATORIOS,
  CampoEscalar,
  FAIXAS_ATRASO_PADRAO,
  FlagLead,
  TipoParametro,
  type DefinicaoParametro,
  type DefinicaoSegmento,
  type ResultadoValidacaoSql,
} from '@crm/contracts';
import { useEffect, useState } from 'react';
import { Botao, Caixa, Entrada } from '@/app/_ui/campos';
import { Erro, Sucesso } from '@/app/_ui/estados';
import { api } from '@/lib/api';
import { mapearAutomatico } from '@/lib/mapeamento';
import { ROTULO_CAMPO, ROTULO_FLAG } from '@/lib/rotulos';

export type Definicao = DefinicaoSegmento;
export type TipoFonte = 'postgresql' | 'sqlserver' | 'arquivo';

export function definicaoVazia(tipo: TipoFonte): Definicao {
  return {
    sql: tipo === 'arquivo' ? null : '',
    parametros: [],
    mapeamento: { campos: {}, fixos: {}, telefones: [], emails: [], flags: {} },
    filtros: { credores: [], faixas: [], diasAtrasoMin: null, diasAtrasoMax: null, valorMin: null, valorMax: null, exigirCelular: false, exigirEmail: false },
    faixasAtraso: [...FAIXAS_ATRASO_PADRAO],
  };
}

const ROTULO_TIPO_PARAM: Record<TipoParametro, string> = { texto: 'Texto', inteiro: 'Inteiro', decimal: 'Decimal', data: 'Data', booleano: 'Sim/não' };
const numOuNulo = (v: string) => (v.trim() === '' || Number.isNaN(Number(v.replace(',', '.'))) ? null : Number(v.replace(',', '.')));

interface Props {
  tipo: TipoFonte;
  /** Colunas conhecidas (arquivo: cabeçalho; banco: preenchidas ao validar o SQL). */
  colunasIniciais: string[];
  valor: Definicao;
  aoMudar: (d: Definicao) => void;
  /** Avisa o pai se o SQL atual foi validado (salvar exige validação). */
  aoValidar?: (ok: boolean) => void;
  /** Item 13: último mapeamento salvo para esta fonte. */
  modelo?: Definicao['mapeamento'] | null;
}

const mapaVazio = (m: Definicao['mapeamento']) =>
  !Object.keys(m.campos).length && !m.telefones.length && !m.emails.length && !Object.keys(m.flags).length;

export function EditorDefinicao({ tipo, colunasIniciais, valor, aoMudar, aoValidar, modelo }: Props) {
  const [colunas, setColunas] = useState<string[]>(colunasIniciais);
  const [validacao, setValidacao] = useState<ResultadoValidacaoSql | null>(null);
  const [erroValidar, setErroValidar] = useState<unknown>(null);
  const [validando, setValidando] = useState(false);
  const ehBanco = tipo !== 'arquivo';
  const d = valor;
  const m = d.mapeamento;
  const f = d.filtros;

  const mudar = (p: Partial<Definicao>) => aoMudar({ ...d, ...p });
  const mudarMapa = (p: Partial<Definicao['mapeamento']>) => mudar({ mapeamento: { ...m, ...p } });
  const mudarFiltro = (p: Partial<Definicao['filtros']>) => mudar({ filtros: { ...f, ...p } });

  // Com as colunas conhecidas e nada mapeado ainda, preenche sozinho (modelo da fonte ou nome da coluna).
  useEffect(() => {
    if (colunas.length && mapaVazio(m)) mudarMapa(mapearAutomatico(colunas, modelo));
    // Só quando as colunas mudam (não a cada tecla do mapeamento).
  }, [colunas]);

  async function validar() {
    setValidando(true);
    setErroValidar(null);
    try {
      const r = await api<ResultadoValidacaoSql>('/sql/validar', { corpo: { sql: d.sql ?? '', dialeto: tipo } });
      setValidacao(r);
      aoValidar?.(r.ok);
      if (r.ok) {
        setColunas(r.colunas);
        // Sincroniza os parâmetros declarados com os usados no SQL, preservando tipo/padrão já escolhidos.
        const atuais = new Map(d.parametros.map((p) => [p.nome, p]));
        const parametros: DefinicaoParametro[] = r.parametros.map((nome) => atuais.get(nome) ?? { nome, tipo: 'texto', obrigatorio: true, padrao: null });
        mudar({ parametros });
      }
    } catch (e) {
      setErroValidar(e);
      aoValidar?.(false);
    } finally {
      setValidando(false);
    }
  }

  const mudarParam = (i: number, p: Partial<DefinicaoParametro>) => mudar({ parametros: d.parametros.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  const alternar = (lista: string[], item: string) => (lista.includes(item) ? lista.filter((x) => x !== item) : [...lista, item]);

  return (
    <div className="grid gap-6">
      {ehBanco && (
        <section className="grid gap-3" aria-labelledby="sec-sql">
          <h3 id="sec-sql" className="crm-h3">
            1. Consulta SQL
          </h3>
          <div className="crm-campo">
            <label htmlFor="sql" className="crm-nota">
              Só SELECT/WITH. Liste as colunas com nome (sem *). Parâmetros como <code>:credor</code> ou <code>:atraso_min</code>.
            </label>
            <textarea
              id="sql"
              className="crm-textarea font-mono"
              rows={8}
              spellCheck={false}
              value={d.sql ?? ''}
              onChange={(e) => {
                mudar({ sql: e.target.value });
                setValidacao(null);
                aoValidar?.(false);
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Botao type="button" secundario ocupado={validando} onClick={() => void validar()}>
              Validar SQL
            </Botao>
            {validacao?.ok && <span className="crm-selo crm-selo--ok">SQL válido</span>}
            {validacao && !validacao.ok && <span className="crm-selo crm-selo--barrado">SQL recusado</span>}
          </div>
          {erroValidar != null && <Erro erro={erroValidar} />}
          {validacao && !validacao.ok && (
            <div className="crm-alerta crm-alerta--barrado" role="alert">
              <strong>Corrija antes de salvar</strong>
              <ul className="crm-lista">
                {validacao.erros.map((e, i) => (
                  <li key={i}>{e.mensagem}</li>
                ))}
              </ul>
            </div>
          )}
          {validacao?.ok && (
            <Sucesso>
              <span>
                Colunas: <b>{validacao.colunas.join(', ')}</b>
              </span>
              <span>Parâmetros: {validacao.parametros.length ? validacao.parametros.map((p) => `:${p}`).join(', ') : 'nenhum'}</span>
            </Sucesso>
          )}

          {d.parametros.length > 0 && (
            <div className="overflow-x-auto">
              <table className="crm-tabela">
                <caption className="sr-only">Parâmetros</caption>
                <thead>
                  <tr>
                    <th scope="col">Parâmetro</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Obrigatório</th>
                    <th scope="col">Valor padrão</th>
                  </tr>
                </thead>
                <tbody>
                  {d.parametros.map((p, i) => (
                    <tr key={p.nome}>
                      <td>
                        <code>:{p.nome}</code>
                      </td>
                      <td>
                        <select className="crm-select" aria-label={`Tipo de :${p.nome}`} value={p.tipo} onChange={(e) => mudarParam(i, { tipo: e.target.value as TipoParametro, padrao: null })}>
                          {TipoParametro.options.map((t) => (
                            <option key={t} value={t}>
                              {ROTULO_TIPO_PARAM[t]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input type="checkbox" aria-label={`:${p.nome} obrigatório`} checked={p.obrigatorio} onChange={(e) => mudarParam(i, { obrigatorio: e.target.checked })} />
                      </td>
                      <td>
                        <input
                          className="crm-input"
                          aria-label={`Padrão de :${p.nome}`}
                          type={p.tipo === 'data' ? 'date' : 'text'}
                          value={p.padrao == null ? '' : String(p.padrao)}
                          onChange={(e) => mudarParam(i, { padrao: e.target.value === '' ? null : e.target.value })}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className="grid gap-3" aria-labelledby="sec-mapa">
        <h3 id="sec-mapa" className="crm-h3">
          {ehBanco ? '2.' : '1.'} Mapeamento dos campos do cliente
        </h3>
        {colunas.length === 0 ? (
          <p className="crm-nota">{ehBanco ? 'Valide o SQL para listar as colunas.' : 'O arquivo não tem colunas.'}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span className="crm-nota">
                {modelo ? 'Preenchido com o último mapeamento usado nesta fonte.' : 'Preenchido pelo nome das colunas.'} Confira
                antes de salvar.
              </span>
              <Botao type="button" secundario onClick={() => mudarMapa(mapearAutomatico(colunas, modelo))}>
                Preencher de novo
              </Botao>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {CampoEscalar.options.map((campo) => {
                const obrig = CAMPOS_OBRIGATORIOS.includes(campo);
                const coluna = m.campos[campo] ?? '';
                const fixo = m.fixos[campo] ?? '';
                return (
                  <div key={campo} className="crm-miolo">
                    <label className="crm-rotulo" htmlFor={`campo-${campo}`}>
                      {ROTULO_CAMPO[campo]}
                      {obrig && ' *'}
                    </label>
                    <select
                      id={`campo-${campo}`}
                      className="crm-select"
                      value={coluna ? `c:${coluna}` : fixo ? 'fixo' : ''}
                      onChange={(e) => {
                        const v = e.target.value;
                        const campos = { ...m.campos };
                        const fixos = { ...m.fixos };
                        delete campos[campo];
                        delete fixos[campo];
                        if (v.startsWith('c:')) campos[campo] = v.slice(2);
                        if (v === 'fixo') fixos[campo] = fixo || ' ';
                        mudarMapa({ campos, fixos });
                      }}
                    >
                      <option value="">{obrig ? 'Escolha a coluna' : 'Não usar'}</option>
                      {colunas.map((c) => (
                        <option key={c} value={`c:${c}`}>
                          Coluna: {c}
                        </option>
                      ))}
                      <option value="fixo">Valor fixo…</option>
                    </select>
                    {fixo && !coluna && (
                      <input
                        className="crm-input"
                        aria-label={`Valor fixo de ${ROTULO_CAMPO[campo]}`}
                        value={fixo.trim()}
                        onChange={(e) => mudarMapa({ fixos: { ...m.fixos, [campo]: e.target.value || ' ' } })}
                      />
                    )}
                  </div>
                );
              })}
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <fieldset className="crm-miolo">
                <legend className="crm-rotulo">Telefones (em ordem de prioridade)</legend>
                {colunas.map((c) => (
                  <Caixa key={c} rotulo={c} checked={m.telefones.includes(c)} onChange={() => mudarMapa({ telefones: alternar(m.telefones, c) })} />
                ))}
              </fieldset>
              <fieldset className="crm-miolo">
                <legend className="crm-rotulo">E-mails</legend>
                {colunas.map((c) => (
                  <Caixa key={c} rotulo={c} checked={m.emails.includes(c)} onChange={() => mudarMapa({ emails: alternar(m.emails, c) })} />
                ))}
              </fieldset>
            </div>
            <fieldset className="crm-miolo">
              <legend className="crm-rotulo">Flags (opt-out, acordo ativo, óbito e judicial tiram o cliente)</legend>
              <div className="grid gap-3 md:grid-cols-3">
                {FlagLead.options.map((flag) => (
                  <label key={flag} className="crm-campo">
                    <span>{ROTULO_FLAG[flag]}</span>
                    <select
                      className="crm-select"
                      value={m.flags[flag] ?? ''}
                      onChange={(e) => {
                        const flags = { ...m.flags };
                        if (e.target.value) flags[flag] = e.target.value;
                        else delete flags[flag];
                        mudarMapa({ flags });
                      }}
                    >
                      <option value="">Não usar</option>
                      {colunas.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </fieldset>
          </>
        )}
      </section>

      <section className="grid gap-3" aria-labelledby="sec-filtros">
        <h3 id="sec-filtros" className="crm-h3">
          {ehBanco ? '3.' : '2.'} Filtros (modo visual)
        </h3>
        <div className="grid gap-3 md:grid-cols-2">
          <Entrada
            rotulo="Credores (separados por vírgula; vazio = todos)"
            value={f.credores.join(', ')}
            onChange={(e) =>
              mudarFiltro({
                credores: e.target.value
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean),
              })
            }
          />
          <fieldset className="crm-campo">
            <legend className="crm-nota">Faixas de atraso (nenhuma = todas)</legend>
            <div className="flex flex-wrap gap-2">
              {d.faixasAtraso.map((fx) => (
                <button key={fx.rotulo} type="button" className="crm-chip" aria-pressed={f.faixas.includes(fx.rotulo)} onClick={() => mudarFiltro({ faixas: alternar(f.faixas, fx.rotulo) })}>
                  {fx.rotulo}
                </button>
              ))}
            </div>
          </fieldset>
          <Entrada rotulo="Dias de atraso mínimo" inputMode="numeric" value={f.diasAtrasoMin ?? ''} onChange={(e) => mudarFiltro({ diasAtrasoMin: numOuNulo(e.target.value) })} />
          <Entrada rotulo="Dias de atraso máximo" inputMode="numeric" value={f.diasAtrasoMax ?? ''} onChange={(e) => mudarFiltro({ diasAtrasoMax: numOuNulo(e.target.value) })} />
          <Entrada rotulo="Valor mínimo (R$)" inputMode="decimal" value={f.valorMin ?? ''} onChange={(e) => mudarFiltro({ valorMin: numOuNulo(e.target.value) })} />
          <Entrada rotulo="Valor máximo (R$)" inputMode="decimal" value={f.valorMax ?? ''} onChange={(e) => mudarFiltro({ valorMax: numOuNulo(e.target.value) })} />
        </div>
        <div className="flex flex-wrap gap-6">
          <Caixa rotulo="Exigir celular válido" checked={f.exigirCelular} onChange={(e) => mudarFiltro({ exigirCelular: e.target.checked })} />
          <Caixa rotulo="Exigir e-mail válido" checked={f.exigirEmail} onChange={(e) => mudarFiltro({ exigirEmail: e.target.checked })} />
        </div>
      </section>
    </div>
  );
}

/** Remove valores fixos vazios antes de enviar (o select usa ' ' como marcador). */
export function limparDefinicao(d: Definicao): Definicao {
  const fixos = Object.fromEntries(Object.entries(d.mapeamento.fixos).filter(([, v]) => v && v.trim())) as Definicao['mapeamento']['fixos'];
  return { ...d, mapeamento: { ...d.mapeamento, fixos } };
}
