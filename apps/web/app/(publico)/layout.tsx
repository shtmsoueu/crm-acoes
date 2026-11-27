import Link from 'next/link';
import type { ReactNode } from 'react';

export default function LayoutPublico({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="crm-barra-topo">
        <Link href="/" className="crm-destaque">
          CRM de Ações
        </Link>
        <nav className="flex gap-4 crm-nota" aria-label="Acesso">
          <Link className="crm-link" href="/entrar">
            Entrar
          </Link>
          <Link className="crm-link" href="/cadastro">
            Criar conta
          </Link>
        </nav>
      </header>
      <main className="crm-pagina" style={{ maxWidth: 560 }}>
        {children}
      </main>
    </>
  );
}
