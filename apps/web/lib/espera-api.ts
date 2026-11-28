// Espera a API ficar pronta antes de mostrar erro.
//
// No `pnpm dev` (e num deploy que reinicia a API) o web costuma responder antes da API. Nesse intervalo o
// rewrite do Next (/api/v1 → API) devolve `500` com corpo em texto puro ("Internal Server Error"), ou o
// fetch falha na rede. A API, por sua vez, sempre responde erro em JSON (`{ erro: … }`, ver
// apps/api/src/comum/http.ts). Esse é o critério para distinguir "API ainda subindo" de "a API respondeu erro".
//
// Só métodos sem efeito (GET/HEAD) são repetidos: repetir um POST que chegou a ser processado
// poderia duplicar a operação.

export class ErroApiIndisponivel extends Error {
  constructor() {
    super('O servidor está iniciando ou fora do ar. Tente de novo em instantes.');
  }
}

/** A resposta veio do proxy (API fora do ar), não da API. */
export function apiIndisponivel(r: Response): boolean {
  if (r.status === 502 || r.status === 503 || r.status === 504) return true;
  if (r.status >= 500) return !(r.headers.get('content-type') ?? '').includes('application/json');
  return false;
}

export interface OpcoesEspera {
  /** Tempo total aguardando a API. Cobre o `tsc` + boot do Nest no `pnpm dev`. */
  janelaMs?: number;
  /** Pausa entre tentativas. */
  intervaloMs?: number;
  /** Chamado uma vez, na primeira falha (a tela passa a dizer "Conectando ao servidor…"). */
  aoAguardar?: () => void;
  /** Chamado ao fim da espera, com sucesso ou não (só se aoAguardar foi chamado). */
  aoRetomar?: () => void;
  // Injetáveis para teste.
  buscar?: typeof fetch;
  esperar?: (ms: number) => Promise<void>;
  relogio?: () => number;
}

const repetivel = (init: RequestInit) => {
  const m = (init.method ?? 'GET').toUpperCase();
  return m === 'GET' || m === 'HEAD';
};

export async function buscarAguardandoApi(url: string, init: RequestInit, opcoes: OpcoesEspera = {}): Promise<Response> {
  const {
    janelaMs = 15_000,
    intervaloMs = 750,
    aoAguardar,
    aoRetomar,
    buscar = (...a) => fetch(...a),
    esperar = (ms) => new Promise((ok) => setTimeout(ok, ms)),
    relogio = Date.now,
  } = opcoes;

  if (!repetivel(init)) return buscar(url, init);

  const fim = relogio() + janelaMs;
  let aguardando = false;
  try {
    for (;;) {
      try {
        const r = await buscar(url, init);
        if (!apiIndisponivel(r)) return r;
      } catch (e) {
        // Abortado por quem chamou não é "API fora": propaga.
        if ((e as Error)?.name === 'AbortError') throw e;
      }
      if (fim - relogio() < intervaloMs) throw new ErroApiIndisponivel();
      if (!aguardando) {
        aguardando = true;
        aoAguardar?.();
      }
      await esperar(intervaloMs);
    }
  } finally {
    if (aguardando) aoRetomar?.();
  }
}

// Estado global "aguardando a API", para o <Carregando> trocar o texto enquanto as tentativas acontecem.
let emEspera = 0;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

export const esperaGlobal = {
  aoAguardar: () => {
    emEspera++;
    avisar();
  },
  aoRetomar: () => {
    emEspera = Math.max(0, emEspera - 1);
    avisar();
  },
  assinar(f: () => void) {
    ouvintes.add(f);
    return () => void ouvintes.delete(f);
  },
  aguardando: () => emEspera > 0,
};
