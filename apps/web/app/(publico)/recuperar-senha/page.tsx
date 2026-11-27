'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Botao, Entrada } from '@/app/_ui/campos';
import { Erro, Sucesso } from '@/app/_ui/estados';
import { api } from '@/lib/api';

export default function RecuperarSenha() {
  const [email, setEmail] = useState('');
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    setErro(null);
    try {
      // A resposta é a mesma exista ou não o e-mail (não revelamos contas).
      const r = await api<{ mensagem: string }>('/auth/recuperar-senha', { corpo: { email }, publica: true });
      setMensagem(r.mensagem);
    } catch (e) {
      setErro(e);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <div>
        <p className="crm-sobrelinha">Acesso</p>
        <h1 className="crm-titulo">
          Recuperar <b>senha</b>
        </h1>
      </div>
      {mensagem ? (
        <Sucesso>
          <span>{mensagem}</span>
          <span className="crm-nota">O link vale por 30 minutos e só pode ser usado uma vez.</span>
        </Sucesso>
      ) : (
        <form className="crm-secao" onSubmit={enviar} noValidate>
          <Entrada rotulo="E-mail da conta" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          {erro != null && <Erro erro={erro} />}
          <Botao type="submit" ocupado={ocupado}>
            Enviar link
          </Botao>
        </form>
      )}
      <Link className="crm-link" href="/entrar">
        Voltar para o login
      </Link>
    </>
  );
}
