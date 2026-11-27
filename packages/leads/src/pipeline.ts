import {
  CAMPOS_OBRIGATORIOS,
  CampoEscalar,
  FLAGS_SUPRESSAO,
  FlagLead,
  normalizarCpfCnpj,
  validarCnpj,
  validarCpf,
  type EtapaFunil,
  type FaixaAtraso,
  type FiltrosSegmento,
  type Funil,
  type LeadCanonico,
  type Mapeamento,
  type RegistroEtapa,
  type Telefone,
} from '@crm/contracts';
import { normalizarPrimeiroNome } from '@crm/sms-counter';
import { calcularFaixa, resolverBancoOrigem, type MapeamentoBancoOrigem } from './enriquecimento';
import {
  converterBooleano,
  converterInteiro,
  converterNumeroBr,
  normalizarEmail,
  normalizarLink,
  normalizarTelefoneBr,
  texto,
} from './normalizacao';

export type LinhaOrigem = Record<string, unknown>;

export interface Supressao {
  /** Recebe o CPF/CNPJ normalizado; o chamador compara por hash, o pipeline não guarda nada. */
  documento?: (cpfCnpj: string) => boolean;
  telefone?: (e164: string) => boolean;
  email?: (email: string) => boolean;
}

export interface ConfigPipeline {
  mapeamento: Mapeamento;
  faixasAtraso: FaixaAtraso[];
  filtros: FiltrosSegmento;
  bancosOrigem: MapeamentoBancoOrigem[];
  supressao?: Supressao;
  /** Verificação opcional de domínio (ex.: MX). Sem ela, só sintaxe + erros de digitação. */
  verificarDominio?: (dominio: string) => boolean | Promise<boolean>;
}

export interface ResultadoPipeline {
  leads: LeadCanonico[];
  funil: Funil;
}

const ORDEM: EtapaFunil[] = ['extrair', 'mapear', 'normalizar', 'validar', 'enriquecer', 'filtrar', 'suprimir', 'deduplicar'];

/** Erros de configuração do mapeamento. Mensagens citam só nomes de coluna, nunca valores. */
export function validarMapeamento(colunasOrigem: readonly string[], mapeamento: Mapeamento): string[] {
  const existentes = new Set(colunasOrigem.map((c) => c.toLowerCase()));
  const erros: string[] = [];
  const conferir = (coluna: string, papel: string) => {
    if (!existentes.has(coluna.toLowerCase())) erros.push(`A coluna "${coluna}" (${papel}) não existe na origem.`);
  };
  for (const [campo, coluna] of Object.entries(mapeamento.campos)) if (coluna) conferir(coluna, campo);
  mapeamento.telefones.forEach((c) => conferir(c, 'telefone'));
  mapeamento.emails.forEach((c) => conferir(c, 'e-mail'));
  for (const [flag, coluna] of Object.entries(mapeamento.flags)) if (coluna) conferir(coluna, `flag ${flag}`);
  for (const campo of CAMPOS_OBRIGATORIOS) {
    if (!mapeamento.campos[campo] && !mapeamento.fixos[campo]) erros.push(`O campo obrigatório "${campo}" não foi mapeado.`);
  }
  return erros;
}

class Etapa {
  entrada = 0;
  saida = 0;
  readonly descartes: Record<string, number> = {};
  readonly avisos: Record<string, number> = {};
  constructor(readonly nome: EtapaFunil) {}
  descartar(motivo: string): null {
    this.descartes[motivo] = (this.descartes[motivo] ?? 0) + 1;
    return null;
  }
  avisar(motivo: string, n = 1) {
    if (n > 0) this.avisos[motivo] = (this.avisos[motivo] ?? 0) + n;
  }
  registro(): RegistroEtapa {
    return { etapa: this.nome, entrada: this.entrada, saida: this.saida, descartes: { ...this.descartes }, avisos: { ...this.avisos } };
  }
}

interface Bruto {
  campos: Partial<Record<CampoEscalar, unknown>>;
  telefones: unknown[];
  emails: unknown[];
  flags: Partial<Record<FlagLead, unknown>>;
}

type Normalizado = Omit<LeadCanonico, 'primeiro_nome' | 'faixa_atraso' | 'banco_origem_nome'>;

const vazio = (v: unknown) => v == null || (typeof v === 'string' && v.trim() === '');
const normalizarChave = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Extrair → Mapear → Normalizar → Validar → Enriquecer → Filtrar → Suprimir → Deduplicar.
 * Cada etapa conta entrada, saída e motivo de descarte: entrada − descartes = saída.
 * Processa linha a linha (streaming); só o conjunto de documentos vistos fica em memória.
 * Nunca escreve em console e nunca põe valores de linha em mensagens de erro.
 */
export async function executarPipeline(
  linhas: Iterable<LinhaOrigem> | AsyncIterable<LinhaOrigem>,
  config: ConfigPipeline,
): Promise<ResultadoPipeline> {
  const etapas = Object.fromEntries(ORDEM.map((e) => [e, new Etapa(e)])) as Record<EtapaFunil, Etapa>;
  const { mapeamento, filtros, supressao } = config;
  const credoresFiltro = new Set(filtros.credores.map(normalizarChave));
  const faixasFiltro = new Set(filtros.faixas);
  const vistos = new Set<string>();
  const leads: LeadCanonico[] = [];
  let chaves: Map<string, string> | null = null;

  const coluna = (linha: LinhaOrigem, nome: string) => linha[chaves?.get(nome.toLowerCase()) ?? nome];

  for await (const linha of linhas as AsyncIterable<LinhaOrigem>) {
    // 1. Extrair
    const ex = etapas.extrair;
    ex.entrada++;
    if (Object.values(linha).every(vazio)) {
      ex.descartar('linha_vazia');
      continue;
    }
    if (!chaves) {
      const colunas = Object.keys(linha);
      const erros = validarMapeamento(colunas, mapeamento);
      if (erros.length) throw new Error(`Mapeamento inválido: ${erros.join(' ')}`);
      chaves = new Map(colunas.map((c) => [c.toLowerCase(), c]));
    }
    ex.saida++;

    // 2. Mapear
    etapas.mapear.entrada++;
    const bruto: Bruto = { campos: {}, telefones: [], emails: [], flags: {} };
    for (const campo of CampoEscalar.options) {
      const col = mapeamento.campos[campo];
      bruto.campos[campo] = col ? coluna(linha, col) : mapeamento.fixos[campo];
      if (col && vazio(bruto.campos[campo]) && mapeamento.fixos[campo]) bruto.campos[campo] = mapeamento.fixos[campo];
    }
    bruto.telefones = mapeamento.telefones.map((c) => coluna(linha, c));
    bruto.emails = mapeamento.emails.map((c) => coluna(linha, c));
    for (const flag of FlagLead.options) {
      const col = mapeamento.flags[flag];
      if (col) bruto.flags[flag] = coluna(linha, col);
    }
    etapas.mapear.saida++;

    // 3. Normalizar
    const no = etapas.normalizar;
    no.entrada++;
    const telefones: Telefone[] = [];
    for (const t of bruto.telefones) {
      if (vazio(t)) continue;
      const n = normalizarTelefoneBr(t);
      if (!n) no.avisar('telefone_invalido');
      else if (!telefones.some((x) => x.e164 === n.e164)) telefones.push(n);
    }
    const emails: string[] = [];
    for (const e of bruto.emails) {
      if (vazio(e)) continue;
      const n = normalizarEmail(texto(e));
      if (!n) {
        no.avisar('email_invalido');
        continue;
      }
      if (config.verificarDominio && !(await config.verificarDominio(n.slice(n.lastIndexOf('@') + 1)))) {
        no.avisar('email_dominio_invalido');
        continue;
      }
      if (!emails.includes(n)) emails.push(n);
    }
    const numero = (campo: CampoEscalar, conv: (v: unknown) => number | null, aviso: string) => {
      const v = bruto.campos[campo];
      if (vazio(v)) return null;
      const n = conv(v);
      if (n === null) no.avisar(aviso);
      return n;
    };
    const link = vazio(bruto.campos.link_negociacao) ? null : normalizarLink(bruto.campos.link_negociacao);
    if (!vazio(bruto.campos.link_negociacao) && link === null) no.avisar('link_invalido');
    const flags: Partial<Record<FlagLead, boolean>> = {};
    for (const f of Object.keys(bruto.flags) as FlagLead[]) flags[f] = converterBooleano(bruto.flags[f]);
    const docBruto = bruto.campos.cpf_cnpj;
    const normalizado: Normalizado = {
      id_externo: texto(bruto.campos.id_externo),
      cpf_cnpj: vazio(docBruto) ? '' : normalizarCpfCnpj(typeof docBruto === 'number' ? docBruto : texto(docBruto)),
      nome_completo: texto(bruto.campos.nome_completo),
      telefones,
      emails,
      credor: texto(bruto.campos.credor),
      produto: texto(bruto.campos.produto) || null,
      dias_atraso: numero('dias_atraso', converterInteiro, 'dias_atraso_invalido'),
      valor_divida: numero('valor_divida', converterNumeroBr, 'valor_invalido'),
      valor_proposta: numero('valor_proposta', converterNumeroBr, 'valor_invalido'),
      link_negociacao: link,
      banco_origem: texto(bruto.campos.banco_origem) || null,
      flags,
    };
    no.saida++;

    // 4. Validar (um motivo por registro, na ordem de gravidade)
    const va = etapas.validar;
    va.entrada++;
    const doc = normalizado.cpf_cnpj;
    const motivoValidacao = !normalizado.id_externo
      ? 'id_externo_ausente'
      : !doc
        ? 'cpf_cnpj_ausente'
        : !(doc.length === 11 ? validarCpf(doc) : validarCnpj(doc))
          ? 'cpf_cnpj_invalido'
          : !normalizado.nome_completo
            ? 'nome_ausente'
            : !normalizado.credor
              ? 'credor_ausente'
              : null;
    if (motivoValidacao) {
      va.descartar(motivoValidacao);
      continue;
    }
    va.saida++;

    // 5. Enriquecer
    etapas.enriquecer.entrada++;
    const lead: LeadCanonico = {
      ...normalizado,
      primeiro_nome: normalizarPrimeiroNome(normalizado.nome_completo),
      faixa_atraso: calcularFaixa(normalizado.dias_atraso, config.faixasAtraso),
      banco_origem_nome: resolverBancoOrigem(normalizado.banco_origem, config.bancosOrigem),
    };
    etapas.enriquecer.saida++;

    // 6. Filtros do segmento
    const fi = etapas.filtrar;
    fi.entrada++;
    const motivoFiltro = (() => {
      if (credoresFiltro.size && !credoresFiltro.has(normalizarChave(lead.credor))) return 'fora_credor';
      if (faixasFiltro.size && (lead.faixa_atraso === null || !faixasFiltro.has(lead.faixa_atraso))) return 'fora_faixa';
      if (filtros.diasAtrasoMin !== null && (lead.dias_atraso === null || lead.dias_atraso < filtros.diasAtrasoMin)) return 'atraso_fora_intervalo';
      if (filtros.diasAtrasoMax !== null && (lead.dias_atraso === null || lead.dias_atraso > filtros.diasAtrasoMax)) return 'atraso_fora_intervalo';
      if (filtros.valorMin !== null && (lead.valor_divida === null || lead.valor_divida < filtros.valorMin)) return 'valor_fora_intervalo';
      if (filtros.valorMax !== null && (lead.valor_divida === null || lead.valor_divida > filtros.valorMax)) return 'valor_fora_intervalo';
      if (filtros.exigirCelular && !lead.telefones.some((t) => t.celular)) return 'sem_celular';
      if (filtros.exigirEmail && lead.emails.length === 0) return 'sem_email';
      return null;
    })();
    if (motivoFiltro) {
      fi.descartar(motivoFiltro);
      continue;
    }
    fi.saida++;

    // 7. Supressões: flags da carteira, depois lista de supressão do tenant
    const su = etapas.suprimir;
    su.entrada++;
    const flag = FLAGS_SUPRESSAO.find((f) => lead.flags[f]);
    if (flag) {
      su.descartar(flag);
      continue;
    }
    if (supressao?.documento?.(lead.cpf_cnpj)) {
      su.descartar('lista_supressao');
      continue;
    }
    if (supressao?.telefone) {
      const antes = lead.telefones.length;
      lead.telefones = lead.telefones.filter((t) => !supressao.telefone!(t.e164));
      su.avisar('telefone_suprimido', antes - lead.telefones.length);
    }
    if (supressao?.email) {
      const antes = lead.emails.length;
      lead.emails = lead.emails.filter((e) => !supressao.email!(e));
      su.avisar('email_suprimido', antes - lead.emails.length);
    }
    if (filtros.exigirCelular && !lead.telefones.some((t) => t.celular)) {
      su.descartar('sem_celular_apos_supressao');
      continue;
    }
    if (filtros.exigirEmail && lead.emails.length === 0) {
      su.descartar('sem_email_apos_supressao');
      continue;
    }
    su.saida++;

    // 8. Deduplicar por CPF/CNPJ (fica a primeira ocorrência)
    const de = etapas.deduplicar;
    de.entrada++;
    if (vistos.has(lead.cpf_cnpj)) {
      de.descartar('duplicado_cpf_cnpj');
      continue;
    }
    vistos.add(lead.cpf_cnpj);
    de.saida++;
    leads.push(lead);
  }

  const registros = ORDEM.map((e) => etapas[e].registro());
  return { leads, funil: { entrada: registros[0]!.entrada, saida: registros.at(-1)!.saida, etapas: registros } };
}

