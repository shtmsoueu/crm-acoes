// Brand Kits iniciais (doc 03 §6.1): pré-preenchidos com a coleção "credor" de docs/11-design-tokens.json
// (via @crm/ui/tokens.json, gerado dessa fonte única). Todos nascem "a confirmar com kit oficial" e SEM
// autorização (Q2): a peça sai sem logo, com o nome por escrito, e a exportação fica bloqueada até
// alguém registrar a autorização. BTG nasce "pendente" (Q1). Ver docs/DECISOES-PENDENTES.md.
import { createRequire } from 'node:module';
import type { BrandKitDados, RegraVerbal } from '@crm/contracts';

const require = createRequire(import.meta.url);

type ColecaoCredor = Record<string, Record<string, string>>;

export interface Semente {
  semente: string;
  dados: BrandKitDados;
  regras: RegraVerbal[];
}

const NOMES: Record<string, string> = {
  serasa: 'Serasa',
  arc4: 'ARC4',
  btg: 'BTG Pactual',
  carrefour: 'Carrefour CSF',
  atacadao: 'Cartão Atacadão',
};

/**
 * DF-07: janela de disparo conhecida (exemplo do ROD para a ARC4: seg–sex 8h–20h, sáb 8h–14h).
 * Nasce "a confirmar" como o resto do kit; os demais credores ficam sem janela até o kit oficial.
 */
const JANELAS: Record<string, BrandKitDados['janelaDisparo']> = {
  arc4: [
    { dias: [1, 2, 3, 4, 5], inicio: '08:00', fim: '20:00' },
    { dias: [6], inicio: '08:00', fim: '14:00' },
  ],
};

/** DF-04: regras verbais conhecidas por credor (M2/M3). Os demais ficam vazios até o kit oficial. */
const REGRAS: Record<string, RegraVerbal[]> = {
  serasa: [
    { tipo: 'usar', termo: 'oficial', orientacao: 'Sempre em minúsculo.' },
    { tipo: 'usar', termo: 'prorrogado', orientacao: 'Para campanha estendida.' },
    { tipo: 'evitar', termo: 'continua', orientacao: 'Use "prorrogado".' },
    { tipo: 'usar', termo: 'empresas parceiras', orientacao: 'O desconto é das empresas parceiras, não da Serasa.' },
  ],
  arc4: [
    { tipo: 'usar', termo: 'até 90%', orientacao: 'Desconto sempre com "até".' },
    { tipo: 'evitar', termo: 'prazo final', orientacao: 'ARC4 não usa datas de prazo.' },
  ],
  btg: [
    { tipo: 'evitar', termo: 'última chance', orientacao: 'BTG: sem percentual, sem prazo e sem "última chance".' },
    { tipo: 'evitar', termo: 'desconto de', orientacao: 'BTG não comunica percentual de desconto.' },
  ],
};

export function sementesCredor(): Semente[] {
  const tokens = require('@crm/ui/tokens.json') as { credor: Record<string, unknown> };
  const colecao = Object.fromEntries(Object.entries(tokens.credor).filter(([chave, v]) => !chave.startsWith('$') && typeof v === 'object' && v !== null)) as ColecaoCredor;
  return Object.entries(colecao).map(([chave, valores]) => {
      const cores = Object.fromEntries(Object.entries(valores).filter(([, v]) => /^#[0-9A-Fa-f]{6}$/.test(v)).map(([k, v]) => [k, v.toUpperCase()]));
      const pendente = /pendente/i.test(valores.status ?? '');
      return {
        semente: `credor:${chave}`,
        regras: REGRAS[chave] ?? [],
        dados: {
          tipo: 'credor',
          nome: NOMES[chave] ?? chave,
          cores,
          fonte: valores.fonte ?? null,
          assinaturaPosicao: valores['assinatura-assessoria'] === 'rodape' ? 'rodape' : 'topo',
          tomVoz: null,
          palavrasProibidas: [],
          assinaturaPadrao: null,
          dominiosPermitidos: [],
          diretrizFotografia: null,
          regraLogo: valores['regra-logo'] ?? null,
          raioBloco: 24,
          janelaDisparo: JANELAS[chave] ?? [],
          statusMarca: pendente ? 'pendente' : 'a_confirmar',
          observacao: pendente ? 'Q1: credor direto ou banco de origem da ARC4? Até a decisão, sem logo.' : 'Valores das fichas M2. A confirmar com o kit oficial (Q2).',
        },
      } satisfies Semente;
    });
}
