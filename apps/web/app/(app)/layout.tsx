'use client';
// Shell autenticado. Os dados vêm do navegador (mesma origem), porque os cookies são SameSite=Strict:
// um componente de servidor não os receberia quando o usuário chega por link externo.
import { ROTULO_PAPEL, type Permissao } from '@crm/contracts';
import { Database, Landmark, Megaphone, MessageSquareText, Palette, ScrollText, ShieldOff, SlidersHorizontal, UserCog, Users, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Carregando, Erro, useCarga } from '@/app/_ui/estados';
import { ProvedorSessao, type Sessao } from '@/app/_ui/sessao';
import { api } from '@/lib/api';

// Ícones de traço (lucide-react), 16 px, sempre ao lado do rótulo escrito (nunca sozinhos).
const MENU: { href: string; rotulo: string; permissao: Permissao; icone: LucideIcon }[] = [
  { href: '/acoes', rotulo: 'Ações', permissao: 'ver', icone: Megaphone },
  { href: '/segmentos', rotulo: 'Segmentos', permissao: 'ver', icone: Users },
  { href: '/fraseologia', rotulo: 'Fraseologia', permissao: 'ver', icone: MessageSquareText },
  { href: '/marcas', rotulo: 'Marcas', permissao: 'ver', icone: Palette },
  { href: '/perfis-exportacao', rotulo: 'Perfis de exportação', permissao: 'ver', icone: SlidersHorizontal },
  { href: '/conexoes', rotulo: 'Conexões', permissao: 'ver', icone: Database },
  { href: '/bancos-origem', rotulo: 'Bancos de origem', permissao: 'ver', icone: Landmark },
  { href: '/supressoes', rotulo: 'Supressões', permissao: 'conexoes_bd', icone: ShieldOff },
  { href: '/usuarios', rotulo: 'Usuários', permissao: 'usuarios', icone: UserCog },
  { href: '/auditoria', rotulo: 'Auditoria', permissao: 'usuarios', icone: ScrollText },
];

async function sair() {
  try {
    await api('/auth/sair', { metodo: 'POST', publica: true });
  } finally {
    window.location.assign('/entrar');
  }
}

export default function LayoutApp({ children }: { children: ReactNode }) {
  const caminho = usePathname();
  const carga = useCarga(() => api<Sessao>('/auth/eu'), []);

  if (carga.erro) {
    return (
      <main className="crm-pagina">
        <Erro erro={carga.erro} tentarDeNovo={carga.recarregar} />
      </main>
    );
  }
  if (!carga.dados) {
    return (
      <main className="crm-pagina">
        <Carregando texto="Abrindo sua conta…" />
      </main>
    );
  }
  const sessao = carga.dados;

  return (
    <ProvedorSessao sessao={sessao}>
      <header className="crm-barra-topo">
        <div className="flex items-center gap-4">
          <Link href="/acoes" className="crm-destaque">
            CRM de Ações
          </Link>
          <span className="crm-nota">{sessao.usuario.empresa}</span>
        </div>
        <div className="flex items-center gap-4">
          <Link href="/conta" className="crm-nota crm-link">
            {sessao.usuario.nome} · {ROTULO_PAPEL[sessao.usuario.papel]}
          </Link>
          <button type="button" className="crm-btn crm-btn--sec" onClick={() => void sair()}>
            Sair
          </button>
        </div>
      </header>
      <nav className="crm-abas px-6" aria-label="Principal">
        {MENU.filter((m) => sessao.permissoes.includes(m.permissao)).map((m) => {
          const ativo = caminho === m.href || caminho.startsWith(`${m.href}/`);
          return (
            <Link key={m.href} href={m.href} className="crm-aba crm-icone-texto" aria-selected={ativo} aria-current={ativo ? 'page' : undefined}>
              <m.icone aria-hidden="true" size={16} strokeWidth={1.75} />
              {m.rotulo}
            </Link>
          );
        })}
      </nav>
      <main className="crm-pagina">{children}</main>
    </ProvedorSessao>
  );
}
