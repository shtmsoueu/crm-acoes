'use client';
import { useRef } from 'react';
import { ACAO_VAZIA, FormularioAcao } from '@/app/_ui/acao/formulario';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { SemPermissao } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { api } from '@/lib/api';

export default function NovaAcao() {
  const pode = usePode('criar_acao');
  // O assistente fica aberto depois de salvar (item 27): a 1ª vez cria, as seguintes atualizam a mesma ação.
  const id = useRef<string | null>(null);
  if (!pode) return <SemPermissao oQue="criar ações" />;
  return (
    <>
      <Cabecalho sobrelinha="Operação" titulo="Nova" destaque="ação" />
      <FormularioAcao
        inicial={ACAO_VAZIA}
        rotuloBotao="Criar ação"
        preparar
        salvar={async (v) => {
          if (id.current) {
            await api(`/acoes/${id.current}`, { metodo: 'PUT', corpo: v });
            return id.current;
          }
          const r = await api<{ id: string }>('/acoes', { corpo: v });
          id.current = r.id;
          return r.id;
        }}
      />
    </>
  );
}
