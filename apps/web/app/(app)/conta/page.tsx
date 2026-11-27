'use client';
import { ROTULO_PAPEL, SENHA_MINIMO } from '@crm/contracts';
import { useState, type FormEvent } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Botao, Entrada } from '@/app/_ui/campos';
import { Aviso, Erro, Sucesso } from '@/app/_ui/estados';
import { useSessao } from '@/app/_ui/sessao';
import { api, ErroHttp } from '@/lib/api';

export default function MinhaConta() {
  const { usuario, permissoes } = useSessao();
  const [f, setF] = useState({ senhaAtual: '', novaSenha: '', confirmar: '' });
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const v: Record<string, string> = {};
    if (!f.senhaAtual) v.senhaAtual = 'Informe a senha atual.';
    if (f.novaSenha.length < SENHA_MINIMO) v.novaSenha = `Use pelo menos ${SENHA_MINIMO} caracteres.`;
    if (f.novaSenha !== f.confirmar) v.confirmar = 'As senhas não conferem.';
    setErros(v);
    setOk(false);
    if (Object.keys(v).length) return;
    setOcupado(true);
    setErro(null);
    try {
      await api('/auth/alterar-senha', { corpo: { senhaAtual: f.senhaAtual, novaSenha: f.novaSenha } });
      setOk(true);
      setF({ senhaAtual: '', novaSenha: '', confirmar: '' });
    } catch (e) {
      if (e instanceof ErroHttp && e.codigo === 'senha_atual_incorreta') setErros({ senhaAtual: e.message });
      else if (e instanceof ErroHttp && e.codigo.startsWith('senha_')) setErros({ novaSenha: e.message });
      else if (e instanceof ErroHttp && Object.keys(e.campos).length) setErros(e.campos);
      else setErro(e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <Cabecalho sobrelinha="Minha conta" titulo="Perfil e" destaque="segurança" />
      <section className="crm-secao" aria-labelledby="perfil">
        <h2 id="perfil" className="crm-h2">
          Perfil
        </h2>
        <dl className="grid gap-2 sm:grid-cols-2">
          <div className="crm-miolo">
            <dt className="crm-rotulo">Nome</dt>
            <dd>{usuario.nome}</dd>
          </div>
          <div className="crm-miolo">
            <dt className="crm-rotulo">E-mail</dt>
            <dd>{usuario.email}</dd>
          </div>
          <div className="crm-miolo">
            <dt className="crm-rotulo">Empresa</dt>
            <dd>{usuario.empresa}</dd>
          </div>
          <div className="crm-miolo">
            <dt className="crm-rotulo">Papel</dt>
            <dd>
              {ROTULO_PAPEL[usuario.papel]} <span className="crm-nota">({permissoes.length} permissões)</span>
            </dd>
          </div>
        </dl>
      </section>
      <section className="crm-secao" aria-labelledby="senha">
        <h2 id="senha" className="crm-h2">
          Alterar senha
        </h2>
        <form className="grid gap-3 max-w-md" onSubmit={enviar} noValidate>
          <Entrada rotulo="Senha atual" type="password" autoComplete="current-password" value={f.senhaAtual} onChange={(e) => setF({ ...f, senhaAtual: e.target.value })} erro={erros.senhaAtual} />
          <Entrada
            rotulo="Nova senha"
            type="password"
            autoComplete="new-password"
            value={f.novaSenha}
            onChange={(e) => setF({ ...f, novaSenha: e.target.value })}
            erro={erros.novaSenha}
            ajuda={`Mínimo de ${SENHA_MINIMO} caracteres.`}
          />
          <Entrada rotulo="Confirme a nova senha" type="password" autoComplete="new-password" value={f.confirmar} onChange={(e) => setF({ ...f, confirmar: e.target.value })} erro={erros.confirmar} />
          {erro != null && <Erro erro={erro} />}
          {ok && <Sucesso>Senha alterada. As outras sessões abertas foram encerradas.</Sucesso>}
          <Botao type="submit" ocupado={ocupado}>
            Alterar senha
          </Botao>
        </form>
      </section>
      <Aviso titulo="Verificação em duas etapas (MFA)">Chega na Fase 3, junto com planos e assinatura. Será obrigatória para Owner e Admin.</Aviso>
    </>
  );
}
