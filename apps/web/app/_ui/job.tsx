'use client';
import { ROTULO_TIPO_JOB, type JobPublico } from '@crm/contracts';
import { CircleCheck, Clock, LoaderCircle, TriangleAlert } from 'lucide-react';
import { dataHora } from '@/lib/rotulos';

const ROTULO_STATUS = {
  pendente: 'Na fila',
  executando: 'Processando',
  concluido: 'Concluído',
  falhou: 'Falhou',
} as const;

/** Progresso de um processamento: barra acessível, etapa em português e erro claro. */
export function ProgressoJob({ job, titulo }: { job: JobPublico; titulo?: string }) {
  const Icone =
    job.status === 'concluido'
      ? CircleCheck
      : job.status === 'falhou'
        ? TriangleAlert
        : job.status === 'pendente'
          ? Clock
          : LoaderCircle;
  const classe =
    job.status === 'concluido'
      ? 'crm-selo crm-selo--ok'
      : job.status === 'falhou'
        ? 'crm-selo crm-selo--barrado'
        : 'crm-selo';
  return (
    <div className="grid gap-2" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="crm-icone-texto">
          <Icone
            aria-hidden="true"
            size={16}
            strokeWidth={1.75}
            className={job.status === 'executando' ? 'animate-spin motion-reduce:animate-none' : undefined}
          />
          {titulo ?? ROTULO_TIPO_JOB[job.tipo]}
        </strong>
        <span className={classe}>{ROTULO_STATUS[job.status]}</span>
      </div>
      {job.status !== 'falhou' && (
        <div
          className="crm-progresso"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={job.progresso}
          aria-label={`${titulo ?? ROTULO_TIPO_JOB[job.tipo]}: ${job.progresso}%`}
        >
          <div className="crm-progresso__barra" style={{ width: `${job.progresso}%` }} />
        </div>
      )}
      <span className="crm-nota">
        {job.status === 'falhou'
          ? job.erro
          : `${job.progresso}% · ${job.etapa ?? (job.status === 'pendente' ? 'Na fila' : '')}`}
        {job.concluidoEm && ` · ${dataHora(job.concluidoEm)}`}
      </span>
      {job.workerParado && (
        <div className="crm-alerta crm-alerta--barrado" role="alert">
          <strong>Processamento parado — avise o administrador</strong>
        </div>
      )}
    </div>
  );
}
