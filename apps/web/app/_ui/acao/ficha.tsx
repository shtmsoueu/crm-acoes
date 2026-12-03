'use client';
// Arquivos de uma exportação e a ficha de disparo do Kolmeya (item 26). Usado na tela da ação, na página
// da ficha e no passo 4 do assistente (item 27). Cada download é um link de uso único (15 min).
import { FileDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Botao } from '@/app/_ui/campos';
import { Erro } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { baixarArquivo, bytes, type DetalheExportacao } from '@/lib/acoes';
import { data } from '@/lib/marcas';
import { dataHora, moeda, numero, precoUnitario } from '@/lib/rotulos';

const simNao = (v: boolean) => (v ? 'SIM' : 'NÃO');

export function BotaoBaixar({ caminho, children }: { caminho: string; children: ReactNode }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<unknown>(null);
  return (
    <span className="grid gap-1">
      <Botao
        type="button"
        secundario
        ocupado={ocupado}
        onClick={async () => {
          setOcupado(true);
          setErro(null);
          try {
            await baixarArquivo(caminho);
          } catch (e) {
            setErro(e);
          } finally {
            setOcupado(false);
          }
        }}
      >
        <span className="crm-icone-texto">
          <FileDown aria-hidden="true" size={16} strokeWidth={1.75} /> {children}
        </span>
      </Botao>
      {erro != null && <Erro erro={erro} />}
    </span>
  );
}

/** Arquivos de uma exportação, com a conferência da contagem e o relatório de exceções. */
export function ArquivosExportacao({ d }: { d: DetalheExportacao }) {
  const podeExportar = usePode('exportar');
  return (
    <div className="crm-card grid gap-3">
      <strong>
        {d.manifesto.contagens.conferencia ? 'Contagem conferida' : 'A contagem NÃO confere'}:{' '}
        {numero(d.manifesto.contagens.entradas)} contatos = {numero(d.manifesto.contagens.linhas)} linhas +{' '}
        {numero(d.manifesto.contagens.excecoes)} exceções
      </strong>
      <ul className="grid gap-2">
        {d.arquivos.map((a, i) => (
          <li key={a.sha256} className="flex flex-wrap items-center gap-3">
            {podeExportar && a.disponivel && (
              <BotaoBaixar caminho={`/exportacoes/${d.id}/arquivos/${i}/link`}>Baixar</BotaoBaixar>
            )}
            <span className="crm-texto-quebra">
              {a.variacao && <span className="crm-selo">Variação {a.variacao}</span>} {a.nome}
            </span>
            <span className="crm-nota">
              {numero(a.linhas)} linhas · {bytes(a.bytes)}
            </span>
          </li>
        ))}
        <li className="flex flex-wrap items-center gap-3">
          {podeExportar && d.excecoes.disponivel && (
            <BotaoBaixar caminho={`/exportacoes/${d.id}/arquivos/excecoes/link`}>Baixar</BotaoBaixar>
          )}
          <span className="crm-texto-quebra">{d.excecoes.nome}</span>
          <span className="crm-nota">{numero(d.excecoes.linhas)} exceções (telefone e CPF mascarados)</span>
        </li>
      </ul>
      {!d.disponivel && (
        <p className="crm-nota">Os arquivos já foram removidos. Fica só o manifesto; gere uma nova exportação.</p>
      )}
      <details>
        <summary className="crm-link">Detalhes técnicos (manifesto e SHA-256)</summary>
        <ul className="grid gap-1">
          {[...d.arquivos, d.excecoes].map((a) => (
            <li key={a.sha256} className="crm-nota crm-texto-quebra">
              {a.nome} · <code>{a.sha256}</code>
            </li>
          ))}
        </ul>
        <pre className="crm-nota crm-texto-quebra">{JSON.stringify(d.manifesto, null, 2)}</pre>
      </details>
    </div>
  );
}

/** A ficha de disparo: passo a passo do "Novo envio" no Kolmeya, textos no pior caso, custo e checklist. */
export function FichaConteudo({ d }: { d: DetalheExportacao }) {
  const podeExportar = usePode('exportar');
  const [erro, setErro] = useState<unknown>(null);
  const f = d.ficha?.dados;
  if (!f) return null;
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
        <dt>Tipo de ação</dt>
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
        {numero(f.linhas)} SMS × {precoUnitario(f.precoSms)} = <strong>{moeda(f.custoEstimado)}</strong>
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
}
