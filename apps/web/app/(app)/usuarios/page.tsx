'use client';
import { UserCog } from 'lucide-react';
import { Papel, ROTULO_PAPEL, type UsuarioPublico } from '@crm/contracts';
import { useState, type FormEvent } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Botao, Entrada, Selecao } from '@/app/_ui/campos';
import { Erro, Estados, SemPermissao, Sucesso, useCarga, Vazio } from '@/app/_ui/estados';
import { usePode, useSessao } from '@/app/_ui/sessao';
import { api, ErroHttp } from '@/lib/api';
import { dataHora } from '@/lib/rotulos';

const ROTULO_STATUS = { pendente: 'Pendente', ativo: 'Ativo', bloqueado: 'Bloqueado' } as const;
const SELO_STATUS = { pendente: 'crm-selo--atencao', ativo: 'crm-selo--ok', bloqueado: 'crm-selo--barrado' } as const;

function NovoUsuario({ aoCriar }: { aoCriar: () => void }) {
  const { usuario } = useSessao();
  const [f, setF] = useState({ nome: '', email: '', papel: 'analista' as Papel });
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<unknown>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const papeis = Papel.options.filter((p) => p !== 'owner' || usuario.papel === 'owner');

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setErro(null);
    setErros({});
    setOk(null);
    try {
      await api('/usuarios', { corpo: f });
      setOk(`${f.email} vai receber um link para definir a senha (vale 72 horas).`);
      setF({ nome: '', email: '', papel: 'analista' });
      aoCriar();
    } catch (e) {
      if (e instanceof ErroHttp && Object.keys(e.campos).length) setErros(e.campos);
      else if (e instanceof ErroHttp && e.codigo === 'email_em_uso') setErros({ email: e.message });
      else setErro(e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="crm-secao" aria-labelledby="novo-usuario">
      <h2 id="novo-usuario" className="crm-h2">
        Adicionar usuário
      </h2>
      <form className="grid gap-3 md:grid-cols-4 md:items-end" onSubmit={enviar} noValidate>
        <Entrada rotulo="Nome" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} erro={erros.nome} />
        <Entrada rotulo="E-mail" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} erro={erros.email} />
        <Selecao rotulo="Papel" value={f.papel} onChange={(e) => setF({ ...f, papel: e.target.value as Papel })}>
          {papeis.map((p) => (
            <option key={p} value={p}>
              {ROTULO_PAPEL[p]}
            </option>
          ))}
        </Selecao>
        <Botao type="submit" ocupado={ocupado}>
          Adicionar
        </Botao>
      </form>
      {erro != null && <Erro erro={erro} />}
      {ok && <Sucesso>{ok}</Sucesso>}
    </section>
  );
}

function Linha({ u, aoMudar }: { u: UsuarioPublico; aoMudar: () => void }) {
  const { usuario } = useSessao();
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);
  const eu = u.id === usuario.id;
  const bloqueadoPorRegra = eu || (u.papel === 'owner' && usuario.papel !== 'owner');

  async function alterar(corpo: { papel?: Papel; status?: 'ativo' | 'bloqueado' }) {
    setOcupado(true);
    setErro(null);
    try {
      await api(`/usuarios/${u.id}`, { metodo: 'PATCH', corpo });
      aoMudar();
    } catch (e) {
      setErro(e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <tr>
      <td>
        <div className="grid">
          <span className="crm-destaque">
            {u.nome} {eu && <span className="crm-nota">(você)</span>}
          </span>
          <span className="crm-nota">{u.email}</span>
          {erro != null && (
            <span className="crm-nota text-estado-barrado" role="alert">
              {erro instanceof Error ? erro.message : 'Erro'}
            </span>
          )}
        </div>
      </td>
      <td>
        <select
          className="crm-select"
          aria-label={`Papel de ${u.nome}`}
          value={u.papel}
          disabled={bloqueadoPorRegra || ocupado}
          onChange={(e) => void alterar({ papel: e.target.value as Papel })}
        >
          {Papel.options
            .filter((p) => p !== 'owner' || usuario.papel === 'owner' || u.papel === 'owner')
            .map((p) => (
              <option key={p} value={p}>
                {ROTULO_PAPEL[p]}
              </option>
            ))}
        </select>
      </td>
      <td>
        <span className={`crm-selo ${SELO_STATUS[u.status]}`}>{ROTULO_STATUS[u.status]}</span>
      </td>
      <td>{dataHora(u.ultimoLoginEm)}</td>
      <td>
        {!bloqueadoPorRegra && u.status !== 'pendente' && (
          <button type="button" className="crm-link" disabled={ocupado} onClick={() => void alterar({ status: u.status === 'bloqueado' ? 'ativo' : 'bloqueado' })}>
            {u.status === 'bloqueado' ? 'Desbloquear' : 'Bloquear'}
          </button>
        )}
      </td>
    </tr>
  );
}

export default function Usuarios() {
  const pode = usePode('usuarios');
  const carga = useCarga(() => api<UsuarioPublico[]>('/usuarios'), []);
  if (!pode) return <SemPermissao oQue="usuários" />;

  return (
    <>
      <Cabecalho sobrelinha="Equipe" titulo="Usuários e" destaque="papéis" />
      <NovoUsuario aoCriar={() => void carga.recarregar()} />
      <section className="crm-secao" aria-labelledby="lista-usuarios">
        <h2 id="lista-usuarios" className="crm-h2">
          Usuários da empresa
        </h2>
        <Estados
          carga={carga}
          vazio={
            <Vazio
              icone={UserCog}
              titulo="Nenhum usuário além de você"
              acao={
                <a href="#novo-usuario" className="crm-btn crm-btn--sec">
                  Criar usuário
                </a>
              }
            >
              Crie Analistas, Aprovadores e Visualizadores com o formulário acima.
            </Vazio>
          }
        >
          {(lista) => (
            <div className="overflow-x-auto">
              <table className="crm-tabela">
                <thead>
                  <tr>
                    <th scope="col">Usuário</th>
                    <th scope="col">Papel</th>
                    <th scope="col">Status</th>
                    <th scope="col">Último acesso</th>
                    <th scope="col">
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lista.map((u) => (
                    <Linha key={u.id} u={u} aoMudar={() => void carga.recarregar()} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Estados>
        <p className="crm-nota">Bloquear um usuário encerra as sessões dele na hora. Só um Owner altera outro Owner, e a empresa nunca fica sem Owner ativo.</p>
      </section>
    </>
  );
}
