'use client';
import { Users } from 'lucide-react';
import Link from 'next/link';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Estados, useCarga, Vazio } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { api } from '@/lib/api';
import { dataHora, numero, ROTULO_TIPO_CONEXAO } from '@/lib/rotulos';

interface ItemSegmento {
  id: string;
  nome: string;
  descricao: string | null;
  versaoAtual: number;
  atualizadoEm: string;
  conexaoNome: string;
  conexaoTipo: string;
  snapshots: number;
}

export default function Segmentos() {
  const podeCriar = usePode('criar_acao');
  const carga = useCarga(() => api<ItemSegmento[]>('/segmentos'), []);
  return (
    <>
      <Cabecalho sobrelinha="Público" titulo="Segmentos" destaque="de clientes">
        {podeCriar && (
          <Link href="/segmentos/novo" className="crm-btn">
            Novo segmento
          </Link>
        )}
      </Cabecalho>
      <section className="crm-secao" aria-label="Lista de segmentos">
        <Estados
          carga={carga}
          vazio={
            <Vazio
              icone={Users}
              titulo="Nenhum segmento ainda"
              acao={
                podeCriar ? (
                  <Link href="/segmentos/novo" className="crm-btn">
                    Novo segmento
                  </Link>
                ) : null
              }
            >
              {podeCriar ? (
                <>
                  O segmento define o público da ação a partir de uma <Link className="crm-link" href="/conexoes">conexão ou arquivo</Link>.
                </>
              ) : (
                'Quando um Analista criar segmentos, eles aparecem aqui.'
              )}
            </Vazio>
          }
        >
          {(lista) => (
            <div className="overflow-x-auto">
              <table className="crm-tabela">
                <thead>
                  <tr>
                    <th scope="col">Segmento</th>
                    <th scope="col">Fonte</th>
                    <th scope="col">Versão</th>
                    <th scope="col">Retratos</th>
                    <th scope="col">Atualizado</th>
                  </tr>
                </thead>
                <tbody>
                  {lista.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <Link className="crm-link" href={`/segmentos/${s.id}`}>
                          {s.nome}
                        </Link>
                        {s.descricao && <div className="crm-nota">{s.descricao}</div>}
                      </td>
                      <td>
                        {s.conexaoNome} <span className="crm-nota">({ROTULO_TIPO_CONEXAO[s.conexaoTipo]})</span>
                      </td>
                      <td>v{s.versaoAtual}</td>
                      <td>{numero(s.snapshots)}</td>
                      <td>{dataHora(s.atualizadoEm)}</td>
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
