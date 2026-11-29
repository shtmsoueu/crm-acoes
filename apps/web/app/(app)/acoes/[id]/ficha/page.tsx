'use client';
// Ficha de disparo (item 26): o passo a passo do "Novo envio" no Kolmeya, campo a campo.
// O PDF sai pela impressão do navegador ("Salvar em PDF"), sem dependência nova.
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Printer } from 'lucide-react';
import { useState } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Erro, Estados, useCarga, Vazio } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { baixarArquivo, type DetalheExportacao } from '@/lib/acoes';
import { api } from '@/lib/api';
import { data } from '@/lib/marcas';
import { dataHora, moeda, numero } from '@/lib/rotulos';

const simNao = (v: boolean) => (v ? 'SIM' : 'NÃO');

export default function Ficha() {
  const { id } = useParams<{ id: string }>();
  const exportacao = useSearchParams().get('exportacao');
  const podeExportar = usePode('exportar');
  const [erro, setErro] = useState<unknown>(null);
  const carga = useCarga(
    () => (exportacao ? api<DetalheExportacao>(`/exportacoes/${exportacao}`) : Promise.resolve(null)),
    [exportacao],
  );

  return (
    <div className="crm-ficha grid gap-6">
      <Cabecalho sobrelinha="Ficha de disparo · Kolmeya" titulo="Novo" destaque="envio">
        <span className="crm-nao-imprimir flex flex-wrap gap-2">
          <Link className="crm-btn crm-btn--sec" href={`/acoes/${id}#exportacoes`}>
            Voltar para a ação
          </Link>
          <button type="button" className="crm-btn crm-btn--sec" onClick={() => window.print()}>
            <span className="crm-icone-texto">
              <Printer aria-hidden="true" size={16} strokeWidth={1.75} /> Salvar em PDF
            </span>
          </button>
        </span>
      </Cabecalho>
      <Estados carga={carga}>
        {(d) => {
          const f = d?.ficha?.dados;
          if (!d || !f)
            return (
              <Vazio compacto icone={Printer} titulo="Esta exportação não tem ficha" acao={null}>
                A ficha sai com os formatos do Kolmeya. Gere o arquivo com um deles.
              </Vazio>
            );
          return (
            <>
              {f.avisos.length > 0 && (
                <section className="crm-secao" aria-label="Avisos">
                  <ul className="grid gap-1">
                    {f.avisos.map((a) => (
                      <li key={a} className="text-estado-atencao-texto">
                        {a}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              <section className="crm-secao" aria-labelledby="ficha-acao">
                <h2 id="ficha-acao" className="crm-h2">
                  Ação {f.acao.codigo}
                </h2>
                <dl className="crm-resumo">
                  <dt>Nome</dt>
                  <dd>{f.acao.nome}</dd>
                  <dt>Carteira</dt>
                  <dd>{f.acao.credor}</dd>
                  <dt>Fase</dt>
                  <dd>{f.acao.fase}</dd>
                  <dt>Gerada em</dt>
                  <dd>{dataHora(d.criadoEm)}</dd>
                </dl>
              </section>

              <section className="crm-secao" aria-labelledby="ficha-passos">
                <h2 id="ficha-passos" className="crm-h2">
                  No Kolmeya, em “Novo envio”
                </h2>
                <ol className="crm-ficha-passos">
                  <li>
                    Produto: <strong>{f.produto.rotulo}</strong> <code>{f.produto.valor}</code>
                  </li>
                  <li>
                    Centro de custo:{' '}
                    <strong>{f.centroCusto ? `${f.centroCusto.nome} (id ${f.centroCusto.id})` : 'NÃO CADASTRADO'}</strong>
                  </li>
                  {f.faixaScore && (
                    <li>
                      Faixa de score: <strong>{f.faixaScore.rotulo}</strong>
                    </li>
                  )}
                  <li>
                    Remover histórico negativo: <strong>{simNao(f.removerHistoricoNegativo)}</strong>
                  </li>
                  <li>
                    Ignorar blacklist: <strong>{simNao(f.ignorarBlacklist)}</strong>
                  </li>
                  <li>
                    Remover Não Perturbe: <strong>{simNao(f.removerNaoPerturbe)}</strong>
                  </li>
                  <li>
                    Remover duplicados: <strong>{f.removerDuplicados}</strong>
                  </li>
                  <li>
                    Layout: <strong>{f.layout.rotulo}</strong> ({f.layout.id})
                  </li>
                  <li>
                    Broker: <strong>{f.broker.rotulo}</strong> ({f.broker.id})
                  </li>
                  <li>
                    Lote: <strong>{f.lote.rotulo}</strong>
                  </li>
                  <li>
                    Início:{' '}
                    <strong>
                      {f.inicio.data && f.inicio.hora ? `${data(f.inicio.data)} às ${f.inicio.hora}` : 'A DEFINIR'}
                    </strong>{' '}
                    · janela {f.inicio.janela}
                  </li>
                  <li>
                    Arquivos (um por texto):
                    <ul className="grid gap-1">
                      {f.arquivos.map((a) => (
                        <li key={a.nome} className="crm-texto-quebra">
                          <code>{a.nome}</code> · variação {a.variacao} · {a.codModelo} · {numero(a.linhas)} linhas
                        </li>
                      ))}
                    </ul>
                  </li>
                </ol>
              </section>

              <section className="crm-secao" aria-labelledby="ficha-textos">
                <h2 id="ficha-textos" className="crm-h2">
                  Textos
                </h2>
                {f.textos.map((t) => (
                  <div key={t.codModelo} className="crm-card grid gap-1">
                    <strong>
                      Variação {t.variacao} · {t.codModelo}
                    </strong>
                    <span className="crm-texto-quebra">{t.mensagemPlataforma ?? t.texto}</span>
                    <span className="crm-nota crm-texto-quebra">
                      Pior caso ({t.caracteres} de 160): {t.piorCaso}
                    </span>
                  </div>
                ))}
              </section>

              <section className="crm-secao" aria-labelledby="ficha-custo">
                <h2 id="ficha-custo" className="crm-h2">
                  Custo estimado
                </h2>
                <p>
                  {numero(f.linhas)} SMS × {moeda(f.precoSms)} = <strong>{moeda(f.custoEstimado)}</strong>
                </p>
              </section>

              <section className="crm-secao" aria-labelledby="ficha-check">
                <h2 id="ficha-check" className="crm-h2">
                  Conferi antes de subir
                </h2>
                <ul className="grid gap-2">
                  {f.checklist.map((c) => (
                    <li key={c}>☐ {c}</li>
                  ))}
                </ul>
              </section>

              {podeExportar && d.ficha?.arquivo.disponivel && (
                <div className="crm-nao-imprimir flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    className="crm-btn crm-btn--sec"
                    onClick={async () => {
                      setErro(null);
                      try {
                        await baixarArquivo(`/exportacoes/${d.id}/arquivos/ficha/link`);
                      } catch (e) {
                        setErro(e);
                      }
                    }}
                  >
                    Baixar a ficha em texto (.md)
                  </button>
                  {erro != null && <Erro erro={erro} />}
                </div>
              )}
            </>
          );
        }}
      </Estados>
    </div>
  );
}
