'use client';
// Acompanhamento dos jobs do worker (snapshot, qualidade, exportação, retorno): a tela consulta o
// progresso a cada segundo até o job terminar.
import type { JobPublico } from '@crm/contracts';
import { useEffect, useRef, useState } from 'react';
import { api } from './api';

export const terminou = (j: Pick<JobPublico, 'status'> | null | undefined) =>
  j?.status === 'concluido' || j?.status === 'falhou';

/** Segue o job até terminar; chama `aoTerminar` uma vez. Erro de rede não interrompe (tenta de novo). */
export function useJob(inicial: JobPublico | null, aoTerminar?: (j: JobPublico) => void, intervaloMs = 1000) {
  const [job, setJob] = useState<JobPublico | null>(inicial);
  const avisado = useRef<string | null>(null);
  const callback = useRef(aoTerminar);
  callback.current = aoTerminar;

  const idInicial = inicial?.id;
  useEffect(() => setJob(inicial), [idInicial]);

  useEffect(() => {
    if (!job || terminou(job)) {
      if (job && terminou(job) && avisado.current !== job.id) {
        avisado.current = job.id;
        callback.current?.(job);
      }
      return;
    }
    const t = setTimeout(async () => {
      try {
        setJob(await api<JobPublico>(`/jobs/${job.id}`));
      } catch {
        setJob({ ...job }); // força nova tentativa
      }
    }, intervaloMs);
    return () => clearTimeout(t);
  }, [job, intervaloMs]);

  return job;
}

/**
 * Versão em sequência do `useJob` (passo 4 do assistente): consulta o job até terminar, avisando cada
 * atualização. `continuar()` falso (tela fechada) interrompe sem erro e devolve o último estado conhecido.
 */
export async function acompanharJob(
  inicial: JobPublico,
  aoAtualizar: (j: JobPublico) => void,
  continuar: () => boolean = () => true,
  intervaloMs = 1000,
): Promise<JobPublico> {
  let job = inicial;
  aoAtualizar(job);
  while (!terminou(job) && continuar()) {
    await new Promise((r) => setTimeout(r, intervaloMs));
    try {
      job = await api<JobPublico>(`/jobs/${job.id}`);
      if (continuar()) aoAtualizar(job);
    } catch {
      // erro de rede: tenta de novo na próxima volta
    }
  }
  return job;
}
