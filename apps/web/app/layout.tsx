import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@crm/ui/ui.css';
import './fontes.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'CRM de Ações',
  description: 'Operações de cobrança: público, mensagem, mailing e resultado em um só lugar.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className="crm min-h-screen">{children}</body>
    </html>
  );
}
