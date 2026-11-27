'use client';
import { Erro } from '@/app/_ui/estados';
import { ErroHttp } from '@/lib/api';

/** Mostra também a lista de detalhes que a API manda (ex.: coluna mapeada que não existe). */
export function ErroDetalhado({ erro }: { erro: unknown }) {
  const detalhes = erro instanceof ErroHttp && Array.isArray(erro.detalhes) ? (erro.detalhes as { campo?: string; mensagem?: string }[]) : [];
  return (
    <div className="grid gap-2">
      <Erro erro={erro} />
      {detalhes.length > 0 && (
        <ul className="crm-lista crm-nota">
          {detalhes.map((d, i) => (
            <li key={i}>
              {d.campo ? <code>{d.campo}</code> : null} {d.mensagem}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
