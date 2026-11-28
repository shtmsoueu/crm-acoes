'use client';
// Formulário da Ação (DC-04: fase obrigatória). Só textos APROVADOS do credor e da fase escolhidos aparecem.
import {
  Fase,
  ROTULO_FASE,
  ROTULO_REGRA_TELEFONE,
  ROTULOS_VARIACAO,
  type AcaoEntrada,
  type RegraTelefone,
} from '@crm/contracts';
import { FileText, MessageSquareText, Palette, SlidersHorizontal, Users } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Botao, Caixa, Entrada, Selecao } from '@/app/_ui/campos';
import { Erro, Estados, useCarga, Vazio } from '@/app/_ui/estados';
import { api, ErroHttp } from '@/lib/api';
import type { Perfil } from '@/lib/acoes';
import type { Fraseologia, KitResumo } from '@/lib/marcas';

interface ItemSegmento {
  id: string;
  nome: string;
}

export type ValoresAcao = Required<Omit<AcaoEntrada, 'perfilId' | 'dataLimite' | 'link'>> & {
  perfilId: string | null;
  dataLimite: string | null;
  link: string | null;
};

export const ACAO_VAZIA: ValoresAcao = {
  nome: '',
  fase: 'atraso',
  brandKitId: '',
  segmentoId: '',
  perfilId: null,
  variacoes: [],
  regraTelefone: 'melhor_celular',
  maxTelefones: 1,
  estratificarPor: 'faixa_atraso',
  dataLimite: null,
  link: null,
};

export function FormularioAcao({
  inicial,
  rotuloBotao,
  salvar,
}: {
  inicial: ValoresAcao;
  rotuloBotao: string;
  salvar: (v: ValoresAcao) => Promise<void>;
}) {
  const [v, setV] = useState<ValoresAcao>(inicial);
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);
  const base = useCarga(
    () =>
      Promise.all([
        api<KitResumo[]>('/marcas'),
        api<ItemSegmento[]>('/segmentos'),
        api<Perfil[]>('/perfis-exportacao'),
      ]).then(([kits, segmentos, perfis]) => ({
        kits: kits.filter((k) => k.tipo === 'credor' && !k.arquivado),
        segmentos,
        perfis,
      })),
    [],
  );
  const textos = useCarga(
    () =>
      v.brandKitId
        ? api<Fraseologia[]>(`/fraseologias?brandKitId=${v.brandKitId}&fase=${v.fase}&vigentes=1`)
        : Promise.resolve([] as Fraseologia[]),
    [v.brandKitId, v.fase],
  );
  const mudar = (p: Partial<ValoresAcao>) => setV({ ...v, ...p });
  const campos = erro instanceof ErroHttp ? erro.campos : {};

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setErro(null);
    try {
      await salvar(v);
    } catch (x) {
      setErro(x);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Estados carga={base}>
      {({ kits, segmentos, perfis }) => (
        <form className="grid gap-6" onSubmit={enviar} noValidate>
          <section className="crm-secao" aria-labelledby="sec-basico">
            <h2 id="sec-basico" className="crm-h2">
              Credor, fase e público
            </h2>
            <div className="grid gap-3 md:grid-cols-2">
              <Entrada
                rotulo="Nome da ação"
                value={v.nome}
                onChange={(e) => mudar({ nome: e.target.value })}
                required
                erro={campos.nome}
                placeholder="Ex.: Atraso 31–60 dezembro"
              />
              <Selecao
                rotulo="Fase da régua (obrigatória)"
                value={v.fase}
                onChange={(e) => mudar({ fase: e.target.value as Fase, variacoes: [] })}
                erro={campos.fase}
              >
                {Fase.options.map((f) => (
                  <option key={f} value={f}>
                    {ROTULO_FASE[f]}
                  </option>
                ))}
              </Selecao>
              {kits.length === 0 ? (
                <Vazio
                  compacto
                  icone={Palette}
                  titulo="Nenhum Brand Kit de credor"
                  acao={
                    <Link href="/marcas" className="crm-btn crm-btn--sec">
                      Abrir Marcas
                    </Link>
                  }
                >
                  A ação precisa do kit do credor.
                </Vazio>
              ) : (
                <Selecao
                  rotulo="Credor (Brand Kit)"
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
                  titulo="Nenhum segmento"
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
          </section>

          <section className="crm-secao" aria-labelledby="sec-textos">
            <h2 id="sec-textos" className="crm-h2">
              Textos aprovados (A/B)
            </h2>
            <p className="crm-nota">
              Marque de 1 a 5 textos. A ordem define as variações A, B, C… O mailing divide o público em
              partes iguais por faixa de atraso.
            </p>
            {!v.brandKitId ? (
              <Vazio compacto icone={MessageSquareText} titulo="Escolha o credor primeiro" acao={null}>
                Os textos aparecem filtrados pelo credor e pela fase.
              </Vazio>
            ) : (
              <Estados
                carga={textos}
                vazio={
                  <Vazio
                    compacto
                    icone={MessageSquareText}
                    titulo="Nenhum texto aprovado para este credor e fase"
                    acao={
                      <Link href="/fraseologia/nova" className="crm-btn crm-btn--sec">
                        Novo texto
                      </Link>
                    }
                  >
                    Só texto aprovado entra na ação (e no mailing).
                  </Vazio>
                }
              >
                {(lista) => (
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
                                <span className="crm-nota">{t.texto}</span>
                              </span>
                            }
                          />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Estados>
            )}
            {campos.variacoes && <span className="crm-nota text-estado-barrado">{campos.variacoes}</span>}
          </section>

          <section className="crm-secao" aria-labelledby="sec-mailing">
            <h2 id="sec-mailing" className="crm-h2">
              Mailing
            </h2>
            <div className="grid gap-3 md:grid-cols-3">
              {perfis.length === 0 ? (
                <Vazio
                  compacto
                  icone={SlidersHorizontal}
                  titulo="Nenhum perfil de exportação"
                  acao={
                    <Link href="/perfis-exportacao" className="crm-btn crm-btn--sec">
                      Criar perfil
                    </Link>
                  }
                >
                  O perfil define o layout da plataforma de disparo.
                </Vazio>
              ) : (
                <Selecao
                  rotulo="Perfil de exportação"
                  value={v.perfilId ?? ''}
                  onChange={(e) => mudar({ perfilId: e.target.value || null })}
                  erro={campos.perfilId}
                >
                  <option value="">Escolher depois</option>
                  {perfis.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nome} · {p.plataforma}
                    </option>
                  ))}
                </Selecao>
              )}
              <Selecao
                rotulo="Telefones por lead"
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
                  rotulo="Máximo de celulares por lead"
                  type="number"
                  min={1}
                  max={5}
                  value={v.maxTelefones}
                  onChange={(e) => mudar({ maxTelefones: Number(e.target.value) })}
                  erro={campos.maxTelefones}
                />
              )}
              <Selecao
                rotulo="Divisão A/B"
                value={v.estratificarPor}
                onChange={(e) => mudar({ estratificarPor: e.target.value as ValoresAcao['estratificarPor'] })}
              >
                <option value="faixa_atraso">Estratificada por faixa de atraso</option>
                <option value="nenhum">Aleatória simples</option>
              </Selecao>
              <Entrada
                rotulo="Data limite ({data_limite})"
                type="date"
                value={v.dataLimite ?? ''}
                onChange={(e) => mudar({ dataLimite: e.target.value || null })}
                erro={campos.dataLimite}
              />
              <Entrada
                rotulo="Link da ação ({link}, se o lead não tiver)"
                type="url"
                value={v.link ?? ''}
                onChange={(e) => mudar({ link: e.target.value || null })}
                placeholder="https://"
                erro={campos.link}
              />
            </div>
          </section>

          {erro != null && <Erro erro={erro} />}
          <div className="flex flex-wrap items-center gap-4">
            <Botao ocupado={ocupado}>{rotuloBotao}</Botao>
            <span className="crm-nota crm-icone-texto">
              <FileText aria-hidden="true" size={16} strokeWidth={1.75} /> Fica registrado na auditoria.
            </span>
          </div>
        </form>
      )}
    </Estados>
  );
}
