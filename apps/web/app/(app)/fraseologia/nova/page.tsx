'use client';
import { EtapaVencimento, ObjetivoAtivo, TipoAcao } from '@crm/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Estados, SemPermissao, useCarga } from '@/app/_ui/estados';
import { EstudioTexto, type Prefixado } from '@/app/_ui/estudio-texto';
import { usePode } from '@/app/_ui/sessao';
import { api } from '@/lib/api';
import type { KitResumo } from '@/lib/marcas';

/** Contexto vindo de um link (?brandKitId=…&tipo=…). Nada vem pré-selecionado sem isso. */
function daUrl(): Prefixado {
  if (typeof window === 'undefined') return {};
  const q = new URLSearchParams(window.location.search);
  const tipo = TipoAcao.safeParse(q.get('tipo'));
  const etapa = EtapaVencimento.safeParse(q.get('etapa'));
  const objetivo = ObjetivoAtivo.safeParse(q.get('objetivo'));
  return {
    brandKitId: q.get('brandKitId') ?? '',
    tipo: tipo.success ? tipo.data : '',
    etapa: etapa.success ? etapa.data : '',
    objetivo: objetivo.success ? objetivo.data : '',
  };
}

export default function PaginaNovaFraseologia() {
  const pode = usePode('criar_acao');
  const kits = useCarga(() => api<KitResumo[]>('/marcas'), []);
  const [inicial] = useState(daUrl);
  if (!pode) return <SemPermissao oQue="criar textos" />;
  return (
    <>
      <Cabecalho sobrelinha="Textos · SMS" titulo="Novo texto">
        <p className="crm-nota">
          <Link href="/fraseologia" className="crm-link">
            Voltar para a biblioteca
          </Link>{' '}
          · Contagem no pior caso feita por código: 1 SMS = 160 caracteres GSM-7, sem acento.
        </p>
      </Cabecalho>
      <Estados carga={kits}>{(k) => <EstudioTexto kits={k} inicial={inicial} />}</Estados>
    </>
  );
}
