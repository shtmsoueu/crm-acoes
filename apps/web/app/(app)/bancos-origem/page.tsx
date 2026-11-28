'use client';
// DF-08 / DC-03: código do banco de origem → nome exibível. Sem mapeamento, o nome não vai para a peça.
import { Landmark } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Botao } from '@/app/_ui/campos';
import { Aviso, Erro, Estados, Sucesso, useCarga, Vazio } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { api, ErroHttp } from '@/lib/api';

interface Banco {
  codigo: string;
  nome: string;
  exibirNome: boolean;
}

const SEM_NOME = new Set(['GERAL', 'DESENROLA']);

function Editor({ inicial, podeEditar, aoSalvar }: { inicial: Banco[]; podeEditar: boolean; aoSalvar: () => void }) {
  const [itens, setItens] = useState<Banco[]>(inicial);
  const [erro, setErro] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => setItens(inicial), [inicial]);

  const mudar = (i: number, p: Partial<Banco>) => setItens(itens.map((b, j) => (j === i ? { ...b, ...p } : b)));

  async function salvar() {
    setOcupado(true);
    setErro(null);
    setOk(false);
    try {
      const limpos = itens.filter((b) => b.codigo.trim()).map((b) => ({ ...b, codigo: b.codigo.trim().toUpperCase(), nome: b.nome.trim() }));
      await api('/bancos-origem', { metodo: 'PUT', corpo: { itens: limpos } });
      setOk(true);
      aoSalvar();
    } catch (e) {
      setErro(e instanceof ErroHttp && Object.keys(e.campos).length ? new Error(`${e.message} ${Object.values(e.campos).join(' ')}`) : e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="grid gap-3">
      <div className="overflow-x-auto">
        <table className="crm-tabela">
          <thead>
            <tr>
              <th scope="col">Código na carteira</th>
              <th scope="col">Nome exibido</th>
              <th scope="col">Exibir nome na peça</th>
              {podeEditar && (
                <th scope="col">
                  <span className="sr-only">Ações</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {itens.length === 0 && (
              <tr>
                <td colSpan={4}>
                  <Vazio
                    compacto
                    icone={Landmark}
                    titulo="Nenhum banco mapeado"
                    acao={
                      podeEditar ? (
                        <Botao type="button" secundario onClick={() => setItens([{ codigo: '', nome: '', exibirNome: true }])}>
                          Adicionar banco
                        </Botao>
                      ) : null
                    }
                  >
                    Enquanto isso, o nome do banco de origem não aparece nas mensagens.
                  </Vazio>
                </td>
              </tr>
            )}
            {itens.map((b, i) => {
              const proibido = SEM_NOME.has(b.codigo.trim().toUpperCase());
              return (
                <tr key={i}>
                  <td>
                    <input className="crm-input" aria-label="Código" value={b.codigo} disabled={!podeEditar} onChange={(e) => mudar(i, { codigo: e.target.value })} />
                  </td>
                  <td>
                    <input className="crm-input" aria-label="Nome exibido" value={b.nome} disabled={!podeEditar} onChange={(e) => mudar(i, { nome: e.target.value })} />
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Exibir nome de ${b.codigo || 'banco'}`}
                      checked={b.exibirNome && !proibido}
                      disabled={!podeEditar || proibido}
                      onChange={(e) => mudar(i, { exibirNome: e.target.checked })}
                    />
                    {proibido && <span className="crm-nota"> nunca (DC-03)</span>}
                  </td>
                  {podeEditar && (
                    <td>
                      <button type="button" className="crm-link" onClick={() => setItens(itens.filter((_, j) => j !== i))}>
                        Remover
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {erro != null && <Erro erro={erro} />}
      {ok && <Sucesso>Mapeamento salvo.</Sucesso>}
      {podeEditar && (
        <div className="flex gap-4">
          <Botao type="button" secundario onClick={() => setItens([...itens, { codigo: '', nome: '', exibirNome: true }])}>
            Adicionar banco
          </Botao>
          <Botao type="button" ocupado={ocupado} onClick={() => void salvar()}>
            Salvar mapeamento
          </Botao>
        </div>
      )}
    </div>
  );
}

export default function BancosOrigem() {
  const podeEditar = usePode('conexoes_bd');
  const carga = useCarga(() => api<Banco[]>('/bancos-origem'), []);
  return (
    <>
      <Cabecalho sobrelinha="Dados · DF-08" titulo="Bancos de" destaque="origem" />
      <Aviso>
        O campo <b>banco_origem</b> do lead traz o código da carteira. Aqui você diz qual nome pode aparecer na mensagem. <b>GERAL</b> e <b>DESENROLA</b> nunca exibem nome.
      </Aviso>
      <section className="crm-secao" aria-label="Mapeamento">
        <Estados carga={carga}>{(lista) => <Editor inicial={lista} podeEditar={podeEditar} aoSalvar={() => void carga.recarregar()} />}</Estados>
      </section>
    </>
  );
}
