'use client';
import { ROTULO_FASE, ROTULO_STATUS_ACAO } from '@crm/contracts';
import { Megaphone } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Estados, useCarga, Vazio } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import type { ItemAcao } from '@/lib/acoes';
import { api } from '@/lib/api';
import { classeFase, corCredor } from '@/lib/marcas';
import { dataHora, numero } from '@/lib/rotulos';

export default function Acoes() {
  const podeCriar = usePode('criar_acao');
  const [arquivadas, setArquivadas] = useState(false);
  const carga = useCarga(() => api<ItemAcao[]>(`/acoes${arquivadas ? '?arquivadas=1' : ''}`), [arquivadas]);
  return (
    <>
      <Cabecalho sobrelinha="Operação" titulo="Ações" destaque="de cobrança">
        {podeCriar && (
          <Link href="/acoes/nova" className="crm-btn">
            Nova ação →
          </Link>
        )}
      </Cabecalho>
      <label className="crm-nota inline-flex items-center gap-2">
        <input type="checkbox" checked={arquivadas} onChange={(e) => setArquivadas(e.target.checked)} />{' '}
        Mostrar arquivadas
      </label>
      <section className="crm-secao" aria-label="Lista de ações">
        <Estados
          carga={carga}
          vazio={
            <Vazio
              icone={Megaphone}
              titulo="Nenhuma ação ainda"
              acao={
                podeCriar ? (
                  <Link href="/acoes/nova" className="crm-btn">
                    Nova ação →
                  </Link>
                ) : null
              }
            >
              {podeCriar
                ? 'A ação junta credor, fase da régua, público, textos aprovados e o perfil da plataforma, e gera o mailing.'
                : 'Quando um Analista criar ações, elas aparecem aqui.'}
            </Vazio>
          }
        >
          {(lista) => (
            <div className="overflow-x-auto">
              <table className="crm-tabela">
                <thead>
                  <tr>
                    <th scope="col">Ação</th>
                    <th scope="col">Fase</th>
                    <th scope="col">Credor</th>
                    <th scope="col">Público</th>
                    <th scope="col">Cod_Modelo</th>
                    <th scope="col">Situação</th>
                    <th scope="col">Atualizada</th>
                  </tr>
                </thead>
                <tbody>
                  {lista.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <Link className="crm-link" href={`/acoes/${a.id}`}>
                          {a.nome}
                        </Link>
                        <div className="crm-nota">{a.segmento}</div>
                      </td>
                      <td>
                        <span className={classeFase(a.fase)}>{ROTULO_FASE[a.fase]}</span>
                      </td>
                      <td>
                        <span
                          className="crm-chip-credor"
                          style={corCredor({ tipo: 'credor', cores: a.credorCores })}
                        >
                          {a.credor}
                        </span>
                      </td>
                      <td>{numero(a.publico)}</td>
                      <td>{a.codModelos ?? '—'}</td>
                      <td>{ROTULO_STATUS_ACAO[a.status]}</td>
                      <td>{dataHora(a.atualizadoEm)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Estados>
      </section>
    </>
  );
}
