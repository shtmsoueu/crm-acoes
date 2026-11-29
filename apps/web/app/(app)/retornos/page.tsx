'use client';
// Retorno manual do Kolmeya (item 28): suba o relatório baixado do Kolmeya; a ação sai do CODACAO
// (A0142_…) do nome do arquivo ou da coluna "job". Sem isso, a pessoa escolhe a ação.
import type { JobPublico } from '@crm/contracts';
import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Botao, Entrada, Selecao } from '@/app/_ui/campos';
import { Erro, SemPermissao } from '@/app/_ui/estados';
import { ProgressoJob } from '@/app/_ui/job';
import { usePode } from '@/app/_ui/sessao';
import type { ResumoRetorno } from '@/lib/acoes';
import { api, ErroHttp } from '@/lib/api';
import { useJob } from '@/lib/jobs';
import { numero } from '@/lib/rotulos';

interface Pedido extends JobPublico {
  retornoId: string;
  acaoId: string;
}

export default function Retornos() {
  const pode = usePode('criar_acao');
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [acaoId, setAcaoId] = useState('');
  const [escolher, setEscolher] = useState<{ id: string; codigo: string; nome: string }[] | null>(null);
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);
  const enviando = useRef(false);
  const job = useJob(pedido);
  if (!pode) return <SemPermissao oQue="importar retornos" />;

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!arquivo || enviando.current) return;
    enviando.current = true;
    setOcupado(true);
    setErro(null);
    setPedido(null);
    try {
      const form = new FormData();
      form.append('arquivo', arquivo);
      if (acaoId) form.append('acaoId', acaoId);
      setPedido(await api<Pedido>('/retornos', { metodo: 'POST', corpo: form }));
      setEscolher(null);
    } catch (x) {
      if (x instanceof ErroHttp && x.codigo === 'acao_nao_identificada') {
        setEscolher((x.detalhes as { acoes: { id: string; codigo: string; nome: string }[] }).acoes);
      }
      setErro(x);
    } finally {
      enviando.current = false;
      setOcupado(false);
    }
  }

  const resumo = job?.status === 'concluido' ? (job.resultado as ResumoRetorno) : null;
  const desconhecidos = Object.entries(resumo?.statusNaoReconhecidos ?? {});

  return (
    <>
      <Cabecalho sobrelinha="Operação" titulo="Retorno do" destaque="Kolmeya" />
      <p className="crm-nota">
        No Kolmeya, baixe o relatório “Disparos” (ou o de respostas) e suba aqui. O CRM acha a ação pelo código no nome
        do job (ex.: A0142_SERASA_…), confere telefone e CPF, manda quem pediu para sair para a lista de supressão e gera
        o arquivo de blacklist para você subir no Kolmeya.
      </p>
      <form className="crm-secao grid gap-4" onSubmit={enviar}>
        <div className="grid gap-3 md:grid-cols-2 md:items-end">
          <Entrada
            rotulo="Relatório (CSV, TXT ou XLSX)"
            type="file"
            accept=".csv,.txt,.xlsx,text/csv,text/plain"
            onChange={(e) => {
              setArquivo(e.target.files?.[0] ?? null);
              setEscolher(null);
              setAcaoId('');
            }}
            required
          />
          {escolher && (
            <Selecao rotulo="Ação deste relatório" value={acaoId} onChange={(e) => setAcaoId(e.target.value)} required>
              <option value="">Escolha…</option>
              {escolher.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.codigo} · {a.nome}
                </option>
              ))}
            </Selecao>
          )}
        </div>
        {erro != null && !(escolher && acaoId) && <Erro erro={erro} />}
        <Botao ocupado={ocupado} disabled={!arquivo || (escolher != null && !acaoId)}>
          Importar
        </Botao>
      </form>
      {job && (
        <section className="crm-secao" aria-label="Resultado">
          <ProgressoJob job={job} />
          {resumo && pedido && (
            <div className="grid gap-2">
              <p>
                {numero(resumo.linhas)} linhas lidas · {numero(resumo.eventos)} eventos ·{' '}
                {numero(resumo.optOutsNovos)} pedidos de saída novos
                {resumo.blacklist ? ` · arquivo de blacklist com ${numero(resumo.blacklist)} linha(s)` : ''}
              </p>
              {desconhecidos.length > 0 && (
                <p className="text-estado-atencao-texto">
                  Status não reconhecidos: {desconhecidos.map(([v, n]) => `“${v}” (${numero(n)})`).join(', ')}
                </p>
              )}
              {(resumo.cpfDivergente ?? 0) > 0 && (
                <p className="crm-nota">{numero(resumo.cpfDivergente)} linha(s) com CPF diferente do enviado (ignoradas).</p>
              )}
              <Link className="crm-btn" href={`/acoes/${pedido.acaoId}#retorno`}>
                Abrir a ação
              </Link>
            </div>
          )}
        </section>
      )}
    </>
  );
}
