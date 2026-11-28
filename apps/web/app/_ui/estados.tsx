'use client';
// Os 5 estados obrigatórios de toda tela (doc 01 §3): carregando, vazio, erro, sucesso e sem permissão.
import type { LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ErroHttp } from '@/lib/api';
import { esperaGlobal } from '@/lib/espera-api';

export function Carregando({ texto = 'Carregando…' }: { texto?: string }) {
  // Enquanto a API ainda está subindo, o cliente repete as leituras (lib/espera-api.ts) e a tela diz isso.
  const aguardandoApi = useSyncExternalStore(esperaGlobal.assinar, esperaGlobal.aguardando, () => false);
  return (
    <div className="crm-card" role="status" aria-live="polite">
      <span className="crm-nota">{aguardandoApi ? 'Conectando ao servidor…' : texto}</span>
    </div>
  );
}

/**
 * Lista vazia: ícone de traço + frase + ação. `acao` é obrigatória de propósito: quem não pode agir
 * recebe `null` e a frase explica o porquê. Sem imagem decorativa (telas de trabalho).
 */
export function Vazio({
  icone: Icone,
  titulo,
  children,
  acao,
  compacto = false,
}: {
  icone: LucideIcon;
  titulo: string;
  children?: ReactNode;
  acao: ReactNode;
  compacto?: boolean;
}) {
  return (
    <div className={compacto ? 'crm-vazio--compacto' : 'crm-card crm-vazio'}>
      <Icone className="crm-vazio__icone" aria-hidden="true" size={compacto ? 20 : 24} strokeWidth={1.75} />
      <div className="grid gap-1">
        <strong className={compacto ? undefined : 'crm-h3'}>{titulo}</strong>
        {children && <div className="crm-nota">{children}</div>}
      </div>
      {acao}
    </div>
  );
}

export function Erro({ erro, tentarDeNovo }: { erro: unknown; tentarDeNovo?: () => void }) {
  if (erro instanceof ErroHttp && erro.semPermissao) return <SemPermissao />;
  const msg = erro instanceof Error ? erro.message : 'Algo deu errado.';
  return (
    <div className="crm-alerta crm-alerta--barrado" role="alert">
      <strong>Não deu certo</strong>
      <span>{msg}</span>
      {tentarDeNovo && (
        <button type="button" className="crm-link w-fit" onClick={tentarDeNovo}>
          Tentar de novo
        </button>
      )}
    </div>
  );
}

export function Sucesso({ children }: { children: ReactNode }) {
  return (
    <div className="crm-alerta crm-alerta--ok" role="status" aria-live="polite">
      {children}
    </div>
  );
}

export function Aviso({ titulo, children }: { titulo?: string; children: ReactNode }) {
  return (
    <div className="crm-alerta" role="note">
      {titulo && <strong>{titulo}</strong>}
      <span>{children}</span>
    </div>
  );
}

export function SemPermissao({ oQue = 'esta área' }: { oQue?: string }) {
  return (
    <div className="crm-alerta crm-alerta--info" role="alert">
      <strong>Sem permissão</strong>
      <span>Seu papel não dá acesso a {oQue}. Peça a um Owner ou Admin da sua empresa.</span>
    </div>
  );
}

/** Carrega dados com estados explícitos. `dados` fica `undefined` enquanto carrega. */
export function useCarga<T>(carregar: () => Promise<T>, deps: unknown[] = []) {
  const [dados, setDados] = useState<T | undefined>(undefined);
  const [erro, setErro] = useState<unknown>(null);
  const [carregando, setCarregando] = useState(true);
  // `deps` controla quando recarregar (como no useEffect); `carregar` muda a cada render.
  const recarregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      setDados(await carregar());
    } catch (e) {
      setErro(e);
    } finally {
      setCarregando(false);
    }
  }, deps);
  useEffect(() => {
    void recarregar();
  }, [recarregar]);
  return { dados, erro, carregando, recarregar, setDados };
}

/** Renderiza carregando/erro/vazio/conteúdo a partir de uma carga. */
export function Estados<T>({
  carga,
  vazio,
  ehVazio = (d) => Array.isArray(d) && d.length === 0,
  children,
}: {
  carga: { dados: T | undefined; erro: unknown; carregando: boolean; recarregar: () => void };
  vazio?: ReactNode;
  ehVazio?: (d: T) => boolean;
  children: (d: T) => ReactNode;
}) {
  if (carga.erro) return <Erro erro={carga.erro} tentarDeNovo={carga.recarregar} />;
  if (carga.dados === undefined) return <Carregando />;
  if (vazio && ehVazio(carga.dados)) return <>{vazio}</>;
  return <>{children(carga.dados)}</>;
}
