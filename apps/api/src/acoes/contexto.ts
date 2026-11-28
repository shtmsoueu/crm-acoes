// Tudo o que a Ação precisa para gerar mailing, e o que a impede de gerar.
// As MESMAS regras rodam na API (antes de enfileirar) e no worker (no momento da exportação):
// uma autorização que vence entre o clique e o processamento ainda bloqueia.
import {
  descreverJanela,
  hojeBr,
  liberacaoExportacao,
  situacaoAutorizacao,
  vigenteEm,
  type Fase,
  type JanelaDisparo,
  type LiberacaoExportacao,
  type PerfilExportacao,
} from '@crm/contracts';
import { normalizarTelefoneBr } from '@crm/leads';
import { marcadoresDoTexto } from '@crm/mailing';
import type pg from 'pg';

export interface LinhaAcao {
  id: string;
  nome: string;
  fase: Fase;
  canal: 'sms';
  brand_kit_id: string;
  segment_id: string;
  snapshot_id: string | null;
  export_profile_id: string | null;
  regra_telefone: 'melhor_celular' | 'todos_celulares';
  max_telefones: number;
  estratificar_por: 'faixa_atraso' | 'nenhum';
  data_limite: string | null;
  link: string | null;
  status: 'rascunho' | 'exportada' | 'arquivada';
  criado_em: Date;
  atualizado_em: Date;
}

export const COLUNAS_ACAO = `id, nome, fase, canal, brand_kit_id, segment_id, snapshot_id, export_profile_id, regra_telefone, max_telefones,
  estratificar_por, data_limite::text AS data_limite, link, status, criado_em, atualizado_em`;

export interface VariacaoContexto {
  rotulo: string;
  fraseologiaId: string;
  codigo: string;
  versao: number;
  texto: string;
  status: string;
  fase: Fase;
  brandKitId: string;
  aprovadoPor: string | null;
  aprovadoEm: string | null;
}

export interface PerfilContexto extends PerfilExportacao {
  id: string;
  arquivado: boolean;
}

export interface ContextoAcao {
  acao: LinhaAcao;
  kit: {
    id: string;
    nome: string;
    tipo: 'tenant' | 'credor';
    arquivado: boolean;
    cores: Record<string, string>;
    janela: JanelaDisparo;
  };
  liberacao: LiberacaoExportacao;
  autorizadoAte: string | null;
  segmento: { id: string; nome: string };
  snapshot: { id: string; total: number; criadoEm: string; versaoSegmento: number; truncado: boolean } | null;
  variacoes: VariacaoContexto[];
  perfil: PerfilContexto | null;
  /** WhatsApps vigentes do kit, em E.164 (DF-06). */
  whatsapps: string[];
  janelaTexto: string;
  marcadores: Set<string>;
  /** O que impede o teste de qualidade (e, portanto, a exportação). */
  bloqueiosQualidade: string[];
  /** Bloqueios da qualidade + marca sem autorização (P45) + perfil. */
  bloqueiosExportacao: string[];
}

interface LinhaPerfil {
  id: string;
  nome: string;
  plataforma: string;
  formato: 'csv' | 'txt';
  delimitador: PerfilExportacao['delimitador'];
  codificacao: PerfilExportacao['codificacao'];
  cabecalho: boolean;
  colunas: PerfilExportacao['colunas'];
  formato_telefone: PerfilExportacao['formatoTelefone'];
  modo_mensagem: PerfilExportacao['modoMensagem'];
  limite_linhas: number;
  nome_arquivo: string;
  arquivado: boolean;
}

export const COLUNAS_PERFIL =
  'id, nome, plataforma, formato, delimitador, codificacao, cabecalho, colunas, formato_telefone, modo_mensagem, limite_linhas, nome_arquivo, arquivado';

export const publicaPerfil = (p: LinhaPerfil): PerfilContexto => ({
  id: p.id,
  nome: p.nome,
  plataforma: p.plataforma,
  formato: p.formato,
  delimitador: p.delimitador,
  codificacao: p.codificacao,
  cabecalho: p.cabecalho,
  colunas: p.colunas,
  formatoTelefone: p.formato_telefone,
  modoMensagem: p.modo_mensagem,
  limiteLinhas: p.limite_linhas,
  nomeArquivo: p.nome_arquivo,
  arquivado: p.arquivado,
});

export async function carregarPerfil(c: pg.PoolClient, id: string): Promise<PerfilContexto | null> {
  const r = (await c.query<LinhaPerfil>(`SELECT ${COLUNAS_PERFIL} FROM export_profiles WHERE id = $1`, [id]))
    .rows[0];
  return r ? publicaPerfil(r) : null;
}

/** null se a ação não existe (ou é de outro tenant: o RLS esconde). */
export async function carregarContextoAcao(c: pg.PoolClient, acaoId: string): Promise<ContextoAcao | null> {
  const acao = (await c.query<LinhaAcao>(`SELECT ${COLUNAS_ACAO} FROM acoes WHERE id = $1`, [acaoId]))
    .rows[0];
  if (!acao) return null;
  const hoje = hojeBr();

  const kit = (
    await c.query<{
      id: string;
      nome: string;
      tipo: 'tenant' | 'credor';
      arquivado: boolean;
      cores: Record<string, string>;
      janela_disparo: JanelaDisparo;
    }>('SELECT id, nome, tipo, arquivado, cores, janela_disparo FROM brand_kits WHERE id = $1', [
      acao.brand_kit_id,
    ])
  ).rows[0]!;
  const auts = (
    await c.query<{ vigencia_inicio: string; vigencia_fim: string; revogada_em: Date | null }>(
      'SELECT vigencia_inicio::text AS vigencia_inicio, vigencia_fim::text AS vigencia_fim, revogada_em FROM brand_kit_autorizacoes WHERE brand_kit_id = $1',
      [kit.id],
    )
  ).rows.map((a) => ({
    vigenciaInicio: a.vigencia_inicio,
    vigenciaFim: a.vigencia_fim,
    revogadaEm: a.revogada_em?.toISOString() ?? null,
  }));
  const situacao = situacaoAutorizacao(auts, hoje);
  const liberacao = liberacaoExportacao({ tipo: kit.tipo, arquivado: kit.arquivado }, situacao);

  const segmento = (
    await c.query<{ id: string; nome: string }>('SELECT id, nome FROM segments WHERE id = $1', [
      acao.segment_id,
    ])
  ).rows[0]!;
  const snap = acao.snapshot_id
    ? (
        await c.query<{ id: string; total: number; criado_em: Date; numero: number; truncado: boolean }>(
          `SELECT sn.id, sn.total, sn.criado_em, v.numero, sn.truncado FROM segment_snapshots sn JOIN segment_versions v ON v.id = sn.segment_version_id WHERE sn.id = $1`,
          [acao.snapshot_id],
        )
      ).rows[0]
    : undefined;

  const variacoes = (
    await c.query<{
      rotulo: string;
      fraseologia_id: string;
      codigo: string;
      versao: number;
      texto: string;
      status: string;
      fase: Fase;
      brand_kit_id: string;
      aprovado_por: string | null;
      decidido_em: Date | null;
    }>(
      `SELECT v.rotulo, v.fraseologia_id, f.codigo, f.versao, f.texto, f.status, f.fase, f.brand_kit_id, u.nome AS aprovado_por, f.decidido_em
         FROM acao_variacoes v JOIN fraseologias f ON f.id = v.fraseologia_id LEFT JOIN users u ON u.id = f.decidido_por
        WHERE v.acao_id = $1 ORDER BY v.rotulo`,
      [acaoId],
    )
  ).rows.map((v) => ({
    rotulo: v.rotulo,
    fraseologiaId: v.fraseologia_id,
    codigo: v.codigo,
    versao: v.versao,
    texto: v.texto,
    status: v.status,
    fase: v.fase,
    brandKitId: v.brand_kit_id,
    aprovadoPor: v.status === 'aprovada' ? v.aprovado_por : null,
    aprovadoEm: v.status === 'aprovada' ? (v.decidido_em?.toISOString() ?? null) : null,
  }));

  const perfil = acao.export_profile_id ? await carregarPerfil(c, acao.export_profile_id) : null;

  const canais = (
    await c.query<{ valor: string; valido_de: string; valido_ate: string | null }>(
      `SELECT valor, valido_de::text AS valido_de, valido_ate::text AS valido_ate FROM canais_oficiais
        WHERE brand_kit_id = $1 AND tipo = 'whatsapp' AND encerrado_em IS NULL ORDER BY criado_em`,
      [kit.id],
    )
  ).rows;
  const whatsapps = canais
    .filter((x) => vigenteEm({ validoDe: x.valido_de, validoAte: x.valido_ate }, hoje))
    .map((x) => normalizarTelefoneBr(x.valor)?.e164)
    .filter((x): x is string => Boolean(x));

  const marcadores = new Set(variacoes.flatMap((v) => [...marcadoresDoTexto(v.texto)]));
  const campos = new Set((perfil?.colunas ?? []).map((x) => x.campo));

  const bq: string[] = [];
  if (acao.status === 'arquivada') bq.push('A ação está arquivada.');
  if (!snap) bq.push('Gere o snapshot do público antes.');
  if (variacoes.length === 0) bq.push('Escolha pelo menos um texto aprovado.');
  for (const v of variacoes) {
    if (v.status !== 'aprovada')
      bq.push(`O texto ${v.codigo} v${v.versao} não está aprovado (só texto aprovado exporta).`);
    if (v.fase !== acao.fase) bq.push(`O texto ${v.codigo} é de outra fase da régua (DC-04).`);
    if (v.brandKitId !== acao.brand_kit_id) bq.push(`O texto ${v.codigo} é de outro credor.`);
  }
  if ((marcadores.has('whatsapp') || campos.has('whatsapp')) && whatsapps.length === 0) {
    bq.push(
      'O texto usa {whatsapp}, mas o Brand Kit não tem WhatsApp vigente (cadastre em Marcas → Canais).',
    );
  }
  if (
    (marcadores.has('data_limite') || marcadores.has('data') || campos.has('data_limite')) &&
    !acao.data_limite
  ) {
    bq.push('O texto usa {data_limite}: informe a data limite da ação.');
  }

  const be = [...bq];
  if (!liberacao.liberada) be.push(liberacao.motivo ?? 'Marca sem autorização de uso.');
  if (!perfil) be.push('Escolha o perfil de exportação da plataforma.');
  else if (perfil.arquivado) be.push('O perfil de exportação foi arquivado. Escolha outro.');

  return {
    acao,
    kit: {
      id: kit.id,
      nome: kit.nome,
      tipo: kit.tipo,
      arquivado: kit.arquivado,
      cores: kit.cores,
      janela: kit.janela_disparo,
    },
    liberacao,
    autorizadoAte: situacao.vigenteAte,
    segmento,
    snapshot: snap
      ? {
          id: snap.id,
          total: snap.total,
          criadoEm: snap.criado_em.toISOString(),
          versaoSegmento: snap.numero,
          truncado: snap.truncado,
        }
      : null,
    variacoes,
    perfil,
    whatsapps,
    janelaTexto: descreverJanela(kit.janela_disparo),
    marcadores,
    bloqueiosQualidade: [...new Set(bq)],
    bloqueiosExportacao: [...new Set(be)],
  };
}
