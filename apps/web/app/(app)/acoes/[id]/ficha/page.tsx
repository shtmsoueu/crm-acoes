'use client';
// Ficha de disparo (item 26): o passo a passo do "Novo envio" no Kolmeya, campo a campo.
// O PDF sai pela impressão do navegador ("Salvar em PDF"), sem dependência nova.
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Printer } from 'lucide-react';
import { FichaConteudo } from '@/app/_ui/acao/ficha';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Estados, useCarga, Vazio } from '@/app/_ui/estados';
import type { DetalheExportacao } from '@/lib/acoes';
import { api } from '@/lib/api';

export default function Ficha() {
  const { id } = useParams<{ id: string }>();
  const exportacao = useSearchParams().get('exportacao');
  const carga = useCarga(
    () => (exportacao ? api<DetalheExportacao>(`/exportacoes/${exportacao}`) : Promise.resolve(null)),
    [exportacao],
  );

  return (
    <div className="crm-ficha grid gap-6">
      <Cabecalho sobrelinha="Ficha de disparo · Kolmeya" titulo="Novo" destaque="envio">
        <span className="crm-nao-imprimir flex flex-wrap gap-2">
          <Link className="crm-btn crm-btn--sec" href={`/acoes/${id}#exportacoes`}>
            Voltar para a ação
          </Link>
          <button type="button" className="crm-btn crm-btn--sec" onClick={() => window.print()}>
            <span className="crm-icone-texto">
              <Printer aria-hidden="true" size={16} strokeWidth={1.75} /> Salvar em PDF
            </span>
          </button>
        </span>
      </Cabecalho>
      <Estados carga={carga}>
        {(d) => {
          if (!d?.ficha)
            return (
              <Vazio compacto icone={Printer} titulo="Esta exportação não tem ficha" acao={null}>
                A ficha sai com os formatos do Kolmeya. Gere o arquivo com um deles.
              </Vazio>
            );
          return <FichaConteudo d={d} />;
        }}
      </Estados>
    </div>
  );
}
