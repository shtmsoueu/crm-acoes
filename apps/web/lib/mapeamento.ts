// Item 13: mapeamento automático das colunas da fonte para o lead, pelo nome da coluna.
// Se a fonte já tem um modelo salvo (último mapeamento usado), ele vem primeiro.
import { CampoEscalar, FlagLead, type Mapeamento } from '@crm/contracts';

const chave = (c: string) =>
  c
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

const SINONIMOS: Record<CampoEscalar, string[]> = {
  id_externo: ['contrato', 'id_externo', 'id_cliente', 'cod_cliente', 'codigo_cliente', 'numero_contrato', 'id'],
  cpf_cnpj: ['cpf_cnpj', 'cpf', 'cnpj', 'documento', 'doc', 'cpf_cliente'],
  nome_completo: ['nome_completo', 'nome', 'nome_cliente', 'cliente', 'devedor'],
  credor: ['credor', 'carteira', 'cedente'],
  produto: ['produto', 'produto_contratado'],
  dias_atraso: ['dias_atraso', 'dias_em_atraso', 'atraso', 'dias', 'aging'],
  valor_divida: ['valor_divida', 'valor', 'saldo', 'divida', 'valor_atualizado', 'saldo_devedor'],
  valor_proposta: ['valor_proposta', 'proposta', 'valor_acordo', 'valor_oferta'],
  link_negociacao: ['link_negociacao', 'link', 'url', 'link_acordo'],
  banco_origem: ['banco_origem', 'banco', 'cod_banco'],
};

const FLAGS: Record<FlagLead, string[]> = {
  opt_out: ['opt_out', 'optout', 'nao_perturbe'],
  acordo_ativo: ['acordo_ativo', 'acordo', 'tem_acordo'],
  obito: ['obito', 'falecido'],
  judicial: ['judicial', 'acao_judicial'],
  cpc: ['cpc'],
};

const TELEFONE = /^(cel|celular|telefone|fone|tel|whatsapp|movel|ddd_celular)_?\d*$/;
const EMAIL = /^e_?mail_?\d*$/;

/** Mantém do modelo só as colunas que ainda existem na fonte. */
function doModelo(colunas: readonly string[], modelo: Mapeamento): Mapeamento {
  const tem = new Set(colunas);
  const filtra = <K extends string>(r: Partial<Record<K, string>>) =>
    Object.fromEntries(Object.entries(r).filter(([, c]) => tem.has(c as string))) as Partial<Record<K, string>>;
  return {
    campos: filtra(modelo.campos ?? {}),
    fixos: { ...(modelo.fixos ?? {}) },
    telefones: (modelo.telefones ?? []).filter((c) => tem.has(c)),
    emails: (modelo.emails ?? []).filter((c) => tem.has(c)),
    flags: filtra(modelo.flags ?? {}),
  };
}

export function mapearAutomatico(colunas: readonly string[], modelo?: Mapeamento | null): Mapeamento {
  if (modelo && Object.keys(modelo.campos ?? {}).length) {
    const m = doModelo(colunas, modelo);
    if (Object.keys(m.campos).length) return m;
  }
  const porChave = new Map(colunas.map((c) => [chave(c), c]));
  const usadas = new Set<string>();
  const acha = (lista: string[]) => {
    for (const s of lista) {
      const c = porChave.get(s);
      if (c && !usadas.has(c)) {
        usadas.add(c);
        return c;
      }
    }
    return undefined;
  };
  const campos: Mapeamento['campos'] = {};
  for (const campo of CampoEscalar.options) {
    const c = acha(SINONIMOS[campo]);
    if (c) campos[campo] = c;
  }
  const flags: Mapeamento['flags'] = {};
  for (const f of FlagLead.options) {
    const c = acha(FLAGS[f]);
    if (c) flags[f] = c;
  }
  const livres = colunas.filter((c) => !usadas.has(c));
  return {
    campos,
    fixos: {},
    telefones: livres.filter((c) => TELEFONE.test(chave(c))).slice(0, 10),
    emails: livres.filter((c) => EMAIL.test(chave(c))).slice(0, 5),
    flags,
  };
}
