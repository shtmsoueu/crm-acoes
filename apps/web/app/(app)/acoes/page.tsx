'use client';
// Lista de ações: em que etapa cada uma está e o botão do próximo passo. Filtro por etapa e por credor.
import { proximoPasso, ROTULO_STATUS_ACAO, type StatusAcao } from '@crm/contracts';
import { Megaphone } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Selecao } from '@/app/_ui/campos';
import { Estados, useCarga, Vazio } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import type { ItemAcao } from '@/lib/acoes';
import { api } from '@/lib/api';
import { corCredor } from '@/lib/marcas';
import { dataHora, numero } from '@/lib/rotulos';

/** Onde o botão do próximo passo leva, na linha do tempo da ação. */
const ANCORA: Partial<Record<StatusAcao, string>> = {
  rascunho: 'etapa-conferencia',
  pronta: 'etapa-arquivo',
  arquivo_gerado: 'etapa-disparo',
  disparada: 'etapa-retorno',
  retorno_importado: 'etapa-conclusao',
};

function ProximoPasso({ a }: { a: ItemAcao }) {
  const regerar = a.regrasAntigas && a.status === 'arquivo_gerado';
  const rotulo = regerar ? 'Gerar arquivo' : proximoPasso(a.status);
  if (!rotulo) return null;
  const href = a.status === 'disparada' ? `/retornos?acao=${a.id}` : `/acoes/${a.id}#${regerar ? 'etapa-arquivo' : ANCORA[a.status]}`;
  return (
    <Link className="crm-btn crm-btn--sec" href={href}>
      {rotulo}
    </Link>
  );
}

export default function Acoes() {
  const podeCriar = usePode('criar_acao');
  const [arquivadas, setArquivadas] = useState(false);
  const [etapa, setEtapa] = useState('');
  const [credor, setCredor] = useState('');
  const carga = useCarga(() => api<ItemAcao[]>(`/acoes${arquivadas ? '?arquivadas=1' : ''}`), [arquivadas]);
  const credores = [...new Map((carga.dados ?? []).map((a) => [a.brandKitId, a.credor])).entries()];
  return (
    <>
      <Cabecalho sobrelinha="Operação" titulo="Ações" destaque="de cobrança">
        {podeCriar && (
          <Link href="/acoes/nova" className="crm-btn">
            Nova ação
          </Link>
        )}
      </Cabecalho>
      <div className="flex flex-wrap items-end gap-3">
        <Selecao rotulo="Etapa" value={etapa} onChange={(e) => setEtapa(e.target.value)}>
          <option value="">Todas</option>
          {Object.entries(ROTULO_STATUS_ACAO)
            .filter(([k]) => k !== 'arquivada')
            .map(([k, r]) => (
              <option key={k} value={k}>
                {r}
              </option>
            ))}
        </Selecao>
        <Selecao rotulo="Credor" value={credor} onChange={(e) => setCredor(e.target.value)}>
          <option value="">Todos</option>
          {credores.map(([id, nome]) => (
            <option key={id} value={id}>
              {nome}
            </option>
          ))}
        </Selecao>
        <label className="crm-nota inline-flex items-center gap-2">
          <input type="checkbox" checked={arquivadas} onChange={(e) => setArquivadas(e.target.checked)} /> Mostrar arquivadas
        </label>
      </div>
      <section className="crm-secao" aria-label="Lista de ações">
        <Estados
          carga={carga}
          vazio={
            <Vazio icone={Megaphone} titulo={arquivadas ? 'Nenhuma ação arquivada' : 'Nenhuma ação ainda'} acao={null}>
              {podeCriar
                ? 'Use “Nova ação” acima para escolher o público, os textos e o horário.'
                : 'Quando um Analista criar ações, elas aparecem aqui.'}
            </Vazio>
          }
        >
          {(lista) => {
            const filtradas = lista.filter((a) => (!etapa || a.status === etapa) && (!credor || a.brandKitId === credor));
            return filtradas.length === 0 ? (
              <p className="crm-nota">Nenhuma ação com esse filtro.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="crm-tabela">
                  <thead>
                    <tr>
                      <th scope="col">Ação</th>
                      <th scope="col">Tipo</th>
                      <th scope="col">Credor</th>
                      <th scope="col">Público</th>
                      <th scope="col">Textos</th>
                      <th scope="col">Etapa</th>
                      <th scope="col">Próximo passo</th>
                      <th scope="col">Atualizada</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtradas.map((a) => (
                      <tr key={a.id}>
                        <td>
                          <Link className="crm-link" href={`/acoes/${a.id}`}>
                            {a.nome}
                          </Link>
                          <div className="crm-nota">
                            {a.codigo} · {a.segmento}
                          </div>
                        </td>
                        <td>{a.tipoDescrito}</td>
                        <td>
                          <span className="crm-chip-credor" style={corCredor({ tipo: 'credor', cores: a.credorCores })}>
                            {a.credor}
                          </span>
                        </td>
                        <td>{numero(a.publico)}</td>
                        <td>{a.codModelos ?? '—'}</td>
                        <td>
                          {ROTULO_STATUS_ACAO[a.status]}
                          {a.regrasAntigas && (
                            <div>
                              <span className="crm-selo crm-selo--barrado">Gerada com regras antigas</span>
                            </div>
                          )}
                        </td>
                        <td>{(podeCriar || a.status === 'disparada') && <ProximoPasso a={a} />}</td>
                        <td>{dataHora(a.atualizadoEm)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }}
        </Estados>
      </section>
    </>
  );
}
