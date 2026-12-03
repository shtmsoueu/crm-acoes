// Passo 4 do assistente (item 27): retrato do público → qualidade → arquivo → ficha, sem sair do assistente.
// Funções puras (testadas em preparo.test.ts); a tela fica em app/_ui/acao/preparo.tsx.
import type { PendenciaAcao } from '@crm/contracts';

export type EtapaPreparo = 'retrato' | 'qualidade' | 'arquivo' | 'ficha';
export type EstadoEtapa = 'espera' | 'rodando' | 'ok' | 'barrou';

export const ETAPAS_PREPARO: readonly { id: EtapaPreparo; titulo: string; explicacao: string }[] = [
  { id: 'retrato', titulo: 'Retrato do público', explicacao: 'Guarda a lista de clientes como está agora.' },
  { id: 'qualidade', titulo: 'Conferência', explicacao: 'Confere telefones, textos e quem não pode receber.' },
  { id: 'arquivo', titulo: 'Arquivo', explicacao: 'Monta o arquivo do Kolmeya, um por texto.' },
  { id: 'ficha', titulo: 'Ficha de disparo', explicacao: 'O passo a passo para subir no Kolmeya.' },
];

/** Passos do assistente que o operador pode corrigir sem sair dele. */
export type PassoAssistente = 0 | 1 | 2;

export type Destino =
  | { tipo: 'passo'; passo: PassoAssistente; rotulo: string }
  | { tipo: 'link'; href: string; rotulo: string };

/** Para onde mandar o operador para resolver o que barrou. `null` = nada a fazer pelo assistente. */
export function destinoDaPendencia(p: Pick<PendenciaAcao, 'onde'>, kitId: string): Destino | null {
  switch (p.onde) {
    case 'publico':
      return { tipo: 'passo', passo: 0, rotulo: 'Voltar para Público' };
    case 'mensagem':
      return { tipo: 'passo', passo: 1, rotulo: 'Voltar para Mensagem' };
    case 'disparo':
      return { tipo: 'passo', passo: 2, rotulo: 'Voltar para Disparo' };
    case 'marca':
      return { tipo: 'link', href: `/marcas/${kitId}`, rotulo: 'Abrir a marca do credor' };
    case 'kolmeya':
      return { tipo: 'link', href: '/configuracoes/kolmeya', rotulo: 'Abrir Configurações › Kolmeya' };
    default:
      return null;
  }
}

const MARCADORES: Record<string, string> = {
  whatsapp: 'o WhatsApp do credor',
  data_limite: 'a data limite',
  data: 'a data',
  link: 'o link',
};

/** Tira jargão das mensagens da API para mostrar ao operador. */
export function emLinguagemSimples(mensagem: string): string {
  return mensagem
    .replace(/\bsnapshot\b/gi, 'retrato')
    .replace(/\{(\w+)\}/g, (_, m: string) => MARCADORES[m] ?? m.replace(/_/g, ' '));
}

/** O que barra uma etapa: a conferência só olha o que é dela; o arquivo olha tudo. */
export function pendenciasDa(pendencias: readonly PendenciaAcao[], etapa: 'qualidade' | 'arquivo'): PendenciaAcao[] {
  return etapa === 'qualidade' ? pendencias.filter((p) => p.etapa === 'qualidade') : [...pendencias];
}

/** Estado inicial das etapas e o que fica quando uma barra: as anteriores ok, a dela barrada, as seguintes em espera. */
export function estadosAte(etapa: EtapaPreparo, estado: EstadoEtapa): Record<EtapaPreparo, EstadoEtapa> {
  const i = ETAPAS_PREPARO.findIndex((e) => e.id === etapa);
  return Object.fromEntries(
    ETAPAS_PREPARO.map((e, j) => [e.id, j < i ? 'ok' : j === i ? estado : 'espera']),
  ) as Record<EtapaPreparo, EstadoEtapa>;
}

export const ESPERA: Record<EtapaPreparo, EstadoEtapa> = Object.freeze({
  retrato: 'espera',
  qualidade: 'espera',
  arquivo: 'espera',
  ficha: 'espera',
});

/** Passos de correção distintos, na ordem do assistente, para os botões de "voltar". */
export function destinosUnicos(pendencias: readonly PendenciaAcao[], kitId: string): Destino[] {
  const vistos = new Map<string, Destino>();
  for (const p of pendencias) {
    const d = destinoDaPendencia(p, kitId);
    if (!d) continue;
    const chave = d.tipo === 'passo' ? `p${d.passo}` : d.href;
    if (!vistos.has(chave)) vistos.set(chave, d);
  }
  return [...vistos.values()].sort((a, b) => ordem(a) - ordem(b));
}
const ordem = (d: Destino) => (d.tipo === 'passo' ? d.passo : 10);

/** Item 10: variáveis dos textos escolhidos que o operador preenche na ação. {data} é apelido de {data_limite}. */
export function exigidosPelosTextos(textos: readonly string[]): { dataLimite: boolean; link: boolean } {
  const usa = (v: string) => textos.some((t) => t.includes(`{${v}}`));
  return { dataLimite: usa('data_limite') || usa('data'), link: usa('link') };
}
