'use client';
import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

interface Base {
  rotulo: string;
  erro?: string;
  ajuda?: ReactNode;
}

function Moldura({ id, rotulo, erro, ajuda, children }: Base & { id: string; children: ReactNode }) {
  return (
    <div className="crm-campo">
      <label htmlFor={id} className="crm-nota">
        {rotulo}
      </label>
      {children}
      {ajuda && !erro && (
        <span id={`${id}-ajuda`} className="crm-nota">
          {ajuda}
        </span>
      )}
      {erro && (
        <span id={`${id}-erro`} className="crm-nota text-estado-barrado" role="alert">
          {erro}
        </span>
      )}
    </div>
  );
}

const descrito = (id: string, erro?: string, ajuda?: ReactNode) => (erro ? `${id}-erro` : ajuda ? `${id}-ajuda` : undefined);

export function Entrada({ rotulo, erro, ajuda, ...props }: Base & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <Moldura id={id} rotulo={rotulo} erro={erro} ajuda={ajuda}>
      <input id={id} className="crm-input" aria-invalid={erro ? true : undefined} aria-describedby={descrito(id, erro, ajuda)} {...props} />
    </Moldura>
  );
}

export function Selecao({ rotulo, erro, ajuda, children, ...props }: Base & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <Moldura id={id} rotulo={rotulo} erro={erro} ajuda={ajuda}>
      <select id={id} className="crm-select" aria-invalid={erro ? true : undefined} aria-describedby={descrito(id, erro, ajuda)} {...props}>
        {children}
      </select>
    </Moldura>
  );
}

export function AreaTexto({ rotulo, erro, ajuda, ...props }: Base & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <Moldura id={id} rotulo={rotulo} erro={erro} ajuda={ajuda}>
      <textarea id={id} className="crm-textarea" aria-invalid={erro ? true : undefined} aria-describedby={descrito(id, erro, ajuda)} {...props} />
    </Moldura>
  );
}

export function Caixa({ rotulo, ...props }: { rotulo: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex items-start gap-2">
      <input type="checkbox" className="mt-1" {...props} />
      <span>{rotulo}</span>
    </label>
  );
}

export function Botao({ ocupado, children, secundario, ...props }: { ocupado?: boolean; secundario?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button className={`crm-btn ${secundario ? 'crm-btn--sec' : ''} w-fit`} disabled={ocupado || props.disabled} aria-busy={ocupado || undefined} {...props}>
      {ocupado ? 'Aguarde…' : children}
    </button>
  );
}
