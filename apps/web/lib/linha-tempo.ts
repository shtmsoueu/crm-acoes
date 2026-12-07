// Etapas da ação na ordem em que acontecem. Funções puras (testadas); a tela fica em app/_ui/acao/linha-tempo.tsx.
import type { StatusAcao } from '@crm/contracts';

export type EtapaAcao = 'retrato' | 'conferencia' | 'arquivo' | 'disparo' | 'retorno' | 'conclusao';
export type EstadoEtapa = 'espera' | 'atual' | 'ok';

export const ETAPAS_ACAO: readonly { id: EtapaAcao; titulo: string; explicacao: string }[] = [
  { id: 'retrato', titulo: 'Retrato do público', explicacao: 'Guarda a lista de clientes como está agora.' },
  { id: 'conferencia', titulo: 'Conferência', explicacao: 'Confere telefones, textos e quem não pode receber.' },
  { id: 'arquivo', titulo: 'Arquivo', explicacao: 'Monta o arquivo do Kolmeya, um por texto, com a ficha de disparo.' },
  { id: 'disparo', titulo: 'Disparo', explicacao: 'Depois de subir o arquivo no Kolmeya, registre quando e quem subiu.' },
  { id: 'retorno', titulo: 'Retorno', explicacao: 'O relatório do Kolmeya entra em Operação › Retornos.' },
  { id: 'conclusao', titulo: 'Conclusão', explicacao: 'Fecha a ação quando não houver mais retorno a importar.' },
];

/** Quantas etapas cada status já cumpriu. */
const CUMPRIDAS: Record<Exclude<StatusAcao, 'rascunho' | 'arquivada'>, number> = {
  pronta: 2,
  arquivo_gerado: 3,
  disparada: 4,
  retorno_importado: 5,
  concluida: 6,
};

export function estadoDasEtapas(a: {
  status: StatusAcao;
  temRetrato: boolean;
  /** O último arquivo foi gerado com regras antigas: precisa ser gerado de novo. */
  regrasAntigas: boolean;
}): Record<EtapaAcao, EstadoEtapa> {
  let feitas = a.status === 'rascunho' || a.status === 'arquivada' ? (a.temRetrato ? 1 : 0) : CUMPRIDAS[a.status];
  if (a.regrasAntigas && a.status === 'arquivo_gerado') feitas = 2;
  return Object.fromEntries(
    ETAPAS_ACAO.map((e, i) => [e.id, i < feitas ? 'ok' : i === feitas && a.status !== 'arquivada' ? 'atual' : 'espera']),
  ) as Record<EtapaAcao, EstadoEtapa>;
}
