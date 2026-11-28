'use client';
import Link from 'next/link';
import { ScrollText } from 'lucide-react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Estados, SemPermissao, useCarga, Vazio } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { api } from '@/lib/api';
import { dataHora } from '@/lib/rotulos';

interface Evento {
  id: string;
  acao: string;
  entidade: string | null;
  usuarioNome: string | null;
  ip: string | null;
  metadados: Record<string, unknown> | null;
  criadoEm: string;
}

export default function Auditoria() {
  const pode = usePode('usuarios');
  const carga = useCarga(() => api<Evento[]>('/auditoria?limite=200'), []);
  if (!pode) return <SemPermissao oQue="a trilha de auditoria" />;

  return (
    <>
      <Cabecalho sobrelinha="Segurança" titulo="Trilha de" destaque="auditoria" />
      <section className="crm-secao" aria-label="Eventos">
        <Estados
          carga={carga}
          vazio={
            <Vazio
              icone={ScrollText}
              titulo="Nenhum evento ainda"
              acao={
                <Link href="/usuarios" className="crm-btn crm-btn--sec">
                  Ver usuários
                </Link>
              }
            >
              Logins, alterações e exportações aparecem aqui assim que acontecerem.
            </Vazio>
          }
        >
          {(eventos) => (
            <div className="overflow-x-auto">
              <table className="crm-tabela">
                <thead>
                  <tr>
                    <th scope="col">Quando</th>
                    <th scope="col">Evento</th>
                    <th scope="col">Quem</th>
                    <th scope="col">IP</th>
                    <th scope="col">Detalhes</th>
                  </tr>
                </thead>
                <tbody>
                  {eventos.map((e) => (
                    <tr key={e.id}>
                      <td>{dataHora(e.criadoEm)}</td>
                      <td>
                        <code>{e.acao}</code>
                      </td>
                      <td>{e.usuarioNome ?? '—'}</td>
                      <td>{e.ip ?? '—'}</td>
                      <td className="max-w-md truncate" title={e.metadados ? JSON.stringify(e.metadados) : undefined}>
                        {e.metadados ? JSON.stringify(e.metadados) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Estados>
        <p className="crm-nota">Mostra os 200 eventos mais recentes. CPF e CNPJ aparecem sempre mascarados.</p>
      </section>
    </>
  );
}
