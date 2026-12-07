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
  twcapital: 'TW Capital',
};

/** Prefixo da carteira no Cod_Modelo (S-ATR-04). Editável no Brand Kit; único no tenant. */
const PREFIXOS: Record<string, string> = {
  serasa: 'S',
  carrefour: 'C',
  arc4: 'AR',
  atacadao: 'AT',
  btg: 'B',
  twcapital: 'TW',
};

/**
 * Carteiras da operação que ainda não têm ficha de marca em docs/11 (sem cor: o nome vai por escrito).
 * TW Capital: centro de custo próprio no Kolmeya (docs/12 §5).
 */
const SEM_FICHA: Record<string, Record<string, string>> = {
  twcapital: { 'assinatura-assessoria': 'topo' },
};

type TipoCanalSemente = 'link' | 'whatsapp' | 'telefone' | '0800' | 'app';
export interface CanalSemente {
  tipo: TipoCanalSemente;
  /** Como está escrito na ficha (sem completar dígito nem DDD que a ficha não traz; ver P93). */
  valor: string;
  /** Nome do(s) arquivo(s) em referencias/brandbooks onde o canal está escrito. */
  fonte: string;
}

const IVP = 'Identidades_Visuais_Projeto.pdf';
const BCC = 'Brandbook_Comunicacao_Cobranca.pdf';
const AMBOS = `${IVP}, ${BCC}`;

/** WhatsApps "um por peça" de Carrefour e Atacadão: a ficha escreve o DDD (61) uma vez para a lista (P93). */
const WHATSAPPS_CSF = [
  '(61) 8228-3124',
  '(61) 9588-4279',
  '(61) 8271-9965',
  '(61) 9508-7077',
  '(61) 9379-3073',
  '(61) 9164-7687',
];

/**
 * Canais oficiais lidos das fichas de marca (pdftotext em referencias/brandbooks, item 10 das correções 1c).
 * Só o que está escrito; o que a ficha não traz fica de fora (TW Capital não tem ficha). Todos nascem
 * "a confirmar" (`conferido = false`): aparecem em Marcas com a fonte, mas não vão para o devedor (rodízio de
 * WhatsApp) até alguém conferir no site oficial do credor (P89, P94).
 */
export const CANAIS_SEMENTE: Readonly<Record<string, readonly CanalSemente[]>> = Object.freeze({
  serasa: [
    { tipo: 'whatsapp', valor: '(11) 99575-2096', fonte: AMBOS },
    { tipo: 'telefone', valor: '3003 6300', fonte: IVP },
    { tipo: 'link', valor: 'serasa.com.br/entrar', fonte: BCC },
  ],
  arc4: [
    { tipo: '0800', valor: '0800 400 5860', fonte: AMBOS },
    { tipo: 'whatsapp', valor: '(11) 91315-4006', fonte: AMBOS },
    { tipo: 'link', valor: 'renegocie.arc4.com.br', fonte: BCC },
    { tipo: 'link', valor: 'arc4.com.br', fonte: IVP },
  ],
  btg: [
    { tipo: 'whatsapp', valor: '(11) 4007-2511', fonte: IVP },
    { tipo: 'telefone', valor: '4007-2511', fonte: IVP },
    { tipo: '0800', valor: '0800-001-2511', fonte: IVP },
    { tipo: 'link', valor: 'btgpactual.com', fonte: IVP },
  ],
  carrefour: [
    { tipo: '0800', valor: '0800 800-7050', fonte: AMBOS },
    ...WHATSAPPS_CSF.map((valor) => ({ tipo: 'whatsapp' as const, valor, fonte: IVP })),
    { tipo: 'telefone', valor: '(11) 3004-2222', fonte: IVP },
    { tipo: '0800', valor: '0800 718 2222', fonte: IVP },
    { tipo: 'link', valor: 'carrefour.com.br', fonte: IVP },
    { tipo: 'link', valor: 'app.carrefoursolucoes.com.br/acordo-de-divida', fonte: IVP },
  ],
  atacadao: [
    { tipo: '0800', valor: '0800 800-7050', fonte: AMBOS },
    ...WHATSAPPS_CSF.map((valor) => ({ tipo: 'whatsapp' as const, valor, fonte: IVP })),
    { tipo: 'telefone', valor: '(11) 4004-5626', fonte: IVP },
    { tipo: '0800', valor: '0800 722 8472', fonte: IVP },
    { tipo: 'link', valor: 'atacadao.com.br', fonte: IVP },
    { tipo: 'link', valor: 'app.cartaoatacadao.com.br/acordo-de-divida', fonte: IVP },
  ],
});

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
    {
      tipo: 'usar',
      termo: 'empresas parceiras',
      orientacao: 'O desconto é das empresas parceiras, não da Serasa.',
    },
  ],
  arc4: [
    { tipo: 'usar', termo: 'até 90%', orientacao: 'Desconto sempre com "até".' },
    { tipo: 'evitar', termo: 'prazo final', orientacao: 'ARC4 não usa datas de prazo.' },
  ],
  btg: [
    {
      tipo: 'evitar',
      termo: 'última chance',
      orientacao: 'BTG: sem percentual, sem prazo e sem "última chance".',
    },
    { tipo: 'evitar', termo: 'desconto de', orientacao: 'BTG não comunica percentual de desconto.' },
  ],
};

export function sementesCredor(): Semente[] {
  const tokens = require('@crm/ui/tokens.json') as { credor: Record<string, unknown> };
  const colecao = {
    ...(Object.fromEntries(
      Object.entries(tokens.credor).filter(
        ([chave, v]) => !chave.startsWith('$') && typeof v === 'object' && v !== null,
      ),
    ) as ColecaoCredor),
    ...SEM_FICHA,
  };
  return Object.entries(colecao).map(([chave, valores]) => {
    const cores = Object.fromEntries(
      Object.entries(valores)
        .filter(([, v]) => /^#[0-9A-Fa-f]{6}$/.test(v))
        .map(([k, v]) => [k, v.toUpperCase()]),
    );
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
        prefixoCodigo: PREFIXOS[chave] ?? null,
        statusMarca: pendente ? 'pendente' : 'a_confirmar',
        observacao: pendente
          ? 'Credor direto ou banco de origem da ARC4? Até a decisão, sem logo.'
          : SEM_FICHA[chave]
            ? 'Carteira sem ficha de marca: cores, fonte e canais a cadastrar. O nome vai por escrito.'
            : 'Valores da ficha de marca do credor. A confirmar com o kit oficial.',
      },
    } satisfies Semente;
  });
}
