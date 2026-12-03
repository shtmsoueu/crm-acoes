// Importação do retorno da plataforma (doc 05 §5). Roda no WORKER.
// - "SAIR" e afins entram na lista de supressão do tenant (vale para TODAS as ações futuras).
// - Número inválido soma ocorrência; a partir da 2ª, o mailing passa a descartar o telefone.
// - Cada evento guarda o Cod_Modelo e a variação da linha exportada (resultado por texto, doc 06).
// O arquivo enviado é apagado ao fim (minimização): fica só o resumo.
import { createHash } from 'node:crypto';
import { hojeBr, normalizarCpfCnpj, type EventoRetorno, type MapeamentoRetorno } from '@crm/contracts';
import { normalizarTelefoneBr } from '@crm/leads';
import { arquivoBlacklist, normalizarEvento, soDigitos, telefoneKolmeya } from '@crm/mailing';
import { auditar } from '../auditoria/auditoria.js';
import { mudarStatus } from './ciclo.js';
import type { SessaoAtual } from '../comum/http.js';
import { lerArquivo } from '../dados/conectores/arquivo.js';
import type { Progresso } from '../dados/dados.service.js';
import { ErroJob, type DependenciasMailing } from './mailing.js';

// Duas consultas em vez de um JOIN: sob RLS e sem estatísticas, o plano do JOIN varria o retrato inteiro a
// cada linha exportada. O retrato é lido numa passada só e cruzado aqui, em memória.
export const SQL_EXPORTADOS = `WITH e AS MATERIALIZED (
    SELECT id, criado_em, (manifesto #>> '{snapshot,id}')::uuid AS snapshot_id FROM action_exports WHERE acao_id = $1
  )
  SELECT DISTINCT ON (el.telefone_hash) el.telefone_hash, el.cod_modelo, el.variacao, e.snapshot_id, el.lead_ordem
    FROM export_linhas el JOIN e ON e.id = el.export_id
   ORDER BY el.telefone_hash, e.criado_em DESC`;

export const SQL_CPFS_DO_RETRATO = 'SELECT ordem, cpf_cnpj_hash FROM snapshot_leads WHERE snapshot_id = $1';

export interface ResumoRetorno {
  linhas: number;
  eventos: number;
  porEvento: Partial<Record<EventoRetorno, number>>;
  optOutsNovos: number;
  optOutsJaExistentes: number;
  invalidosMarcados: number;
  semTelefone: number;
  statusDesconhecido: number;
  /** Item 5: os valores de status que não reconheci, com a contagem (até 20 valores). */
  statusNaoReconhecidos: Record<string, number>;
  foraDoMailing: number;
  /** Telefone da ação, mas com outro CPF no relatório (item 28: casa telefone + CPF). */
  cpfDivergente: number;
  formato: MapeamentoRetorno['formato'];
  porCodModelo: Record<string, Partial<Record<EventoRetorno, number>>>;
  /** Linhas do arquivo telefone;cpf para subir na blacklist do Kolmeya. */
  blacklist: number;
}

const LOTE = 2000;
const hex = (b: Buffer) => b.toString('hex');
const texto = (v: unknown) => (v == null ? '' : String(v).trim());

export async function processarRetorno(
  d: DependenciasMailing,
  s: Pick<SessaoAtual, 'tenantId' | 'usuarioId'>,
  retornoId: string,
  progresso: Progresso,
): Promise<ResumoRetorno> {
  const ret = await d.banco.comTenant(s.tenantId, async (c) => {
    const r = (
      await c.query<{
        id: string;
        acao_id: string;
        nome_arquivo: string;
        arquivo_chave: string | null;
        mapeamento: MapeamentoRetorno;
        acao_nome: string;
        acao_codigo: string;
      }>(
        'SELECT r.id, r.acao_id, r.nome_arquivo, r.arquivo_chave, r.mapeamento, a.nome AS acao_nome, a.codigo AS acao_codigo FROM retornos r JOIN acoes a ON a.id = r.acao_id WHERE r.id = $1',
        [retornoId],
      )
    ).rows[0];
    if (!r) throw new ErroJob('Retorno não encontrado.');
    // Telefone → Cod_Modelo, variação e CPF (hash) da exportação mais recente da ação que o incluiu.
    const linhas = (
      await c.query<{
        telefone_hash: Buffer;
        cod_modelo: string;
        variacao: string;
        snapshot_id: string | null;
        lead_ordem: number;
      }>(SQL_EXPORTADOS, [r.acao_id])
    ).rows;
    const cpfs = new Map<string, Map<number, Buffer>>();
    for (const id of new Set(linhas.map((x) => x.snapshot_id))) {
      if (!id) continue;
      const doRetrato = await c.query<{ ordem: number; cpf_cnpj_hash: Buffer | null }>(SQL_CPFS_DO_RETRATO, [id]);
      cpfs.set(
        id,
        new Map(doRetrato.rows.flatMap((x) => (x.cpf_cnpj_hash ? [[x.ordem, x.cpf_cnpj_hash] as const] : []))),
      );
    }
    const exportados = new Map(
      linhas.map((x) => [
        hex(x.telefone_hash),
        {
          cod_modelo: x.cod_modelo,
          variacao: x.variacao,
          cpf_hash: (x.snapshot_id && cpfs.get(x.snapshot_id)?.get(x.lead_ordem)) || null,
        },
      ]),
    );
    return { ...r, exportados };
  });
  if (!ret.arquivo_chave) throw new ErroJob('O arquivo deste retorno já foi processado.');

  await progresso(5, 'Lendo o arquivo');
  const lido = await lerArquivo(
    await d.armazenamento.ler(s.tenantId, ret.arquivo_chave),
    ret.nome_arquivo,
  ).catch((e: Error) => {
    throw new ErroJob(`Não consegui ler o arquivo: ${e.message}`);
  });
  const m = ret.mapeamento;
  const faltando = [m.colunaTelefone, m.colunaStatus, m.colunaResposta].filter(
    (x): x is string => Boolean(x) && !lido.colunas.includes(x!),
  );
  if (faltando.length)
    throw new ErroJob(
      `Colunas não encontradas no arquivo: ${faltando.join(', ')}. Colunas do arquivo: ${lido.colunas.join(', ')}.`,
    );

  const resumo: ResumoRetorno = {
    linhas: lido.linhas.length,
    eventos: 0,
    porEvento: {},
    optOutsNovos: 0,
    optOutsJaExistentes: 0,
    invalidosMarcados: 0,
    semTelefone: 0,
    statusDesconhecido: 0,
    statusNaoReconhecidos: {},
    foraDoMailing: 0,
    cpfDivergente: 0,
    formato: m.formato ?? 'generico',
    porCodModelo: {},
    blacklist: 0,
  };
  const eventos: {
    linha: number;
    hash: Buffer;
    evento: EventoRetorno;
    cod: string | null;
    variacao: string | null;
  }[] = [];
  const optOuts = new Map<string, Buffer>();
  /** telefone;cpf dos opt-outs, só com o que veio no arquivo do operador (nada sai do banco). */
  const paraBlacklist = new Map<string, { telefone: string; cpf: string | null }>();
  const invalidos = new Map<string, Buffer>();

  lido.linhas.forEach((linha, i) => {
    const tel = normalizarTelefoneBr(texto(linha[m.colunaTelefone]));
    if (!tel) {
      resumo.semTelefone++;
      return;
    }
    const status = texto(linha[m.colunaStatus]);
    const evento = normalizarEvento(status, m.colunaResposta ? texto(linha[m.colunaResposta]) : null);
    if (!evento) {
      resumo.statusDesconhecido++;
      const chave = status.slice(0, 60) || '(vazio)';
      if (chave in resumo.statusNaoReconhecidos || Object.keys(resumo.statusNaoReconhecidos).length < 20)
        resumo.statusNaoReconhecidos[chave] = (resumo.statusNaoReconhecidos[chave] ?? 0) + 1;
      return;
    }
    const hash = d.cifra.hashDocumento(s.tenantId, 'telefone', tel.e164);
    const cpfArquivo = m.colunaCpf ? normalizarCpfCnpj(texto(linha[m.colunaCpf])) : '';
    let exp = ret.exportados.get(hex(hash));
    // Item 28: com CPF no relatório, casa telefone + CPF. Telefone igual com outro CPF não é desta ação.
    if (
      exp &&
      cpfArquivo &&
      exp.cpf_hash &&
      !exp.cpf_hash.equals(d.cifra.hashDocumento(s.tenantId, 'documento', cpfArquivo))
    ) {
      resumo.cpfDivergente++;
      exp = undefined;
    }
    if (!exp) resumo.foraDoMailing++;
    eventos.push({
      linha: i + 1,
      hash,
      evento,
      cod: exp?.cod_modelo ?? null,
      variacao: exp?.variacao ?? null,
    });
    resumo.porEvento[evento] = (resumo.porEvento[evento] ?? 0) + 1;
    if (exp) {
      const porCod = (resumo.porCodModelo[exp.cod_modelo] ??= {});
      porCod[evento] = (porCod[evento] ?? 0) + 1;
    }
    if (evento === 'opt_out') {
      optOuts.set(hex(hash), hash);
      paraBlacklist.set(hex(hash), {
        telefone: telefoneKolmeya(tel.e164) ?? soDigitos(tel.e164),
        cpf: cpfArquivo ? soDigitos(cpfArquivo) : null,
      });
    }
    if (evento === 'invalido') invalidos.set(hex(hash), hash);
  });
  resumo.eventos = eventos.length;

  // Arquivo telefone;cpf no modelo de blacklist do Kolmeya (o operador sobe lá). Cifrado em repouso e com prazo.
  let blacklist: { nome: string; chave: string; linhas: number; bytes: number; sha256: string } | null = null;
  if (paraBlacklist.size) {
    const conteudo = Buffer.from(arquivoBlacklist([...paraBlacklist.values()]), 'utf8');
    const chave = `blacklist-${retornoId}.bin`;
    await d.armazenamento.gravar(s.tenantId, chave, conteudo);
    blacklist = {
      nome: `BLACKLIST_${ret.acao_codigo}_${hojeCompacto()}.txt`,
      chave,
      linhas: paraBlacklist.size,
      bytes: conteudo.length,
      sha256: createHash('sha256').update(conteudo).digest('hex'),
    };
    resumo.blacklist = paraBlacklist.size;
  }

  await progresso(40, `Gravando ${eventos.length.toLocaleString('pt-BR')} eventos`);
  await d.banco
    .comTenant(s.tenantId, async (c) => {
      for (let i = 0; i < eventos.length; i += LOTE) {
        const lote = eventos.slice(i, i + LOTE);
        await c.query(
          `INSERT INTO retorno_eventos (retorno_id, tenant_id, linha, telefone_hash, evento, cod_modelo, variacao)
         SELECT $1, app_tenant_id(), l, h, e, c, v FROM unnest($2::int[], $3::bytea[], $4::text[], $5::text[], $6::text[]) AS t(l, h, e, c, v)`,
          [
            retornoId,
            lote.map((x) => x.linha),
            lote.map((x) => x.hash),
            lote.map((x) => x.evento),
            lote.map((x) => x.cod),
            lote.map((x) => x.variacao),
          ],
        );
        await progresso(
          40 + Math.floor(((i + lote.length) / Math.max(1, eventos.length)) * 40),
          'Gravando os eventos',
        );
      }

      if (optOuts.size) {
        const hashes = [...optOuts.values()];
        const r = await c.query(
          `INSERT INTO suppression_list (tenant_id, tipo, valor_hash, motivo, criado_por)
         SELECT app_tenant_id(), 'telefone', h, $2, $3 FROM unnest($1::bytea[]) AS t(h)
         ON CONFLICT (tenant_id, tipo, valor_hash) DO NOTHING`,
          [hashes, `Opt-out no retorno (SAIR) · ${ret.acao_nome}`.slice(0, 120), s.usuarioId],
        );
        resumo.optOutsNovos = r.rowCount ?? 0;
        resumo.optOutsJaExistentes = hashes.length - resumo.optOutsNovos;
      }
      if (invalidos.size) {
        await c.query(
          `INSERT INTO telefones_invalidos (tenant_id, telefone_hash) SELECT app_tenant_id(), h FROM unnest($1::bytea[]) AS t(h)
         ON CONFLICT (tenant_id, telefone_hash) DO UPDATE SET ocorrencias = telefones_invalidos.ocorrencias + 1, ultimo_em = now()`,
          [[...invalidos.values()]],
        );
        resumo.invalidosMarcados = invalidos.size;
      }
      await c.query(
        `UPDATE retornos SET resumo = $2, arquivo_chave = NULL, blacklist = $3,
         blacklist_expira_em = CASE WHEN $3::jsonb IS NULL THEN NULL ELSE now() + make_interval(days => $4) END WHERE id = $1`,
        [
          retornoId,
          JSON.stringify(resumo),
          blacklist ? JSON.stringify(blacklist) : null,
          d.config.MAILING_DIAS_ARQUIVO,
        ],
      );
      // O retorno prova que a ação foi disparada. Em outras etapas ele entra do mesmo jeito (o "SAIR" nunca é
      // recusado), só não muda a etapa.
      const status = (
        await c.query<{ status: string }>('SELECT status FROM acoes WHERE id = $1 FOR UPDATE', [ret.acao_id])
      ).rows[0]?.status;
      if (status === 'arquivo_gerado' || status === 'disparada')
        await mudarStatus(c, s, ret.acao_id, 'retorno_importado');
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'retorno.importado',
        entidade: 'retorno',
        entidadeId: retornoId,
        metadados: {
          acao: ret.acao_id,
          linhas: resumo.linhas,
          eventos: resumo.eventos,
          optOutsNovos: resumo.optOutsNovos,
          invalidosMarcados: resumo.invalidosMarcados,
          cpfDivergente: resumo.cpfDivergente,
          statusNaoReconhecidos: resumo.statusDesconhecido,
          blacklist: resumo.blacklist,
        },
      });
    })
    .catch(async (e) => {
      if (blacklist) await d.armazenamento.remover(s.tenantId, blacklist.chave).catch(() => undefined);
      throw e;
    });
  await d.armazenamento.remover(s.tenantId, ret.arquivo_chave).catch(() => undefined);
  return resumo;
}

const hojeCompacto = () => hojeBr().replace(/-/g, '');
