'use client';
// Shell autenticado. Os dados vêm do navegador (mesma origem), porque os cookies são SameSite=Strict:
// um componente de servidor não os receberia quando o usuário chega por link externo.
import { ROTULO_PAPEL, type Permissao } from '@crm/contracts';
import {
  Building2,
  Database,
  FileUp,
  Landmark,
  Megaphone,
  MessageSquareText,
  Palette,
  ReceiptText,
  ScrollText,
  ShieldOff,
  SlidersHorizontal,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Carregando, Erro, useCarga } from '@/app/_ui/estados';
import { ProvedorSessao, type Sessao } from '@/app/_ui/sessao';
import { api } from '@/lib/api';

interface ItemMenu {
  href: string;
  rotulo: string;
  permissao: Permissao;
  icone: LucideIcon;
}

// Item 12: menu em grupos, sem rolagem horizontal. Ícones de traço, 16 px, sempre com o rótulo escrito.
const MENU: { grupo: string; itens: ItemMenu[] }[] = [
  {
    grupo: 'Operação',
    itens: [
      { href: '/acoes', rotulo: 'Ações', permissao: 'ver', icone: Megaphone },
      { href: '/retornos', rotulo: 'Retornos', permissao: 'criar_acao', icone: FileUp },
    ],
  },
  {
    grupo: 'Público',
    itens: [
      { href: '/segmentos', rotulo: 'Segmentos', permissao: 'ver', icone: Users },
      { href: '/conexoes', rotulo: 'Conexões', permissao: 'ver', icone: Database },
      { href: '/supressoes', rotulo: 'Supressões', permissao: 'conexoes_bd', icone: ShieldOff },
    ],
  },
  {
    grupo: 'Conteúdo',
    itens: [
      { href: '/fraseologia', rotulo: 'Textos', permissao: 'ver', icone: MessageSquareText },
      { href: '/marcas', rotulo: 'Marcas', permissao: 'ver', icone: Palette },
    ],
  },
  {
    grupo: 'Configurações',
    itens: [
      { href: '/perfis-exportacao', rotulo: 'Formatos de arquivo', permissao: 'ver', icone: SlidersHorizontal },
      { href: '/configuracoes/kolmeya', rotulo: 'Kolmeya', permissao: 'ver', icone: ReceiptText },
      { href: '/bancos-origem', rotulo: 'Bancos de origem', permissao: 'ver', icone: Landmark },
      { href: '/configuracoes/empresa', rotulo: 'Empresa', permissao: 'usuarios', icone: Building2 },
      { href: '/usuarios', rotulo: 'Usuários', permissao: 'usuarios', icone: UserCog },
      { href: '/auditoria', rotulo: 'Auditoria', permissao: 'usuarios', icone: ScrollText },
    ],
  },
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
      <nav className="crm-menu-grupos px-6 py-3" aria-label="Principal">
        {MENU.map((g) => {
          const itens = g.itens.filter((m) => sessao.permissoes.includes(m.permissao));
          if (!itens.length) return null;
          return (
            <div key={g.grupo} className="crm-menu-grupo">
              <span className="crm-menu-grupo__titulo">{g.grupo}</span>
              <div className="crm-menu-grupo__itens">
                {itens.map((m) => {
                  const ativo = caminho === m.href || caminho.startsWith(`${m.href}/`);
                  return (
                    <Link
                      key={m.href}
                      href={m.href}
                      className="crm-aba crm-icone-texto"
                      aria-selected={ativo}
                      aria-current={ativo ? 'page' : undefined}
                    >
                      <m.icone aria-hidden="true" size={16} strokeWidth={1.75} />
                      {m.rotulo}
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>
      <main className="crm-pagina">{children}</main>
    </ProvedorSessao>
  );
}
