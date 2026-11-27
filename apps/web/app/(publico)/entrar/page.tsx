'use client';
import type { RespostaLogin } from '@crm/contracts';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Botao, Entrada } from '@/app/_ui/campos';
import { Aviso, Erro } from '@/app/_ui/estados';
import { api, ErroHttp } from '@/lib/api';

/** Só aceita voltar para um caminho interno (evita redirecionamento aberto). */
function destino(): string {
  const v = new URLSearchParams(window.location.search).get('volta');
  return v && v.startsWith('/') && !v.startsWith('//') ? v : '/segmentos';
}

export default function Entrar() {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);
  const [campos, setCampos] = useState<Record<string, string>>({});

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setErro(null);
    setCampos({});
    try {
      const r = await api<RespostaLogin>('/auth/login', { corpo: { email, senha }, publica: true });
      if (r.etapa === 'mfa_pendente') {
        setErro(new Error('Sua conta usa verificação em duas etapas, que chega na próxima fase.'));
        return;
      }
      window.location.assign(destino());
    } catch (e) {
      if (e instanceof ErroHttp) setCampos(e.campos);
      setErro(e);
    } finally {
      setOcupado(false);
    }
  }

  const naoConfirmado = erro instanceof ErroHttp && erro.codigo === 'email_nao_confirmado';

  return (
    <>
      <div>
        <p className="crm-sobrelinha">Acesso</p>
        <h1 className="crm-titulo">
          <b>Entrar</b>
        </h1>
      </div>
      <form className="crm-secao" onSubmit={enviar} noValidate>
        <Entrada rotulo="E-mail" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} erro={campos.email} />
        <Entrada rotulo="Senha" type="password" autoComplete="current-password" required value={senha} onChange={(e) => setSenha(e.target.value)} erro={campos.senha} />
        {naoConfirmado ? (
          <Aviso titulo="Confirme seu e-mail">Reenviamos o link de confirmação. Abra o e-mail e volte para entrar.</Aviso>
        ) : (
          erro != null && <Erro erro={erro} />
        )}
        <div className="flex flex-wrap items-center gap-4">
          <Botao type="submit" ocupado={ocupado}>
            Entrar
          </Botao>
          <Link className="crm-link" href="/recuperar-senha">
            Esqueci minha senha
          </Link>
        </div>
      </form>
      <p className="crm-nota">
        Ainda não tem conta?{' '}
        <Link className="crm-link" href="/cadastro">
          Cadastre sua empresa
        </Link>
      </p>
    </>
  );
}
