import { z } from 'zod';

/** Papéis do RBAC (doc 01 §2.3). */
export const Papel = z.enum(['owner', 'admin', 'analista', 'aprovador', 'visualizador']);
export type Papel = z.infer<typeof Papel>;

/** Colunas da tabela do doc 01 §2.3. */
export const Permissao = z.enum(['faturamento', 'usuarios', 'conexoes_bd', 'marcas', 'criar_acao', 'aprovar', 'exportar', 'ver']);
export type Permissao = z.infer<typeof Permissao>;

export const ROTULO_PAPEL: Readonly<Record<Papel, string>> = Object.freeze({
  owner: 'Owner',
  admin: 'Admin',
  analista: 'Analista',
  aprovador: 'Aprovador',
  visualizador: 'Visualizador',
});

const congelar = (lista: Permissao[]) => Object.freeze(new Set(lista)) as ReadonlySet<Permissao>;

/**
 * Matriz de permissões. Observação da tabela: o Analista só exporta ações já aprovadas —
 * essa condição é verificada no módulo de exportação (Fase 1c), não aqui.
 */
export const PERMISSOES_POR_PAPEL: Readonly<Record<Papel, ReadonlySet<Permissao>>> = Object.freeze({
  owner: congelar(['faturamento', 'usuarios', 'conexoes_bd', 'marcas', 'criar_acao', 'aprovar', 'exportar', 'ver']),
  admin: congelar(['usuarios', 'conexoes_bd', 'marcas', 'criar_acao', 'aprovar', 'exportar', 'ver']),
  analista: congelar(['criar_acao', 'exportar', 'ver']),
  aprovador: congelar(['aprovar', 'ver']),
  visualizador: congelar(['ver']),
});

export function pode(papel: Papel, permissao: Permissao): boolean {
  return PERMISSOES_POR_PAPEL[papel].has(permissao);
}
