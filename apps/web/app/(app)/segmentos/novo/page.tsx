'use client';
import { Database } from 'lucide-react';
import type { ConexaoPublica } from '@crm/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Botao, Entrada, Selecao } from '@/app/_ui/campos';
import { Estados, SemPermissao, useCarga, Vazio } from '@/app/_ui/estados';
import { ErroDetalhado } from '@/app/_ui/segmento/erro';
import { definicaoVazia, EditorDefinicao, limparDefinicao, type Definicao } from '@/app/_ui/segmento/editor';
import { usePode } from '@/app/_ui/sessao';
import { api, ErroHttp } from '@/lib/api';
import { ROTULO_TIPO_CONEXAO } from '@/lib/rotulos';

function Formulario({ conexoes }: { conexoes: ConexaoPublica[] }) {
  const router = useRouter();
  const [conexaoId, setConexaoId] = useState(conexoes[0]!.id);
  const conexao = conexoes.find((c) => c.id === conexaoId)!;
  const [nome, setNome] = useState('');
  const [descricao, setDescricao] = useState('');
  const [definicao, setDefinicao] = useState<Definicao>(() => definicaoVazia(conexao.tipo));
  const [sqlValido, setSqlValido] = useState(false);
  const [erro, setErro] = useState<unknown>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const ehBanco = conexao.tipo !== 'arquivo';

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (ehBanco && !sqlValido) {
      setErro(new Error('Valide o SQL antes de salvar.'));
      return;
    }
    setOcupado(true);
    setErro(null);
    setErros({});
    try {
      const r = await api<{ id: string }>('/segmentos', { corpo: { nome, descricao: descricao || undefined, conexaoId, definicao: limparDefinicao(definicao) } });
      router.push(`/segmentos/${r.id}`);
    } catch (e) {
      if (e instanceof ErroHttp) setErros(e.campos);
      setErro(e);
      setOcupado(false);
    }
  }

  return (
    <form className="grid gap-6" onSubmit={salvar} noValidate>
      <section className="crm-secao" aria-label="Identificação">
        <div className="grid gap-3 md:grid-cols-3">
          <Entrada rotulo="Nome do segmento" value={nome} onChange={(e) => setNome(e.target.value)} erro={erros.nome} />
          <Entrada rotulo="Descrição (opcional)" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
          <Selecao
            rotulo="Fonte de dados"
            value={conexaoId}
            onChange={(e) => {
              const nova = conexoes.find((c) => c.id === e.target.value)!;
              setConexaoId(nova.id);
              setDefinicao(definicaoVazia(nova.tipo));
              setSqlValido(false);
            }}
          >
            {conexoes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome} ({ROTULO_TIPO_CONEXAO[c.tipo]})
              </option>
            ))}
          </Selecao>
        </div>
      </section>
      <section className="crm-secao" aria-label="Definição">
        <EditorDefinicao key={conexaoId} tipo={conexao.tipo} colunasIniciais={conexao.tipo === 'arquivo' ? (conexao.colunas ?? []) : []} valor={definicao} aoMudar={setDefinicao} aoValidar={setSqlValido} modelo={(conexao.modeloMapeamento as Definicao['mapeamento'] | null | undefined) ?? null} />
      </section>
      {erro != null && <ErroDetalhado erro={erro} />}
      <div className="flex gap-4">
        <Botao type="submit" ocupado={ocupado}>
          Salvar versão 1
        </Botao>
        <Link className="crm-btn crm-btn--sec" href="/segmentos">
          Cancelar
        </Link>
      </div>
    </form>
  );
}

export default function NovoSegmento() {
  const pode = usePode('criar_acao');
  const carga = useCarga(() => api<ConexaoPublica[]>('/conexoes'), []);
  if (!pode) return <SemPermissao oQue="criar segmentos" />;
  return (
    <>
      <Cabecalho sobrelinha="Público" titulo="Novo" destaque="segmento" />
      <Estados
        carga={carga}
        vazio={
          <Vazio
            icone={Database}
            titulo="Nenhuma fonte de dados"
            acao={
              <Link href="/conexoes" className="crm-btn">
                Cadastrar fonte
              </Link>
            }
          >
            O segmento lê de uma conexão somente leitura ou de um arquivo CSV/XLSX.
          </Vazio>
        }
      >
        {(conexoes) => <Formulario conexoes={conexoes} />}
      </Estados>
    </>
  );
}
