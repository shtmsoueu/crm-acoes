// Tudo o que a Ação precisa para gerar mailing, e o que a impede de gerar.
// As MESMAS regras rodam na API (antes de enfileirar) e no worker (no momento da exportação):
// uma autorização que vence entre o clique e o processamento ainda bloqueia.
import {
  descreverJanela,
  descreverTipo,
  hojeBr,
  horaDentroDaJanela,
  reguaPadrao,
  janelaEfetiva,
  liberacaoExportacao,
  linkNoDominioOficial,
  situacaoAutorizacao,
  vigenteEm,
  type DegrauRegua,
  type Fase,
  type StatusAcao,
  type TipoAcao,
  type JanelaDisparo,
  type LiberacaoExportacao,
  type ModoLote,
  type OndeResolver,
  type PendenciaAcao,
  type PerfilExportacao,
  type ProdutoKolmeya,
} from '@crm/contracts';
import { normalizarTelefoneBr } from '@crm/leads';
import { variaveisDoMapeamento } from '@crm/fraseologia';
import { marcadoresDoTexto } from '@crm/mailing';
import type pg from 'pg';

export interface LinhaAcao {
  id: string;
  nome: string;
  tipo_acao: TipoAcao;
  objetivo: string | null;
  regua: DegrauRegua[];
  disparada_em: Date | null;
  disparo_quem_subiu: string | null;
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
  codigo: string;
  data_disparo: string | null;
  hora_inicio: string | null;
  modo_lote: ModoLote;
  status: StatusAcao;
  criado_em: Date;
  atualizado_em: Date;
}

export const COLUNAS_ACAO = `id, nome, tipo_acao, objetivo, regua, disparada_em, disparo_quem_subiu, canal, brand_kit_id, segment_id, snapshot_id, export_profile_id, regra_telefone, max_telefones,
  estratificar_por, data_limite::text AS data_limite, link, codigo, data_disparo::text AS data_disparo,
  to_char(hora_inicio, 'HH24:MI') AS hora_inicio, modo_lote, status, criado_em, atualizado_em`;

export interface VariacaoContexto {
  rotulo: string;
  fraseologiaId: string;
  codigo: string;
  versao: number;
  texto: string;
  status: string;
  tipo: TipoAcao;
  fase: Fase | null;
  objetivo: string;
  /** Etapa (vencimentos) ou faixa (ativo); null = todos. */
  grupo: string | null;
  brandKitId: string;
  aprovadoPor: string | null;
  aprovadoEm: string | null;
}

export interface PerfilContexto extends PerfilExportacao {
  id: string;
  arquivado: boolean;
  /** Perfil fixo do sistema (Kolmeya): só leitura, duplicável. */
  sistema: boolean;
  padrao: boolean;
  aguardandoExemplo: boolean;
  /** 7 = Leal · 2489 = TELEFONE, NOME, PRODUTO, CODIGO DE BARRAS. null = não é perfil do Kolmeya. */
  layoutKolmeya: number | null;
}

export interface CentroCustoContexto {
  centroId: number;
  nome: string;
  produto: ProdutoKolmeya;
  faixaScore: 2 | 3;
  removerNaoPerturbe: boolean;
}

export interface ContextoAcao {
  acao: LinhaAcao;
  /** "Vencimentos · Preventivo" / "Ativo · Quitação" */
  tipoDescrito: string;
  /** Dias de cada etapa/faixa (a da ação, ou o padrão do tipo). */
  regua: readonly DegrauRegua[];
  kit: {
    id: string;
    nome: string;
    tipo: 'tenant' | 'credor';
    arquivado: boolean;
    cores: Record<string, string>;
    janela: JanelaDisparo;
    dominios: string[];
  };
  liberacao: LiberacaoExportacao;
  /** Centro de custo do Kolmeya vinculado ao credor (ativo). */
  centroCusto: CentroCustoContexto | null;
  precoSms: number;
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
  /** Os mesmos bloqueios, cada um com onde se resolve (item 27). */
  pendencias: PendenciaAcao[];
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
  limite_bytes: string | null;
  sem_aspas: boolean;
  nome_arquivo: string;
  arquivado: boolean;
  sistema: boolean;
  padrao: boolean;
  aguardando_exemplo: boolean;
  layout_kolmeya: number | null;
}

export const COLUNAS_PERFIL =
  'id, nome, plataforma, formato, delimitador, codificacao, cabecalho, colunas, formato_telefone, modo_mensagem, limite_linhas, limite_bytes, sem_aspas, nome_arquivo, arquivado, sistema, padrao, aguardando_exemplo, layout_kolmeya';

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
  limiteBytes: p.limite_bytes === null ? null : Number(p.limite_bytes),
  semAspas: p.sem_aspas,
  nomeArquivo: p.nome_arquivo,
  arquivado: p.arquivado,
  sistema: p.sistema,
  padrao: p.padrao,
  aguardandoExemplo: p.aguardando_exemplo,
  layoutKolmeya: p.layout_kolmeya,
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
      dominios_permitidos: string[];
    }>(
      'SELECT id, nome, tipo, arquivado, cores, janela_disparo, dominios_permitidos FROM brand_kits WHERE id = $1',
      [acao.brand_kit_id],
    )
  ).rows[0]!;
  const centro = (
    await c.query<{
      centro_id: number;
      nome: string;
      produto: ProdutoKolmeya;
      faixa_score: 2 | 3;
      remover_nao_perturbe: boolean;
    }>(
      // Centro fictício (semente) nunca libera a exportação: o id precisa ser o conferido no Kolmeya.
      'SELECT centro_id, nome, produto, faixa_score, remover_nao_perturbe FROM kolmeya_centros_custo WHERE brand_kit_id = $1 AND ativo AND NOT ficticio',
      [kit.id],
    )
  ).rows[0];
  const precoSms = Number(
    (await c.query<{ preco_sms: string }>('SELECT preco_sms FROM tenants WHERE id = app_tenant_id()')).rows[0]
      ?.preco_sms ?? 0.047,
  );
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
      tipo_acao: TipoAcao;
      fase: Fase | null;
      objetivo: string;
      grupo: string | null;
      brand_kit_id: string;
      aprovado_por: string | null;
      decidido_em: Date | null;
    }>(
      `SELECT v.rotulo, v.grupo, v.fraseologia_id, f.codigo, f.versao, f.texto, f.status, f.tipo_acao, f.fase, f.objetivo, f.brand_kit_id, u.nome AS aprovado_por, f.decidido_em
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
    tipo: v.tipo_acao,
    fase: v.fase,
    objetivo: v.objetivo,
    grupo: v.grupo,
    brandKitId: v.brand_kit_id,
    aprovadoPor: v.status === 'aprovada' ? v.aprovado_por : null,
    aprovadoEm: v.status === 'aprovada' ? (v.decidido_em?.toISOString() ?? null) : null,
  }));

  const perfil = acao.export_profile_id ? await carregarPerfil(c, acao.export_profile_id) : null;

  // Item 10: canal da ficha de marca ainda "a confirmar" (não conferido) nunca vai para o devedor.
  const canais = (
    await c.query<{ valor: string; valido_de: string; valido_ate: string | null }>(
      `SELECT valor, valido_de::text AS valido_de, valido_ate::text AS valido_ate FROM canais_oficiais
        WHERE brand_kit_id = $1 AND tipo = 'whatsapp' AND encerrado_em IS NULL AND conferido ORDER BY criado_em`,
      [kit.id],
    )
  ).rows;
  const whatsapps = canais
    .filter((x) => vigenteEm({ validoDe: x.valido_de, validoAte: x.valido_ate }, hoje))
    .map((x) => normalizarTelefoneBr(x.valor)?.e164)
    .filter((x): x is string => Boolean(x));

  const marcadores = new Set(variacoes.flatMap((v) => [...marcadoresDoTexto(v.texto)]));
  const campos = new Set((perfil?.colunas ?? []).map((x) => x.campo));

  const pendencias: PendenciaAcao[] = [];
  const bq = (mensagem: string, onde: OndeResolver) => pendencias.push({ mensagem, onde, etapa: 'qualidade' });
  const be = (mensagem: string, onde: OndeResolver) => pendencias.push({ mensagem, onde, etapa: 'exportacao' });
  if (acao.status === 'arquivada') bq('A ação está arquivada.', 'acao');
  if (!snap) bq('Faça o retrato do público antes.', 'publico');
  if (variacoes.length === 0) bq('Escolha pelo menos um texto aprovado.', 'mensagem');
  for (const v of variacoes) {
    if (v.status !== 'aprovada')
      bq(`O texto ${v.codigo} v${v.versao} não está aprovado (só texto aprovado exporta).`, 'mensagem');
    if (v.tipo !== acao.tipo_acao) bq(`O texto ${v.codigo} é de outro tipo de ação.`, 'mensagem');
    if (v.brandKitId !== acao.brand_kit_id) bq(`O texto ${v.codigo} é de outro credor.`, 'mensagem');
  }
  // Item 9: o texto não nasce mais ligado a um público; quem confere as variáveis é a ação.
  const mapeamento = (
    await c.query<{ mapeamento: { campos: Record<string, string>; fixos: Record<string, string> } | null }>(
      `SELECT v.definicao -> 'mapeamento' AS mapeamento FROM segments s JOIN segment_versions v ON v.segment_id = s.id AND v.numero = s.versao_atual WHERE s.id = $1`,
      [acao.segment_id],
    )
  ).rows[0]?.mapeamento;
  if (mapeamento) {
    const disponiveis = new Set(variaveisDoMapeamento(mapeamento));
    const faltam = [...marcadores].filter((m) => !disponiveis.has(m));
    if (faltam.length)
      bq(`O público escolhido não tem os dados que o texto usa: ${faltam.map((m) => `{${m}}`).join(', ')}.`, 'publico');
  }
  if ((marcadores.has('whatsapp') || campos.has('whatsapp')) && whatsapps.length === 0) {
    bq(
      'O texto usa {whatsapp}, mas o credor não tem WhatsApp vigente e conferido (confira ou cadastre em Marcas → Canais).',
      'marca',
    );
  }
  if (
    (marcadores.has('data_limite') || marcadores.has('data') || campos.has('data_limite')) &&
    !acao.data_limite
  ) {
    bq('O texto usa {data_limite}: informe a data limite da ação.', 'disparo');
  }

  // Item 1: link só nos domínios oficiais do credor. Sem domínio cadastrado = bloqueado.
  const usaLink = marcadores.has('link') || campos.has('link') || Boolean(acao.link);
  if (usaLink && kit.dominios_permitidos.length === 0)
    bq(
      'O texto usa link, mas o credor não tem domínio oficial cadastrado (Marcas → Identidade → Domínios).',
      'marca',
    );
  else if (acao.link && !linkNoDominioOficial(acao.link, kit.dominios_permitidos))
    bq('O link da ação está fora do domínio oficial do credor.', 'disparo');

  if (!liberacao.liberada) be(liberacao.motivo ?? 'Marca sem autorização de uso.', 'marca');
  if (!perfil) be('Escolha o perfil de exportação da plataforma.', 'disparo');
  else if (perfil.arquivado) be('O perfil de exportação foi arquivado. Escolha outro.', 'disparo');

  // Item 4: janela do credor obrigatória, sempre limitada a 08:00–20:00 (regra do Kolmeya).
  const efetiva = janelaEfetiva(kit.janela_disparo);
  if (efetiva.length === 0)
    be('O credor não tem janela de disparo entre 08:00 e 20:00 (Marcas → Janela de disparo).', 'marca');
  else if (
    acao.data_disparo &&
    acao.hora_inicio &&
    !horaDentroDaJanela(efetiva, acao.data_disparo, acao.hora_inicio)
  )
    be(
      `O início ${acao.hora_inicio} fica fora da janela de disparo nesse dia (${descreverJanela(efetiva)}).`,
      'disparo',
    );

  // Item 25: perfil do Kolmeya exige centro de custo vinculado (sem ele, o envio cai no "Corporativo").
  if (perfil?.layoutKolmeya) {
    if (!centro)
      be('O credor não tem centro de custo do Kolmeya ativo e conferido (Configurações → Kolmeya).', 'kolmeya');
    if (!acao.data_disparo || !acao.hora_inicio) be('Informe o dia e o horário de início do disparo.', 'disparo');
  }

  // Sem repetir a mesma mensagem (ex.: dois textos reprovados com o mesmo aviso).
  const unicas = pendencias.filter((p, i) => pendencias.findIndex((x) => x.mensagem === p.mensagem) === i);
  const daQualidade = unicas.filter((p) => p.etapa === 'qualidade').map((p) => p.mensagem);

  return {
    acao,
    tipoDescrito: descreverTipo({ tipo: acao.tipo_acao, objetivo: acao.objetivo, grupos: variacoes.map((v) => v.grupo ?? v.fase) }),
    regua: acao.regua.length ? acao.regua : reguaPadrao(acao.tipo_acao),
    kit: {
      id: kit.id,
      nome: kit.nome,
      tipo: kit.tipo,
      arquivado: kit.arquivado,
      cores: kit.cores,
      janela: kit.janela_disparo,
      dominios: kit.dominios_permitidos,
    },
    liberacao,
    centroCusto: centro
      ? {
          centroId: centro.centro_id,
          nome: centro.nome,
          produto: centro.produto,
          faixaScore: centro.faixa_score,
          removerNaoPerturbe: centro.remover_nao_perturbe,
        }
      : null,
    precoSms,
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
    janelaTexto: descreverJanela(janelaEfetiva(kit.janela_disparo)),
    marcadores,
    bloqueiosQualidade: daQualidade,
    bloqueiosExportacao: unicas.map((p) => p.mensagem),
    pendencias: unicas,
  };
}
