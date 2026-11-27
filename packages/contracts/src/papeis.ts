import { z } from 'zod';

/** Papéis do RBAC (doc 01 §2.3). */
export const Papel = z.enum(['owner', 'admin', 'analista', 'aprovador', 'visualizador']);
export type Papel = z.infer<typeof Papel>;
