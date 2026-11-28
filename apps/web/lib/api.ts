'use client';
// Cliente HTTP do navegador. Fala só com a própria origem (/api/v1 → API via rewrite do Next).
// - sempre manda o cabeçalho CSRF (a API recusa método não-GET sem ele)
// - em 401, faz UMA renovação compartilhada (refresh rotativo) e repete a chamada uma vez
// - se a renovação falhar, manda para /entrar guardando a página de volta

import { buscarAguardandoApi, ErroApiIndisponivel, esperaGlobal } from './espera-api';

export const BASE = '/api/v1';

export interface DetalheCampo {
  campo: string;
  mensagem: string;
}

export class ErroHttp extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensagem: string,
    readonly detalhes: unknown = null,
  ) {
    super(mensagem);
  }

  /** Erros de validação por campo (`empresa.cnpj` → mensagem). */
  get campos(): Record<string, string> {
    if (!Array.isArray(this.detalhes)) return {};
    const r: Record<string, string> = {};
    for (const d of this.detalhes as Partial<DetalheCampo>[]) if (d?.campo && d.mensagem) r[d.campo] ??= d.mensagem;
    return r;
  }

  get semPermissao() {
    return this.status === 403 && this.codigo === 'sem_permissao';
  }
}

let renovando: Promise<boolean> | null = null;

function renovar(): Promise<boolean> {
  renovando ??= fetch(`${BASE}/auth/renovar`, { method: 'POST', headers: { 'x-crm-requisicao': '1' }, credentials: 'same-origin' })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      setTimeout(() => (renovando = null), 0);
    });
  return renovando;
}

export function irParaLogin() {
  if (typeof window === 'undefined') return;
  const volta = window.location.pathname + window.location.search;
  if (!window.location.pathname.startsWith('/entrar')) window.location.assign(`/entrar?volta=${encodeURIComponent(volta)}`);
}

interface Opcoes {
  metodo?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  corpo?: unknown;
  /** Rotas públicas (login, cadastro…): 401 é resposta, não sessão vencida. */
  publica?: boolean;
}

async function lerErro(r: Response): Promise<ErroHttp> {
  try {
    const b = (await r.json()) as { erro?: { codigo?: string; mensagem?: string; detalhes?: unknown } };
    return new ErroHttp(r.status, b.erro?.codigo ?? 'erro', b.erro?.mensagem ?? 'Algo deu errado. Tente de novo.', b.erro?.detalhes ?? null);
  } catch {
    return new ErroHttp(r.status, 'erro', r.status >= 500 ? 'O servidor não respondeu como esperado. Tente de novo em instantes.' : 'Algo deu errado. Tente de novo.');
  }
}

export async function api<T = unknown>(caminho: string, opcoes: Opcoes = {}): Promise<T> {
  const metodo = opcoes.metodo ?? (opcoes.corpo === undefined ? 'GET' : 'POST');
  const ehForm = typeof FormData !== 'undefined' && opcoes.corpo instanceof FormData;
  const init: RequestInit = {
    method: metodo,
    credentials: 'same-origin',
    headers: { 'x-crm-requisicao': '1', ...(opcoes.corpo !== undefined && !ehForm ? { 'content-type': 'application/json' } : {}) },
    body: opcoes.corpo === undefined ? undefined : ehForm ? (opcoes.corpo as FormData) : JSON.stringify(opcoes.corpo),
  };
  let r: Response;
  try {
    // GET espera a API subir por alguns segundos (ver espera-api.ts); os demais métodos vão direto.
    r = await buscarAguardandoApi(BASE + caminho, init, esperaGlobal);
    if (r.status === 401 && !opcoes.publica) {
      if (await renovar()) r = await fetch(BASE + caminho, init);
      if (r.status === 401) {
        irParaLogin();
        throw await lerErro(r);
      }
    }
  } catch (e) {
    if (e instanceof ErroHttp) throw e;
    if (e instanceof ErroApiIndisponivel) throw new ErroHttp(503, 'api_indisponivel', e.message);
    throw new ErroHttp(0, 'rede', 'Sem conexão com o servidor. Verifique sua internet e tente de novo.');
  }
  if (!r.ok) throw await lerErro(r);
  if (r.status === 204) return undefined as T;
  const tipo = r.headers.get('content-type') ?? '';
  return (tipo.includes('application/json') ? await r.json() : undefined) as T;
}

/** Lê o token do fragmento (#token=…) e limpa a barra de endereço para ele não ficar no histórico. */
export function tokenDoFragmento(): string | null {
  if (typeof window === 'undefined') return null;
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
  if (token) window.history.replaceState(null, '', window.location.pathname);
  return token;
}
