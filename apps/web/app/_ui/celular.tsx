'use client';
// Simulador de SMS (doc 04 §7): mostra a mensagem como chega no aparelho, no pior caso (DF-01),
// com contador ao vivo calculado por código (@crm/sms-counter), nunca pela IA.
import { validarSmsDf01 } from '@crm/sms-counter';
import { useMemo, useState } from 'react';

export function Celular({
  texto,
  remetente,
  valores,
}: {
  texto: string;
  remetente: string;
  valores?: Record<string, string>;
}) {
  const [modo, setModo] = useState<'pior' | 'modelo'>('pior');
  const v = useMemo(() => validarSmsDf01(texto, { valores }), [texto, valores]);
  const { analise } = v;
  const limite = analise.segmentos > 1 ? 153 : 160;
  const usados = analise.segmentos > 1 ? analise.unidades - (analise.segmentos - 1) * 153 : analise.unidades;
  const excedeu = v.status === 'ACIMA DO LIMITE';

  return (
    <figure className="grid justify-items-center gap-2 m-0">
      <div className="crm-celular" aria-label={`Prévia do SMS de ${remetente}`}>
        <div className="crm-celular__tela">
          <div className="crm-celular__remetente">{remetente}</div>
          {texto.trim() ? (
            <div className="crm-celular__balao">{modo === 'pior' ? v.textoPiorCaso : texto}</div>
          ) : (
            <p className="crm-nota">Escreva ou escolha um texto para ver a prévia.</p>
          )}
          <div className="crm-celular__contador" aria-live="polite">
            {analise.unidades} caracteres · {analise.segmentos} SMS · {analise.codificacao}
          </div>
        </div>
      </div>
      <figcaption className="grid gap-1 w-full max-w-[320px]">
        <div className="crm-seg" role="group" aria-label="Como mostrar">
          <button type="button" aria-pressed={modo === 'pior'} onClick={() => setModo('pior')}>
            Pior caso
          </button>
          <button type="button" aria-pressed={modo === 'modelo'} onClick={() => setModo('modelo')}>
            Com variáveis
          </button>
        </div>
        <p className={`crm-nota ${excedeu ? 'text-estado-barrado' : ''}`}>
          {excedeu
            ? `Passou de 1 SMS: ${analise.unidades} de 160 caracteres no pior caso.`
            : `${usados} de ${limite} caracteres no pior caso (nome de 12 letras, R$ 99.999,99, maior nome de banco).`}
        </p>
        {v.status !== 'OK' && !excedeu && (
          <p className="crm-nota text-estado-barrado" role="alert">
            {v.status}: {v.problemas[0]?.detalhe}
          </p>
        )}
      </figcaption>
    </figure>
  );
}
