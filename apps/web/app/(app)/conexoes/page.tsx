'use client';
// Conexões (doc 02 §3): modo A (PostgreSQL / SQL Server somente leitura) e modo C (upload CSV/XLSX).
// Plano SMS (docs/14): o modo A está congelado; sem NEXT_PUBLIC_CONEXOES_DIRETAS=1 só aparece o arquivo.
// A senha só vai do navegador para a API; nunca volta (a lista não tem credenciais).
import { Database } from 'lucide-react';
import type { ConexaoPublica, ResultadoTesteConexao } from '@crm/contracts';
import { useState, type FormEvent } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Botao, Caixa, Entrada, Selecao } from '@/app/_ui/campos';
import { Aviso, Erro, Estados, Sucesso, useCarga, Vazio } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { api, ErroHttp } from '@/lib/api';
import { CONEXOES_DIRETAS } from '@/lib/recursos';
import { dataHora, numero, ROTULO_TIPO_CONEXAO } from '@/lib/rotulos';

const ROTULO_STATUS = { nao_testada: 'Não testada', ok: 'OK', erro: 'Com erro' } as const;
const SELO_STATUS = {
  nao_testada: 'crm-selo--atencao',
  ok: 'crm-selo--ok',
  erro: 'crm-selo--barrado',
} as const;
const ROTULO_CATEGORIA: Record<string, string> = {
  rede: 'Rede',
  credencial: 'Credencial',
  permissao: 'Permissão',
  timeout: 'Tempo esgotado',
  tls: 'TLS/certificado',
  bloqueado: 'Endereço bloqueado',
  consulta: 'Consulta',
  desconhecido: 'Desconhecido',
};
const PORTA_PADRAO = { postgresql: '5432', sqlserver: '1433' } as const;

function NovaConexaoBd({ aoCriar }: { aoCriar: () => void }) {
  const vazio = {
    nome: '',
    tipo: 'postgresql' as 'postgresql' | 'sqlserver',
    host: '',
    porta: '5432',
    banco: '',
    usuario: '',
    senha: '',
    tls: true,
    verificarCertificado: true,
  };
  const [f, setF] = useState(vazio);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setErro(null);
    setErros({});
    setOk(false);
    try {
      await api('/conexoes', { corpo: { ...f, porta: Number(f.porta) } });
      setF(vazio);
      setOk(true);
      aoCriar();
    } catch (e) {
      if (e instanceof ErroHttp && Object.keys(e.campos).length) setErros(e.campos);
      else setErro(e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form className="grid gap-3" onSubmit={enviar} noValidate>
      <div className="grid gap-3 md:grid-cols-3">
        <Entrada
          rotulo="Nome da conexão"
          value={f.nome}
          onChange={(e) => setF({ ...f, nome: e.target.value })}
          erro={erros.nome}
        />
        <Selecao
          rotulo="Banco de dados"
          value={f.tipo}
          onChange={(e) => {
            const tipo = e.target.value as 'postgresql' | 'sqlserver';
            setF({ ...f, tipo, porta: PORTA_PADRAO[tipo] });
          }}
        >
          <option value="postgresql">PostgreSQL</option>
          <option value="sqlserver">SQL Server</option>
        </Selecao>
        <Entrada
          rotulo="Host"
          value={f.host}
          onChange={(e) => setF({ ...f, host: e.target.value })}
          erro={erros.host}
          ajuda="Endereço público com IP da plataforma liberado."
        />
        <Entrada
          rotulo="Porta"
          inputMode="numeric"
          value={f.porta}
          onChange={(e) => setF({ ...f, porta: e.target.value.replace(/\D/g, '') })}
          erro={erros.porta}
        />
        <Entrada
          rotulo="Banco"
          value={f.banco}
          onChange={(e) => setF({ ...f, banco: e.target.value })}
          erro={erros.banco}
        />
        <Entrada
          rotulo="Usuário (somente leitura)"
          autoComplete="off"
          value={f.usuario}
          onChange={(e) => setF({ ...f, usuario: e.target.value })}
          erro={erros.usuario}
        />
        <Entrada
          rotulo="Senha"
          type="password"
          autoComplete="new-password"
          value={f.senha}
          onChange={(e) => setF({ ...f, senha: e.target.value })}
          erro={erros.senha}
          ajuda="Guardada cifrada. Nunca é exibida de novo."
        />
      </div>
      <div className="flex flex-wrap gap-6">
        <Caixa rotulo="Usar TLS" checked={f.tls} onChange={(e) => setF({ ...f, tls: e.target.checked })} />
        <Caixa
          rotulo="Verificar certificado"
          checked={f.verificarCertificado}
          disabled={!f.tls}
          onChange={(e) => setF({ ...f, verificarCertificado: e.target.checked })}
        />
      </div>
      {erro != null && <Erro erro={erro} />}
      {ok && <Sucesso>Conexão salva. Use “Testar conexão” na lista para conferir o acesso.</Sucesso>}
      <Botao type="submit" ocupado={ocupado}>
        Salvar conexão
      </Botao>
    </form>
  );
}

function EnviarArquivo({ aoCriar }: { aoCriar: () => void }) {
  const [nome, setNome] = useState('');
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<unknown>(null);
  const [ok, setOk] = useState<ConexaoPublica | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!arquivo) {
      setErros({ arquivo: 'Escolha um arquivo CSV ou XLSX.' });
      return;
    }
    setOcupado(true);
    setErro(null);
    setErros({});
    setOk(null);
    const form = new FormData();
    form.append('nome', nome);
    form.append('arquivo', arquivo);
    try {
      setOk(await api<ConexaoPublica>('/conexoes/arquivo', { corpo: form }));
      setNome('');
      setArquivo(null);
      (e.target as HTMLFormElement).reset();
      aoCriar();
    } catch (e) {
      if (e instanceof ErroHttp && Object.keys(e.campos).length) setErros(e.campos);
      else setErro(e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form className="grid gap-3" onSubmit={enviar} noValidate>
      <div className="grid gap-3 md:grid-cols-2">
        <Entrada
          rotulo="Nome da base"
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          erro={erros.nome}
        />
        <Entrada
          rotulo="Arquivo"
          type="file"
          accept=".csv,.txt,.xlsx"
          onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
          erro={erros.arquivo}
          ajuda="CSV (UTF-8 ou Windows-1252, ; ou ,) ou XLSX, até 50 MB. Fica cifrado em repouso."
        />
      </div>
      {erro != null && <Erro erro={erro} />}
      {ok && (
        <Sucesso>
          <strong>Arquivo recebido.</strong>
          <span>
            {numero(ok.linhas)} linhas, {ok.colunas?.length ?? 0} colunas: {ok.colunas?.join(', ')}
          </span>
        </Sucesso>
      )}
      <Botao type="submit" ocupado={ocupado}>
        Enviar arquivo
      </Botao>
    </form>
  );
}

function LinhaConexao({
  c,
  podeGerir,
  aoMudar,
}: {
  c: ConexaoPublica;
  podeGerir: boolean;
  aoMudar: () => void;
}) {
  const [teste, setTeste] = useState<ResultadoTesteConexao | null>(null);
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState<'testar' | 'remover' | null>(null);
  const [confirmar, setConfirmar] = useState(false);

  async function testar() {
    setOcupado('testar');
    setErro(null);
    setTeste(null);
    try {
      setTeste(await api<ResultadoTesteConexao>(`/conexoes/${c.id}/testar`, { metodo: 'POST' }));
      aoMudar();
    } catch (e) {
      setErro(e);
    } finally {
      setOcupado(null);
    }
  }

  async function remover() {
    setOcupado('remover');
    setErro(null);
    try {
      await api(`/conexoes/${c.id}`, { metodo: 'DELETE' });
      aoMudar();
    } catch (e) {
      setErro(e);
      setOcupado(null);
    }
  }

  return (
    <div className="crm-card">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid">
          <strong>{c.nome}</strong>
          <span className="crm-nota">
            {ROTULO_TIPO_CONEXAO[c.tipo]} · {c.descricao}
            {c.tipo === 'arquivo' && c.linhas != null && ` · ${numero(c.linhas)} linhas`}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className={`crm-selo ${SELO_STATUS[c.status]}`}>{ROTULO_STATUS[c.status]}</span>
          {c.ultimoTesteEm && <span className="crm-nota">testada em {dataHora(c.ultimoTesteEm)}</span>}
          {podeGerir && c.tipo !== 'arquivo' && (
            <Botao type="button" secundario ocupado={ocupado === 'testar'} onClick={() => void testar()}>
              Testar conexão
            </Botao>
          )}
          {podeGerir &&
            (confirmar ? (
              <>
                <Botao
                  type="button"
                  secundario
                  ocupado={ocupado === 'remover'}
                  onClick={() => void remover()}
                >
                  Confirmar remoção
                </Botao>
                <button type="button" className="crm-link" onClick={() => setConfirmar(false)}>
                  Cancelar
                </button>
              </>
            ) : (
              <button type="button" className="crm-link" onClick={() => setConfirmar(true)}>
                Remover
              </button>
            ))}
        </div>
      </div>
      {teste &&
        (teste.ok ? (
          <Sucesso>
            {teste.mensagem}
            {teste.latenciaMs != null && ` (${numero(teste.latenciaMs)} ms)`}
          </Sucesso>
        ) : (
          <div className="crm-alerta crm-alerta--barrado" role="alert">
            <strong>Falha: {ROTULO_CATEGORIA[teste.categoria ?? 'desconhecido']}</strong>
            <span>{teste.mensagem}</span>
          </div>
        ))}
      {erro != null && <Erro erro={erro} />}
    </div>
  );
}

export default function Conexoes() {
  const podeGerir = usePode('conexoes_bd');
  const carga = useCarga(() => api<ConexaoPublica[]>('/conexoes'), []);
  const [aba, setAba] = useState<'bd' | 'arquivo'>(CONEXOES_DIRETAS ? 'bd' : 'arquivo');

  return (
    <>
      <Cabecalho sobrelinha="Dados" titulo="Conexões de" destaque="dados" />
      <section className="crm-secao" aria-labelledby="lista-conexoes">
        <h2 id="lista-conexoes" className="crm-h2">
          Fontes cadastradas
        </h2>
        <Estados
          carga={carga}
          vazio={
            <Vazio
              icone={Database}
              titulo="Nenhuma conexão ainda"
              acao={
                podeGerir ? (
                  <a href="#nova-fonte" className="crm-btn">
                    Cadastrar fonte
                  </a>
                ) : null
              }
            >
              {podeGerir
                ? CONEXOES_DIRETAS
                  ? 'Conecte um banco somente leitura ou envie um arquivo CSV/XLSX.'
                  : 'Envie o arquivo do público em CSV ou XLSX.'
                : 'Peça a um Owner ou Admin para cadastrar a fonte de dados.'}
            </Vazio>
          }
        >
          {(lista) => (
            <div className="grid gap-3">
              {lista.map((c) => (
                <LinhaConexao
                  key={c.id}
                  c={c}
                  podeGerir={podeGerir}
                  aoMudar={() => void carga.recarregar()}
                />
              ))}
            </div>
          )}
        </Estados>
      </section>

      {podeGerir ? (
        <section id="nova-fonte" className="crm-secao" aria-label="Nova fonte de dados">
          {CONEXOES_DIRETAS && (
            <div className="crm-abas" role="tablist">
              <button
                type="button"
                role="tab"
                className="crm-aba"
                aria-selected={aba === 'bd'}
                onClick={() => setAba('bd')}
              >
                Banco de dados (conexão direta)
              </button>
              <button
                type="button"
                role="tab"
                className="crm-aba"
                aria-selected={aba === 'arquivo'}
                onClick={() => setAba('arquivo')}
              >
                Arquivo CSV/XLSX
              </button>
            </div>
          )}
          {aba === 'bd' ? (
            <>
              <Aviso titulo="Somente leitura">
                Crie um usuário com <b>SELECT apenas nas views autorizadas</b>. Recusamos
                superusuário/sysadmin, só executamos SELECT/WITH validado por parser, em transação de leitura,
                com timeout de 120 s e limite de linhas do plano.
              </Aviso>
              <NovaConexaoBd aoCriar={() => void carga.recarregar()} />
            </>
          ) : (
            <EnviarArquivo aoCriar={() => void carga.recarregar()} />
          )}
        </section>
      ) : (
        <p className="crm-nota">Cadastrar e testar conexões exige papel Owner ou Admin.</p>
      )}
    </>
  );
}
