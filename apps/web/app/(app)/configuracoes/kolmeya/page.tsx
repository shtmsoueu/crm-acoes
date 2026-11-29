'use client';
// Centros de custo do Kolmeya por carteira (item 25). SEM integração: o id é digitado como aparece no Kolmeya.
import { ProdutoKolmeya, ROTULO_PRODUTO_KOLMEYA, type CentroCustoEntrada } from '@crm/contracts';
import { useRef, useState, type FormEvent } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Botao, Caixa, Entrada, Selecao } from '@/app/_ui/campos';
import { Erro, Estados, Sucesso, useCarga } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { api, ErroHttp } from '@/lib/api';
import type { KitResumo } from '@/lib/marcas';

interface Centro {
  id: string;
  brandKitId: string;
  credor: string;
  centroId: number;
  nome: string;
  produto: ProdutoKolmeya;
  faixaScore: 2 | 3;
  removerNaoPerturbe: boolean;
  ativo: boolean;
  ficticio: boolean;
}

type Valores = Required<Omit<CentroCustoEntrada, 'centroId'>> & { centroId: string };

const VAZIO: Valores = {
  brandKitId: '',
  centroId: '',
  nome: '',
  produto: 'sms-score-short-code',
  faixaScore: 3,
  removerNaoPerturbe: false,
  ativo: true,
};

function Formulario({
  kits,
  inicial,
  id,
  aoSalvar,
  aoCancelar,
}: {
  kits: KitResumo[];
  inicial: Valores;
  id: string | null;
  aoSalvar: () => void;
  aoCancelar?: () => void;
}) {
  const [v, setV] = useState(inicial);
  const [erro, setErro] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const enviando = useRef(false);
  const mudar = (p: Partial<Valores>) => setV({ ...v, ...p });
  const campos = erro instanceof ErroHttp ? erro.campos : {};

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (enviando.current) return;
    enviando.current = true;
    setOcupado(true);
    setErro(null);
    setOk(false);
    try {
      await api(id ? `/kolmeya/centros-custo/${id}` : '/kolmeya/centros-custo', {
        metodo: id ? 'PUT' : 'POST',
        corpo: { ...v, centroId: Number(v.centroId) },
      });
      setOk(true);
      if (!id) setV(VAZIO);
      aoSalvar();
    } catch (x) {
      setErro(x);
    } finally {
      enviando.current = false;
      setOcupado(false);
    }
  }

  return (
    <form className="grid gap-4" onSubmit={salvar} noValidate>
      <div className="grid gap-3 md:grid-cols-3">
        <Selecao
          rotulo="Carteira (credor)"
          value={v.brandKitId}
          onChange={(e) => mudar({ brandKitId: e.target.value })}
          required
          erro={campos.brandKitId}
        >
          <option value="">Escolha…</option>
          {kits.map((k) => (
            <option key={k.id} value={k.id}>
              {k.nome}
            </option>
          ))}
        </Selecao>
        <Entrada
          rotulo="Id do centro de custo no Kolmeya"
          inputMode="numeric"
          value={v.centroId}
          onChange={(e) => mudar({ centroId: e.target.value.replace(/\D/g, '') })}
          required
          erro={campos.centroId}
        />
        <Entrada
          rotulo="Nome (como aparece no Kolmeya)"
          value={v.nome}
          onChange={(e) => mudar({ nome: e.target.value })}
          required
          erro={campos.nome}
        />
        <Selecao
          rotulo="Produto"
          value={v.produto}
          onChange={(e) => mudar({ produto: e.target.value as ProdutoKolmeya })}
        >
          {ProdutoKolmeya.options.map((p) => (
            <option key={p} value={p}>
              {ROTULO_PRODUTO_KOLMEYA[p]}
            </option>
          ))}
        </Selecao>
        <Selecao
          rotulo="Faixa de score"
          value={v.faixaScore}
          onChange={(e) => mudar({ faixaScore: Number(e.target.value) as 2 | 3 })}
        >
          <option value={3}>Alta (3)</option>
          <option value={2}>Média (2)</option>
        </Selecao>
      </div>
      <Caixa
        rotulo="Remover números do Não Perturbe"
        checked={v.removerNaoPerturbe}
        onChange={(e) => mudar({ removerNaoPerturbe: e.target.checked })}
      />
      <Caixa rotulo="Ativo (usado nas exportações)" checked={v.ativo} onChange={(e) => mudar({ ativo: e.target.checked })} />
      {erro != null && <Erro erro={erro} />}
      {ok && <Sucesso>Centro de custo salvo.</Sucesso>}
      <div className="flex flex-wrap gap-3">
        <Botao ocupado={ocupado}>{id ? 'Salvar' : 'Cadastrar centro de custo'}</Botao>
        {aoCancelar && (
          <button type="button" className="crm-btn crm-btn--sec" onClick={aoCancelar}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}

export default function Kolmeya() {
  const pode = usePode('marcas');
  const [editando, setEditando] = useState<string | null>(null);
  const carga = useCarga(
    () =>
      Promise.all([api<Centro[]>('/kolmeya/centros-custo'), api<KitResumo[]>('/marcas')]).then(([centros, kits]) => ({
        centros,
        kits: kits.filter((k) => k.tipo === 'credor' && !k.arquivado),
      })),
    [],
  );

  return (
    <>
      <Cabecalho sobrelinha="Configurações" titulo="Kolmeya ·" destaque="centros de custo" />
      <p className="crm-nota">
        O CRM não conversa com o Kolmeya: ele gera o arquivo e a ficha, e você sobe à mão. Cadastre aqui o centro de
        custo de cada carteira exatamente como aparece no Kolmeya. Sem centro ativo e conferido, a exportação fica
        bloqueada. Os que vieram prontos são fictícios e ficam inativos até alguém digitar o id real.
      </p>
      <Estados carga={carga}>
        {({ centros, kits }) => (
          <>
            {pode && (
              <section className="crm-secao" aria-labelledby="novo-centro">
                <h2 id="novo-centro" className="crm-h2">
                  Novo centro de custo
                </h2>
                <Formulario kits={kits} inicial={VAZIO} id={null} aoSalvar={() => void carga.recarregar()} />
              </section>
            )}
            <section className="crm-secao" aria-label="Centros cadastrados">
              <table className="crm-tabela">
                <thead>
                  <tr>
                    <th scope="col">Carteira</th>
                    <th scope="col">Centro de custo</th>
                    <th scope="col">Produto</th>
                    <th scope="col">Situação</th>
                    <th scope="col">
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {centros.map((c) =>
                    editando === c.id ? (
                      <tr key={c.id}>
                        <td colSpan={5}>
                          <Formulario
                            kits={kits}
                            id={c.id}
                            inicial={{ ...c, centroId: String(c.centroId) }}
                            aoSalvar={() => {
                              setEditando(null);
                              void carga.recarregar();
                            }}
                            aoCancelar={() => setEditando(null)}
                          />
                        </td>
                      </tr>
                    ) : (
                      <tr key={c.id}>
                        <td>{c.credor}</td>
                        <td className="crm-texto-quebra">
                          {c.nome} <span className="crm-nota">· id {c.centroId}</span>
                        </td>
                        <td>{ROTULO_PRODUTO_KOLMEYA[c.produto]}</td>
                        <td>
                          {c.ficticio ? (
                            <span className="crm-selo">Fictício: confira</span>
                          ) : c.ativo ? (
                            <span className="crm-selo">Ativo</span>
                          ) : (
                            <span className="crm-nota">Inativo</span>
                          )}
                        </td>
                        <td>
                          {pode && (
                            <button type="button" className="crm-btn crm-btn--sec" onClick={() => setEditando(c.id)}>
                              Editar
                            </button>
                          )}
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </section>
          </>
        )}
      </Estados>
    </>
  );
}
