'use client';
// Funil de higienização (doc 02 §6): cada etapa mostra entrada − descartes = saída.
import { ROTULO_ETAPA, type Funil as TFunil, type LeadMascarado } from '@crm/contracts';
import { moeda, numero, rotuloMotivo } from '@/lib/rotulos';

export function Funil({ funil }: { funil: TFunil }) {
  return (
    <div className="overflow-x-auto">
      <table className="crm-tabela">
        <caption className="sr-only">Funil de higienização</caption>
        <thead>
          <tr>
            <th scope="col">Etapa</th>
            <th scope="col">Entrada</th>
            <th scope="col">Descartes</th>
            <th scope="col">Saída</th>
            <th scope="col">Motivos</th>
          </tr>
        </thead>
        <tbody>
          {funil.etapas.map((e) => {
            const total = Object.values(e.descartes).reduce((a, b) => a + b, 0);
            const motivos = [
              ...Object.entries(e.descartes).map(([k, v]) => `${rotuloMotivo(k)}: ${numero(v)}`),
              ...Object.entries(e.avisos ?? {}).map(([k, v]) => `${rotuloMotivo(k)}: ${numero(v)} (aviso)`),
            ];
            return (
              <tr key={e.etapa}>
                <td>{ROTULO_ETAPA[e.etapa]}</td>
                <td>{numero(e.entrada)}</td>
                <td>{total ? `− ${numero(total)}` : '0'}</td>
                <td className="crm-destaque">{numero(e.saida)}</td>
                <td className="crm-nota" style={{ whiteSpace: 'normal', textAlign: 'left' }}>
                  {motivos.length ? motivos.join(' · ') : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td className="crm-destaque">Total</td>
            <td>{numero(funil.entrada)}</td>
            <td>− {numero(funil.entrada - funil.saida)}</td>
            <td className="crm-destaque">{numero(funil.saida)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Amostra de até 20 leads. Tudo já vem mascarado da API (CPF ***.456.789-**, telefone e e-mail parciais). */
export function Amostra({ leads }: { leads: LeadMascarado[] }) {
  if (!leads.length) return <p className="crm-nota">Nenhum cliente passou pelo funil.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="crm-tabela">
        <caption className="sr-only">Amostra mascarada</caption>
        <thead>
          <tr>
            <th scope="col">Nome</th>
            <th scope="col">Primeiro nome</th>
            <th scope="col">CPF/CNPJ</th>
            <th scope="col">Celular</th>
            <th scope="col">E-mail</th>
            <th scope="col">Credor</th>
            <th scope="col">Banco de origem</th>
            <th scope="col">Atraso</th>
            <th scope="col">Faixa</th>
            <th scope="col">Dívida</th>
          </tr>
        </thead>
        <tbody>
          {leads.map((l, i) => (
            <tr key={`${l.id_externo}-${i}`}>
              <td>{l.nome_completo}</td>
              <td>{l.primeiro_nome}</td>
              <td>{l.cpf_cnpj}</td>
              <td>{l.telefones[0]?.e164 ?? '—'}</td>
              <td>{l.emails[0] ?? '—'}</td>
              <td>{l.credor}</td>
              <td>{l.banco_origem ? (l.banco_origem_nome ?? `${l.banco_origem} (sem nome)`) : '—'}</td>
              <td>{numero(l.dias_atraso)}</td>
              <td>{l.faixa_atraso ?? '—'}</td>
              <td>{moeda(l.valor_divida)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
