// O que barra uma ação e para onde mandar o operador resolver. Funções puras (testadas em preparo.test.ts).
import { linkNoDominioOficial, type PendenciaAcao } from '@crm/contracts';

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

/** Link fora do domínio oficial: mensagem que diz o que fazer. `null` = sem problema. */
export function problemaDoLink(link: string | null, credor: string, dominios: readonly string[]): string | null {
  if (!link || linkNoDominioOficial(link, dominios)) return null;
  return dominios.length
    ? `Este link não é de um domínio oficial de ${credor}. Use um endereço de: ${dominios.join(', ')}.`
    : `${credor} não tem domínio oficial cadastrado: cadastre na marca antes de usar um link.`;
}
