'use client';
// Trilha de auditoria legível (item 17): rótulo em português, filtros por evento, pessoa e período
// (datas de São Paulo) e paginação de 50.
import { ScrollText } from 'lucide-react';
import { useState } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Entrada, Selecao } from '@/app/_ui/campos';
import { Estados, SemPermissao, useCarga, Vazio } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { api } from '@/lib/api';
import { dataHora, numero } from '@/lib/rotulos';

interface Evento {
  id: string;
  acao: string;
  rotulo: string;
  entidade: string | null;
  usuarioNome: string | null;
  ip: string | null;
  metadados: Record<string, unknown> | null;
  criadoEm: string;
}

interface Pagina {
  itens: Evento[];
  total: number;
  pagina: number;
  porPagina: number;
  eventos: { valor: string; rotulo: string }[];
  usuarios: { id: string; nome: string }[];
}

const GRUPOS: Record<string, string> = {
  'auth.': 'Acesso (todos)',
  'acao.': 'Ações (todos)',
  'exportacao.': 'Downloads de arquivo (todos)',
  'fraseologia.': 'Textos (todos)',
  'marca.': 'Marcas (todos)',
  'retorno.': 'Retornos (todos)',
  'usuario.': 'Usuários (todos)',
};

/** Detalhes em "chave: valor", sem JSON cru. */
function detalhes(m: Record<string, unknown> | null): string {
  if (!m) return '—';
  return Object.entries(m)
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(' · ');
}

export default function Auditoria() {
  const pode = usePode('usuarios');
  const [filtro, setFiltro] = useState({ evento: '', usuario: '', de: '', ate: '' });
  const [pagina, setPagina] = useState(1);
  const consulta = new URLSearchParams(
    Object.entries({ ...filtro, pagina: String(pagina) }).filter(([, v]) => v) as [string, string][],
  ).toString();
  const carga = useCarga(() => api<Pagina>(`/auditoria?${consulta}`), [consulta]);
  if (!pode) return <SemPermissao oQue="a trilha de auditoria" />;
  const mudar = (p: Partial<typeof filtro>) => {
    setFiltro({ ...filtro, ...p });
    setPagina(1);
  };

  return (
    <>
      <Cabecalho sobrelinha="Segurança" titulo="Trilha de" destaque="auditoria" />
      <section className="crm-secao" aria-label="Filtros">
        <div className="grid gap-3 md:grid-cols-4">
          <Selecao rotulo="Evento" value={filtro.evento} onChange={(e) => mudar({ evento: e.target.value })}>
            <option value="">Todos</option>
            {Object.entries(GRUPOS).map(([v, r]) => (
              <option key={v} value={v}>
                {r}
              </option>
            ))}
            {carga.dados?.eventos.map((e) => (
              <option key={e.valor} value={e.valor}>
                {e.rotulo}
              </option>
            ))}
          </Selecao>
          <Selecao rotulo="Pessoa" value={filtro.usuario} onChange={(e) => mudar({ usuario: e.target.value })}>
            <option value="">Todas</option>
            {carga.dados?.usuarios.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nome}
              </option>
            ))}
          </Selecao>
          <Entrada rotulo="De" type="date" value={filtro.de} onChange={(e) => mudar({ de: e.target.value })} />
          <Entrada rotulo="Até" type="date" value={filtro.ate} onChange={(e) => mudar({ ate: e.target.value })} />
        </div>
      </section>
      <section className="crm-secao" aria-label="Eventos">
        <Estados carga={carga}>
          {(p) =>
            p.itens.length === 0 ? (
              <Vazio compacto icone={ScrollText} titulo="Nenhum evento com esses filtros" acao={null}>
                Mude o período ou o tipo de evento.
              </Vazio>
            ) : (
              <>
                <table className="crm-tabela">
                  <thead>
                    <tr>
                      <th scope="col">Quando</th>
                      <th scope="col">O que aconteceu</th>
                      <th scope="col">Quem</th>
                      <th scope="col">IP</th>
                      <th scope="col">Detalhes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.itens.map((e) => (
                      <tr key={e.id}>
                        <td>{dataHora(e.criadoEm)}</td>
                        <td>{e.rotulo}</td>
                        <td>{e.usuarioNome ?? 'Sistema'}</td>
                        <td>{e.ip ?? '—'}</td>
                        <td className="crm-nota crm-texto-quebra">{detalhes(e.metadados)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    className="crm-btn crm-btn--sec"
                    disabled={p.pagina <= 1}
                    onClick={() => setPagina(p.pagina - 1)}
                  >
                    Anterior
                  </button>
                  <span className="crm-nota">
                    Página {p.pagina} de {Math.max(1, Math.ceil(p.total / p.porPagina))} · {numero(p.total)} eventos
                  </span>
                  <button
                    type="button"
                    className="crm-btn crm-btn--sec"
                    disabled={p.pagina * p.porPagina >= p.total}
                    onClick={() => setPagina(p.pagina + 1)}
                  >
                    Próxima
                  </button>
                </div>
              </>
            )
          }
        </Estados>
        <p className="crm-nota">CPF e CNPJ aparecem sempre mascarados.</p>
      </section>
    </>
  );
}
