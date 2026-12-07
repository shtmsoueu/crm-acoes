'use client';
// Lista de supressão (blacklist do tenant). Só o HMAC do valor é guardado: a tela nunca mostra o CPF/telefone/e-mail.
import { ShieldOff } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Botao, Entrada, Selecao } from '@/app/_ui/campos';
import { Erro, Estados, SemPermissao, Sucesso, useCarga, Vazio } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { api, ErroHttp } from '@/lib/api';
import { dataHora } from '@/lib/rotulos';

type Tipo = 'documento' | 'telefone' | 'email';
interface Item {
  id: string;
  tipo: Tipo;
  motivo: string;
  criadoEm: string;
  criadoPor: string | null;
}
const ROTULO_TIPO: Record<Tipo, string> = { documento: 'CPF/CNPJ', telefone: 'Telefone', email: 'E-mail' };

function Nova({ aoCriar }: { aoCriar: () => void }) {
  const [f, setF] = useState({ tipo: 'documento' as Tipo, valor: '', motivo: '' });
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
      await api('/supressoes', { corpo: f });
      setF({ ...f, valor: '', motivo: '' });
      setOk(true);
      aoCriar();
    } catch (e) {
      if (e instanceof ErroHttp && Object.keys(e.campos).length) setErros(e.campos);
      else if (e instanceof ErroHttp && e.status === 400) setErros({ valor: e.message });
      else setErro(e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form className="grid gap-3 md:grid-cols-4 md:items-end" onSubmit={enviar} noValidate>
      <Selecao rotulo="Tipo" value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as Tipo })}>
        {(Object.keys(ROTULO_TIPO) as Tipo[]).map((t) => (
          <option key={t} value={t}>
            {ROTULO_TIPO[t]}
          </option>
        ))}
      </Selecao>
      <Entrada rotulo="Valor" autoComplete="off" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} erro={erros.valor} ajuda="Não fica salvo em claro." />
      <Entrada rotulo="Motivo" value={f.motivo} onChange={(e) => setF({ ...f, motivo: e.target.value })} erro={erros.motivo} />
      <Botao type="submit" ocupado={ocupado}>
        Suprimir
      </Botao>
      {erro != null && (
        <div className="md:col-span-4">
          <Erro erro={erro} />
        </div>
      )}
      {ok && (
        <div className="md:col-span-4">
          <Sucesso>Adicionado. Os próximos segmentos já excluem esse contato.</Sucesso>
        </div>
      )}
    </form>
  );
}

function Remover({ id, aoRemover }: { id: string; aoRemover: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  return (
    <button
      type="button"
      className="crm-link"
      disabled={ocupado}
      onClick={async () => {
        setOcupado(true);
        try {
          await api(`/supressoes/${id}`, { metodo: 'DELETE' });
          aoRemover();
        } finally {
          setOcupado(false);
        }
      }}
    >
      Remover
    </button>
  );
}

export default function Supressoes() {
  const pode = usePode('conexoes_bd');
  const carga = useCarga(() => api<Item[]>('/supressoes'), []);
  if (!pode) return <SemPermissao oQue="a lista de supressão" />;
  return (
    <>
      <Cabecalho sobrelinha="Dados · LGPD" titulo="Lista de" destaque="supressão" />
      <section className="crm-secao" aria-labelledby="nova-sup">
        <h2 id="nova-sup" className="crm-h2">
          Adicionar
        </h2>
        <Nova aoCriar={() => void carga.recarregar()} />
      </section>
      <section className="crm-secao" aria-labelledby="lista-sup">
        <h2 id="lista-sup" className="crm-h2">
          Suprimidos
        </h2>
        <Estados
          carga={carga}
          vazio={
            <Vazio
              icone={ShieldOff}
              titulo="Ninguém na lista de supressão"
              acao={
                <a href="#nova-sup" className="crm-btn crm-btn--sec">
                  Adicionar contato
                </a>
              }
            >
              Opt-outs do retorno (SAIR) entram aqui sozinhos e bloqueiam o contato em todas as ações.
            </Vazio>
          }
        >
          {(lista) => (
            <div className="overflow-x-auto">
              <table className="crm-tabela">
                <thead>
                  <tr>
                    <th scope="col">Tipo</th>
                    <th scope="col">Motivo</th>
                    <th scope="col">Por</th>
                    <th scope="col">Quando</th>
                    <th scope="col">
                      <span className="sr-only">Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lista.map((s) => (
                    <tr key={s.id}>
                      <td>{ROTULO_TIPO[s.tipo]}</td>
                      <td>{s.motivo}</td>
                      <td>{s.criadoPor ?? '—'}</td>
                      <td>{dataHora(s.criadoEm)}</td>
                      <td>
                        <Remover id={s.id} aoRemover={() => void carga.recarregar()} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Estados>
        <p className="crm-nota">O valor fica guardado só como hash, por isso não aparece aqui. Cadastrar de novo o mesmo valor não duplica: só atualiza o motivo.</p>
      </section>
    </>
  );
}
