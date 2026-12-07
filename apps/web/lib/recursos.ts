// Recursos congelados no plano SMS (docs/14). Desligados por padrão; o código fica para quando voltarem.

/** Conexão direta com banco (PostgreSQL/SQL Server) e SQL avançado: congelados até a etapa do SIC. */
export const CONEXOES_DIRETAS = process.env.NEXT_PUBLIC_CONEXOES_DIRETAS === '1';
