'use client';
import { useRouter } from 'next/navigation';
import { ACAO_VAZIA, corpoDaAcao, FormularioAcao } from '@/app/_ui/acao/formulario';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { SemPermissao } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { api } from '@/lib/api';

export default function NovaAcao() {
  const pode = usePode('criar_acao');
  const router = useRouter();
  if (!pode) return <SemPermissao oQue="criar ações" />;
  return (
    <>
      <Cabecalho sobrelinha="Operação" titulo="Nova" destaque="ação" />
      <FormularioAcao
        inicial={ACAO_VAZIA}
        rotuloBotao="Salvar"
        salvar={async (v) => {
          const r = await api<{ id: string }>('/acoes', { corpo: corpoDaAcao(v) });
          router.push(`/acoes/${r.id}`);
        }}
      />
    </>
  );
}
