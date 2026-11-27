// Massa 100% fictícia: nomes inventados, CPFs gerados pelo algoritmo a partir de bases sequenciais,
// telefones em DDDs válidos com assinante 9xxxx-xxxx gerado, e-mails em domínio .exemplo.
import { calcularDvCpf, type Mapeamento } from '@crm/contracts';

export const cpfFicticio = (n: number) => {
  const base = String(100_000_000 + n).padStart(9, '0');
  return base + calcularDvCpf(base);
};

export const NOMES = ['Ana Ficticia Souza', 'Bruno Exemplo Lima', 'Carla Teste Rocha', 'Dr. Davi Modelo Alves', 'Eva Amostra Dias'];

export type Linha = Record<string, unknown>;

export function linhaFicticia(n: number, extra: Linha = {}): Linha {
  return {
    CONTRATO: `CT-${String(n).padStart(6, '0')}`,
    DOCUMENTO: cpfFicticio(n),
    NOME: NOMES[n % NOMES.length],
    CELULAR: `(11) 9${String(8000_0000 + n).slice(0, 4)}-${String(n).padStart(4, '0')}`,
    FIXO: '',
    EMAIL: `cliente${n}@carteira.exemplo`,
    CREDOR: 'Credor Ficticio',
    PRODUTO: 'Cartao',
    DIAS: String(10 + (n % 400)),
    SALDO: '1.234,56',
    PROPOSTA: '617,28',
    LINK: `https://neg.exemplo/c/${n}`,
    BANCO: '001',
    ACORDO: 'N',
    OPTOUT: 'N',
    OBITO: 'N',
    JUDICIAL: 'N',
    ...extra,
  };
}

export const MAPEAMENTO: Mapeamento = {
  campos: {
    id_externo: 'CONTRATO',
    cpf_cnpj: 'DOCUMENTO',
    nome_completo: 'NOME',
    credor: 'CREDOR',
    produto: 'PRODUTO',
    dias_atraso: 'DIAS',
    valor_divida: 'SALDO',
    valor_proposta: 'PROPOSTA',
    link_negociacao: 'LINK',
    banco_origem: 'BANCO',
  },
  fixos: {},
  telefones: ['CELULAR', 'FIXO'],
  emails: ['EMAIL'],
  flags: { acordo_ativo: 'ACORDO', opt_out: 'OPTOUT', obito: 'OBITO', judicial: 'JUDICIAL' },
};

/** Gerador pseudoaleatório determinístico (mulberry32) para testes de propriedade reprodutíveis. */
export function aleatorio(semente: number) {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
