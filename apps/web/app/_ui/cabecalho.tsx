import type { ReactNode } from 'react';

export function Cabecalho({ sobrelinha, titulo, destaque, children }: { sobrelinha: string; titulo: string; destaque?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="crm-sobrelinha">{sobrelinha}</p>
        <h1 className="crm-titulo">
          {titulo} {destaque && <b>{destaque}</b>}
        </h1>
      </div>
      {children && <div className="flex flex-wrap gap-3">{children}</div>}
    </div>
  );
}
