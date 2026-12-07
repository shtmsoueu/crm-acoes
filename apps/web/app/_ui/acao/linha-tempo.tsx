'use client';
// Linha do tempo da ação (o componente do antigo passo 4 do assistente): uma etapa por item, um botão por etapa.
import { CircleCheck, Circle, CircleDot } from 'lucide-react';
import type { ReactNode } from 'react';
import { ETAPAS_ACAO, type EstadoEtapa, type EtapaAcao } from '@/lib/linha-tempo';

const ICONE: Record<EstadoEtapa, typeof Circle> = { espera: Circle, atual: CircleDot, ok: CircleCheck };
const SELO: Record<EstadoEtapa, string> = { espera: 'crm-selo', atual: 'crm-selo crm-selo--atencao', ok: 'crm-selo crm-selo--ok' };
const ROTULO: Record<EstadoEtapa, string> = { espera: 'Aguardando', atual: 'Próximo passo', ok: 'Pronto' };

export function LinhaDoTempo({
  estados,
  conteudo,
}: {
  estados: Record<EtapaAcao, EstadoEtapa>;
  conteudo: Record<EtapaAcao, ReactNode>;
}) {
  return (
    <ol className="grid gap-4" aria-label="Etapas da ação">
      {ETAPAS_ACAO.map((e, i) => {
        const Icone = ICONE[estados[e.id]];
        return (
          <li key={e.id} id={`etapa-${e.id}`} className="crm-secao" aria-current={estados[e.id] === 'atual' ? 'step' : undefined}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={SELO[estados[e.id]]}>
                <span className="crm-icone-texto">
                  <Icone aria-hidden="true" size={16} strokeWidth={1.75} />
                  {ROTULO[estados[e.id]]}
                </span>
              </span>
              <h2 className="crm-h3">
                {i + 1}. {e.titulo}
              </h2>
              <span className="crm-nota">{e.explicacao}</span>
            </div>
            {conteudo[e.id]}
          </li>
        );
      })}
    </ol>
  );
}
