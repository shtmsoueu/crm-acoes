'use client';
// Resumo da qualidade do lote (% OK, barrados por motivo, maior mensagem, A/B, rodízio, amostra).
// Usado na tela da ação e no passo 4 do assistente (item 27).
import { ROTULO_MOTIVO_EXCECAO, type MotivoExcecao } from '@crm/contracts';
import type { QualidadeLote } from '@/lib/acoes';
import { numero } from '@/lib/rotulos';

function Barras({ titulo, itens }: { titulo: string; itens: [string, number][] }) {
  const max = Math.max(1, ...itens.map(([, n]) => n));
  return (
    <figure className="grid gap-2">
      <figcaption className="crm-rotulo">{titulo}</figcaption>
      <div className="crm-barras">
        {itens.map(([rotulo, n]) => (
          <div key={rotulo} className="crm-barras__linha">
            <span>{rotulo}</span>
            <span className="crm-barras__trilho" aria-hidden="true">
              <span className="crm-barras__valor block" style={{ width: `${(n / max) * 100}%` }} />
            </span>
            <span>{numero(n)}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

export function Qualidade({ q }: { q: QualidadeLote }) {
  const motivos = Object.entries(q.porMotivo) as [MotivoExcecao, number][];
  return (
    <div className="grid gap-4">
      <div className="crm-grade-indicadores">
        <div className="crm-card crm-kpi--forte">
          <span className="crm-rotulo">Linhas OK</span>
          <strong className="crm-h2">{numero(q.linhas)}</strong>
          <span className="crm-nota">{q.percentualOk.toLocaleString('pt-BR')}% dos contatos</span>
        </div>
        <div className="crm-card">
          <span className="crm-rotulo">Barrados</span>
          <strong className="crm-h2">{numero(q.excecoes)}</strong>
          <span className="crm-nota">vão para o relatório de exceções</span>
        </div>
        <div className="crm-card">
          <span className="crm-rotulo">Maior mensagem</span>
          <strong className="crm-h2">{q.maiorMensagem ? `${q.maiorMensagem.unidades}/160` : '—'}</strong>
          <span className="crm-nota">{q.maiorMensagem?.codModelo ?? ''}</span>
        </div>
        <div className="crm-card">
          <span className="crm-rotulo">Telefones repetidos</span>
          <strong className="crm-h2">{numero(q.telefonesRepetidos)}</strong>
          <span className="crm-nota">
            {numero(q.leads)} leads · {numero(q.entradas)} contatos
          </span>
        </div>
      </div>
      <p className="crm-nota">
        Conferência: {numero(q.entradas)} contatos = {numero(q.linhas)} linhas + {numero(q.excecoes)}{' '}
        exceções. Janela do credor: {q.janela}.
      </p>
      {motivos.length > 0 && (
        <div className="overflow-x-auto">
          <table className="crm-tabela">
            <thead>
              <tr>
                <th scope="col">Motivo do bloqueio</th>
                <th scope="col">Contatos</th>
              </tr>
            </thead>
            <tbody>
              {motivos.map(([m, n]) => (
                <tr key={m}>
                  <td>{ROTULO_MOTIVO_EXCECAO[m]}</td>
                  <td>{numero(n)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        <Barras
          titulo="Variações A/B (linhas)"
          itens={Object.entries(q.porVariacao).map(([r, v]) => [`${r} · ${v.codModelo}`, v.linhas])}
        />
        {Object.keys(q.porWhatsapp).length > 0 && (
          <Barras titulo="Rodízio de WhatsApp" itens={Object.entries(q.porWhatsapp)} />
        )}
      </div>
      {Object.keys(q.porEstrato).length > 0 && (
        <div className="overflow-x-auto">
          <table className="crm-tabela">
            <thead>
              <tr>
                <th scope="col">Faixa de atraso</th>
                {Object.keys(q.porVariacao).map((r) => (
                  <th key={r} scope="col">
                    {r}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.entries(q.porEstrato).map(([faixa, porVar]) => (
                <tr key={faixa}>
                  <td>{faixa}</td>
                  {Object.keys(q.porVariacao).map((r) => (
                    <td key={r}>{numero(porVar[r] ?? 0)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {q.amostra.length > 0 && (
        <div className="grid gap-2">
          <h3 className="crm-h3">Amostra lida</h3>
          <ul className="grid gap-2">
            {q.amostra.map((a, i) => (
              <li key={i} className="crm-miolo">
                <span className="crm-nota">
                  {a.telefone} · {a.codModelo} ({a.variacao}) · {a.unidades}/160
                </span>
                <span>{a.texto}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
