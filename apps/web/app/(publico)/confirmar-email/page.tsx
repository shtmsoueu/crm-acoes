'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Carregando, Erro, Sucesso } from '@/app/_ui/estados';
import { api, tokenDoFragmento } from '@/lib/api';

export default function ConfirmarEmail() {
  const [estado, setEstado] = useState<'carregando' | 'ok' | 'erro'>('carregando');
  const [erro, setErro] = useState<unknown>(null);
  const feito = useRef(false);

  useEffect(() => {
    if (feito.current) return; // StrictMode roda o efeito 2x; o token é de uso único
    feito.current = true;
    const token = tokenDoFragmento();
    if (!token) {
      setErro(new Error('Link incompleto. Abra de novo o link do e-mail.'));
      setEstado('erro');
      return;
    }
    api('/auth/confirmar-email', { corpo: { token }, publica: true })
      .then(() => setEstado('ok'))
      .catch((e) => {
        setErro(e);
        setEstado('erro');
      });
  }, []);

  return (
    <>
      <div>
        <p className="crm-sobrelinha">Acesso</p>
        <h1 className="crm-titulo">
          Confirmar <b>e-mail</b>
        </h1>
      </div>
      {estado === 'carregando' && <Carregando texto="Confirmando…" />}
      {estado === 'ok' && (
        <Sucesso>
          <strong>E-mail confirmado.</strong>
          <span>Sua conta está ativa.</span>
        </Sucesso>
      )}
      {estado === 'erro' && (
        <>
          <Erro erro={erro} />
          <p className="crm-nota">Se o link venceu, tente entrar: enviamos um novo automaticamente.</p>
        </>
      )}
      <Link className="crm-link" href="/entrar">
        Ir para o login
      </Link>
    </>
  );
}
