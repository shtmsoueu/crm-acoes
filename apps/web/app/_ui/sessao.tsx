'use client';
import type { Permissao, UsuarioSessao } from '@crm/contracts';
import { createContext, useContext, type ReactNode } from 'react';

export interface Sessao {
  usuario: UsuarioSessao;
  permissoes: Permissao[];
}

const Contexto = createContext<Sessao | null>(null);

export function ProvedorSessao({ sessao, children }: { sessao: Sessao; children: ReactNode }) {
  return <Contexto.Provider value={sessao}>{children}</Contexto.Provider>;
}

export function useSessao(): Sessao {
  const s = useContext(Contexto);
  if (!s) throw new Error('useSessao fora do ProvedorSessao');
  return s;
}

/** A interface só esconde; quem barra de verdade é a API (RBAC no guard). */
export function usePode(p: Permissao): boolean {
  return useSessao().permissoes.includes(p);
}
