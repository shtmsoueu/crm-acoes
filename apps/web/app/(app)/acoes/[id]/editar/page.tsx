'use client';
// "Editar" reabre o assistente. Salvar volta a ação para rascunho (precisa conferir de novo).
import { podeEditarAcao, REGUA_VENCIMENTOS_PADRAO } from '@crm/contracts';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { corpoDaAcao, FormularioAcao, type ValoresAcao } from '@/app/_ui/acao/formulario';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Aviso, Estados, SemPermissao, useCarga } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import type { DetalheAcao } from '@/lib/acoes';
import { api } from '@/lib/api';

/** ?passo=1..3 vindo do botão "corrigir" da página da ação. */
function passoDaUrl(): number {
  if (typeof window === 'undefined') return 0;
  const n = Number(new URLSearchParams(window.location.search).get('passo'));
  return Number.isInteger(n) && n >= 0 && n <= 2 ? n : 0;
}

const valores = (a: DetalheAcao): ValoresAcao => {
  // Ação antiga de Vencimentos pode ter texto sem etapa: o assistente pede para escolher de novo.
  const semEtapa = a.tipo === 'vencimentos' && a.variacoes.some((v) => !v.grupo || !REGUA_VENCIMENTOS_PADRAO.some((d) => d.chave === v.grupo));
  return {
    nome: a.nome,
    tipo: a.tipo,
    objetivo: a.objetivo ?? '',
    brandKitId: a.brandKitId,
    segmentoId: a.segmentoId,
    perfilId: a.perfilId,
    variacoes: semEtapa ? [] : a.variacoes.map((v) => ({ fraseologiaId: v.fraseologiaId, grupo: v.grupo })),
    regua: a.regua,
    regraTelefone: a.regraTelefone,
    maxTelefones: a.maxTelefones,
    estratificarPor: a.estratificarPor,
    dataLimite: a.dataLimite,
    link: a.link,
    dataDisparo: a.dataDisparo,
    horaInicio: a.horaInicio,
    modoLote: a.modoLote,
  };
};

export default function EditarAcao() {
  const { id } = useParams<{ id: string }>();
  const pode = usePode('criar_acao');
  const router = useRouter();
  const [passo] = useState(passoDaUrl);
  const carga = useCarga(() => api<DetalheAcao>(`/acoes/${id}`), [id]);
  if (!pode) return <SemPermissao oQue="editar ações" />;
  return (
    <Estados carga={carga}>
      {(a) => (
        <>
          <Cabecalho sobrelinha={`Ação ${a.codigo}`} titulo="Editar" destaque={a.nome}>
            <Link className="crm-btn crm-btn--sec" href={`/acoes/${a.id}`}>
              Voltar
            </Link>
          </Cabecalho>
          {!podeEditarAcao(a.status) ? (
            <Aviso titulo="Esta ação não pode mais ser editada">O que já foi disparado não muda. Crie uma nova ação.</Aviso>
          ) : (
            <>
              <p className="crm-nota">
                Salvar volta a ação para rascunho: confira de novo antes de gerar o arquivo. Trocar o público descarta o retrato.
              </p>
              <FormularioAcao
                inicial={valores(a)}
                passoInicial={passo}
                rotuloBotao="Salvar"
                salvar={async (v) => {
                  await api(`/acoes/${a.id}`, { metodo: 'PUT', corpo: corpoDaAcao(v) });
                  router.push(`/acoes/${a.id}`);
                }}
              />
            </>
          )}
        </>
      )}
    </Estados>
  );
}
