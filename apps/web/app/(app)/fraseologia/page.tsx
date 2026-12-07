'use client';
// Doc 04 §6: biblioteca de textos, filtrável por credor, tipo de ação e status (última versão de cada código).
import { MessageSquareText } from 'lucide-react';
import { ROTULO_STATUS_FRASEOLOGIA, ROTULO_TIPO_ACAO, StatusFraseologia, TipoAcao } from '@crm/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Entrada, Selecao } from '@/app/_ui/campos';
import { Estados, useCarga, Vazio } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { api } from '@/lib/api';
import { classeStatusFraseologia, classeValidacao, rotuloValidacao, tipoDoTexto, type Fraseologia, type KitResumo } from '@/lib/marcas';

export default function PaginaBiblioteca() {
  const podeCriar = usePode('criar_acao');
  const [f, setF] = useState({ brandKitId: '', tipo: '', status: '', busca: '' });
  const kits = useCarga(() => api<KitResumo[]>('/marcas'), []);
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v.trim())).toString();
  const carga = useCarga(() => api<Fraseologia[]>(`/fraseologias${qs ? `?${qs}` : ''}`), [qs]);

  return (
    <>
      <Cabecalho sobrelinha="Fraseologia · SMS" titulo="Biblioteca de textos">
        <p className="crm-nota">Cada texto tem um código próprio (Cod_Modelo), que vai para o mailing e para o log. Texto aprovado não muda: editar cria nova versão.</p>
      </Cabecalho>
      {podeCriar && (
        <div>
          <Link href="/fraseologia/nova" className="crm-btn">
            Novo texto
          </Link>
        </div>
      )}
      <section className="crm-card grid gap-3 md:grid-cols-5">
        <Selecao rotulo="Credor" value={f.brandKitId} onChange={(e) => setF({ ...f, brandKitId: e.target.value })}>
          <option value="">Todos</option>
          {(kits.dados ?? []).filter((k) => k.tipo === 'credor').map((k) => (
            <option key={k.id} value={k.id}>
              {k.nome}
            </option>
          ))}
        </Selecao>
        <Selecao rotulo="Tipo de ação" value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}>
          <option value="">Todos</option>
          {TipoAcao.options.map((t) => (
            <option key={t} value={t}>
              {ROTULO_TIPO_ACAO[t]}
            </option>
          ))}
        </Selecao>
        <Selecao rotulo="Status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
          <option value="">Todos</option>
          {StatusFraseologia.options.map((o) => (
            <option key={o} value={o}>
              {ROTULO_STATUS_FRASEOLOGIA[o]}
            </option>
          ))}
        </Selecao>
        <Entrada rotulo="Buscar código ou texto" value={f.busca} onChange={(e) => setF({ ...f, busca: e.target.value })} />
      </section>

      <Estados
        carga={carga}
        vazio={
          <Vazio
            icone={MessageSquareText}
            titulo="Nenhum texto encontrado"
            acao={
              podeCriar ? (
                <Link href="/fraseologia/nova" className="crm-btn">
                  Novo texto
                </Link>
              ) : null
            }
          >
            {podeCriar ? 'Gere variações com código e validação de SMS, ou ajuste os filtros acima.' : 'Ajuste os filtros acima. Textos novos são criados por Analistas.'}
          </Vazio>
        }
      >
        {(itens) => (
          // Item 18: 4 colunas, texto quebrando dentro da célula: sem rolagem horizontal.
          <table className="crm-tabela w-full table-fixed">
            <colgroup>
              <col className="w-[170px]" />
              <col />
              <col className="w-[170px]" />
              <col className="w-[150px]" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">Código</th>
                <th scope="col">Texto</th>
                <th scope="col">Credor e tipo</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {itens.map((x) => (
                <tr key={x.id}>
                  <td className="crm-texto-quebra">
                    <Link href={`/fraseologia/${x.id}`} className="crm-link">
                      {x.codigo}
                    </Link>
                    <span className="crm-nota"> v{x.versao}</span>
                  </td>
                  <td className="crm-texto-quebra">
                    {x.texto}
                  </td>
                  <td className="crm-texto-quebra">
                    {x.brandKitNome}
                    <div>
                      <span className={tipoDoTexto(x).classe}>{tipoDoTexto(x).rotulo}</span>
                    </div>
                  </td>
                  <td>
                    <span className={classeStatusFraseologia(x.status)}>{ROTULO_STATUS_FRASEOLOGIA[x.status]}</span>
                    <div>
                      <span className={classeValidacao(x.validacao)}>{rotuloValidacao(x.validacao)}</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Estados>
    </>
  );
}
