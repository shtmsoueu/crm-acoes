'use client';
// Serve para redefinir (link de "esqueci a senha", 30 min) e para definir a primeira senha
// do usuário criado por um Owner/Admin (72 h). O token vem no fragmento (#token=…).
import { SENHA_MINIMO } from '@crm/contracts';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Botao, Entrada } from '@/app/_ui/campos';
import { Carregando, Erro, Sucesso } from '@/app/_ui/estados';
import { api, ErroHttp, tokenDoFragmento } from '@/lib/api';

export default function RedefinirSenha() {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [senha, setSenha] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);
  const [feito, setFeito] = useState(false);

  // StrictMode (dev) roda o efeito 2x; a 1ª leitura limpa o fragmento, então guardamos o token na ref.
  const lido = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (lido.current === undefined) lido.current = tokenDoFragmento();
    setToken(lido.current);
  }, []);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    const v: Record<string, string> = {};
    if (senha.length < SENHA_MINIMO) v.novaSenha = `Use pelo menos ${SENHA_MINIMO} caracteres.`;
    if (senha !== confirmar) v.confirmar = 'As senhas não conferem.';
    setErros(v);
    if (Object.keys(v).length) return;
    setOcupado(true);
    setErro(null);
    try {
      await api('/auth/redefinir-senha', { corpo: { token, novaSenha: senha }, publica: true });
      setFeito(true);
    } catch (e) {
      if (e instanceof ErroHttp && e.codigo.startsWith('senha_')) setErros({ novaSenha: e.message });
      else setErro(e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <div>
        <p className="crm-sobrelinha">Acesso</p>
        <h1 className="crm-titulo">
          Nova <b>senha</b>
        </h1>
      </div>
      {token === undefined ? (
        <Carregando />
      ) : token === null ? (
        <Erro erro={new Error('Link incompleto. Abra de novo o link do e-mail ou peça um novo.')} />
      ) : feito ? (
        <Sucesso>
          <strong>Senha definida.</strong>
          <span>Por segurança, as sessões abertas foram encerradas. Entre com a nova senha.</span>
        </Sucesso>
      ) : (
        <form className="crm-secao" onSubmit={enviar} noValidate>
          <Entrada
            rotulo="Nova senha"
            type="password"
            autoComplete="new-password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            erro={erros.novaSenha}
            ajuda={`Mínimo de ${SENHA_MINIMO} caracteres. Senhas comuns ou vazadas são recusadas.`}
          />
          <Entrada rotulo="Confirme a nova senha" type="password" autoComplete="new-password" value={confirmar} onChange={(e) => setConfirmar(e.target.value)} erro={erros.confirmar} />
          {erro != null && <Erro erro={erro} />}
          <Botao type="submit" ocupado={ocupado}>
            Salvar senha
          </Botao>
        </form>
      )}
      <div className="flex gap-4">
        <Link className="crm-link" href="/entrar">
          Ir para o login
        </Link>
        {erro instanceof ErroHttp && (
          <Link className="crm-link" href="/recuperar-senha">
            Pedir um novo link
          </Link>
        )}
      </div>
    </>
  );
}
