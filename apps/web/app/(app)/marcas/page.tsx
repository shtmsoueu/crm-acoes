'use client';
// Doc 03: Brand Kits do tenant e dos credores. A cor do credor aparece só no chip (DV-08).
import { Palette } from 'lucide-react';
import { ROTULO_STATUS_MARCA } from '@crm/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Botao, Entrada, Selecao } from '@/app/_ui/campos';
import { Aviso, Erro, Estados, useCarga, Vazio } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { api } from '@/lib/api';
import { classeSituacao, corCredor, data, ROTULO_SITUACAO, type KitResumo } from '@/lib/marcas';

function NovoKit({ aoCriar }: { aoCriar: (id: string) => void }) {
  const [nome, setNome] = useState('');
  const [tipo, setTipo] = useState<'credor' | 'tenant'>('credor');
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);

  async function criar(e: React.FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setErro(null);
    try {
      const r = await api<{ id: string }>('/marcas', { corpo: { tipo, nome, cores: {} } });
      aoCriar(r.id);
    } catch (e) {
      setErro(e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form id="novo-kit" onSubmit={criar} className="crm-card grid gap-3 md:grid-cols-[1fr_200px_auto] items-end">
      <Entrada rotulo="Nome do novo Brand Kit" value={nome} onChange={(e) => setNome(e.target.value)} required minLength={2} placeholder="Ex.: Loja Exemplo" />
      <Selecao rotulo="Tipo" value={tipo} onChange={(e) => setTipo(e.target.value as 'credor' | 'tenant')}>
        <option value="credor">Credor</option>
        <option value="tenant">Tenant (minha assessoria)</option>
      </Selecao>
      <Botao ocupado={ocupado}>Criar</Botao>
      {erro != null && (
        <div className="md:col-span-3">
          <Erro erro={erro} />
        </div>
      )}
    </form>
  );
}

export default function PaginaMarcas() {
  const podeEditar = usePode('marcas');
  const [arquivados, setArquivados] = useState(false);
  const carga = useCarga(() => api<KitResumo[]>(`/marcas${arquivados ? '?arquivados=1' : ''}`), [arquivados]);

  return (
    <>
      <Cabecalho sobrelinha="Marcas" titulo="Brand Kits" destaque="de tenant e credores">
        <p className="crm-nota">
          Cores, voz, ofertas e canais oficiais de cada marca. O logo do credor só entra na peça com autorização vigente; sem ela, o nome vai por escrito e a exportação fica
          bloqueada.
        </p>
      </Cabecalho>

      {podeEditar && <NovoKit aoCriar={(id) => window.location.assign(`/marcas/${id}`)} />}

      <label className="crm-nota inline-flex items-center gap-2">
        <input type="checkbox" checked={arquivados} onChange={(e) => setArquivados(e.target.checked)} /> Mostrar arquivados
      </label>

      <Estados
        carga={carga}
        vazio={
          <Vazio
            icone={Palette}
            titulo="Nenhum Brand Kit"
            acao={
              podeEditar ? (
                <a href="#novo-kit" className="crm-btn crm-btn--sec">
                  Criar Brand Kit
                </a>
              ) : null
            }
          >
            {podeEditar ? 'Cadastre o kit do credor com autorização de marca para liberar a exportação.' : 'Peça a um Owner ou Admin para cadastrar os Brand Kits.'}
          </Vazio>
        }
      >
        {(kits) => (
          <>
            {kits.some((k) => k.statusMarca !== 'confirmado') && (
              <Aviso titulo="Kits pré-carregados a confirmar">
                Os kits de credor vieram das fichas de referência e estão marcados como “a confirmar com kit oficial”. Revise com o material oficial antes de usar logo.
              </Aviso>
            )}
            <div className="overflow-x-auto">
              <table className="crm-tabela">
                <thead>
                  <tr>
                    <th scope="col">Marca</th>
                    <th scope="col">Tipo</th>
                    <th scope="col">Status do kit</th>
                    <th scope="col">Autorização</th>
                    <th scope="col">Exportação</th>
                    <th scope="col">Ofertas vigentes</th>
                  </tr>
                </thead>
                <tbody>
                  {kits.map((k) => (
                    <tr key={k.id}>
                      <td>
                        <Link href={`/marcas/${k.id}`} className="crm-chip-credor" style={corCredor(k)}>
                          {k.nome}
                        </Link>
                        {k.arquivado && <span className="crm-nota"> (arquivado)</span>}
                      </td>
                      <td>{k.tipo === 'tenant' ? 'Tenant' : 'Credor'}</td>
                      <td>{ROTULO_STATUS_MARCA[k.statusMarca]}</td>
                      <td>
                        <span className={classeSituacao(k.situacao.situacao)}>{ROTULO_SITUACAO[k.situacao.situacao]}</span>
                        {k.situacao.vigenteAte && <span className="crm-nota"> até {data(k.situacao.vigenteAte)}</span>}
                      </td>
                      <td>{k.liberacao.liberada ? (k.liberacao.usaLogo ? 'Liberada com logo' : 'Liberada') : <span className="text-estado-barrado">Bloqueada</span>}</td>
                      <td>{k.ofertasAtivas ?? 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Estados>
    </>
  );
}
