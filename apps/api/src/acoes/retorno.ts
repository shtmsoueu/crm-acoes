// Importação do retorno da plataforma (doc 05 §5). Roda no WORKER.
// - "SAIR" e afins entram na lista de supressão do tenant (vale para TODAS as ações futuras).
// - Número inválido soma ocorrência; a partir da 2ª, o mailing passa a descartar o telefone.
// - Cada evento guarda o Cod_Modelo e a variação da linha exportada (resultado por texto, doc 06).
// O arquivo enviado é apagado ao fim (minimização): fica só o resumo.
import { type EventoRetorno, type MapeamentoRetorno } from '@crm/contracts';
import { normalizarTelefoneBr } from '@crm/leads';
import { normalizarEvento } from '@crm/mailing';
import { auditar } from '../auditoria/auditoria.js';
import type { SessaoAtual } from '../comum/http.js';
import { lerArquivo } from '../dados/conectores/arquivo.js';
import type { Progresso } from '../dados/dados.service.js';
import { ErroJob, type DependenciasMailing } from './mailing.js';

export interface ResumoRetorno {
  linhas: number;
  eventos: number;
  porEvento: Partial<Record<EventoRetorno, number>>;
  optOutsNovos: number;
  optOutsJaExistentes: number;
  invalidosMarcados: number;
  semTelefone: number;
  statusDesconhecido: number;
  foraDoMailing: number;
  porCodModelo: Record<string, Partial<Record<EventoRetorno, number>>>;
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
      }>(
        'SELECT r.id, r.acao_id, r.nome_arquivo, r.arquivo_chave, r.mapeamento, a.nome AS acao_nome FROM retornos r JOIN acoes a ON a.id = r.acao_id WHERE r.id = $1',
        [retornoId],
      )
    ).rows[0];
    if (!r) throw new ErroJob('Retorno não encontrado.');
    // Telefone → Cod_Modelo e variação da exportação mais recente da ação que o incluiu.
    const exportados = (
      await c.query<{ telefone_hash: Buffer; cod_modelo: string; variacao: string }>(
        `SELECT DISTINCT ON (el.telefone_hash) el.telefone_hash, el.cod_modelo, el.variacao
           FROM export_linhas el JOIN action_exports e ON e.id = el.export_id
          WHERE e.acao_id = $1 ORDER BY el.telefone_hash, e.criado_em DESC`,
        [r.acao_id],
      )
    ).rows;
    return { ...r, exportados: new Map(exportados.map((x) => [hex(x.telefone_hash), x])) };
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
    foraDoMailing: 0,
    porCodModelo: {},
  };
  const eventos: {
    linha: number;
    hash: Buffer;
    evento: EventoRetorno;
    cod: string | null;
    variacao: string | null;
  }[] = [];
  const optOuts = new Map<string, Buffer>();
  const invalidos = new Map<string, Buffer>();

  lido.linhas.forEach((linha, i) => {
    const tel = normalizarTelefoneBr(texto(linha[m.colunaTelefone]));
    if (!tel) {
      resumo.semTelefone++;
      return;
    }
    const evento = normalizarEvento(
      texto(linha[m.colunaStatus]),
      m.colunaResposta ? texto(linha[m.colunaResposta]) : null,
    );
    if (!evento) {
      resumo.statusDesconhecido++;
      return;
    }
    const hash = d.cifra.hashDocumento(s.tenantId, 'telefone', tel.e164);
    const exp = ret.exportados.get(hex(hash));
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
    if (evento === 'opt_out') optOuts.set(hex(hash), hash);
    if (evento === 'invalido') invalidos.set(hex(hash), hash);
  });
  resumo.eventos = eventos.length;

  await progresso(40, `Gravando ${eventos.length.toLocaleString('pt-BR')} eventos`);
  await d.banco.comTenant(s.tenantId, async (c) => {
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
    await c.query('UPDATE retornos SET resumo = $2, arquivo_chave = NULL WHERE id = $1', [
      retornoId,
      JSON.stringify(resumo),
    ]);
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
      },
    });
  });
  await d.armazenamento.remover(s.tenantId, ret.arquivo_chave).catch(() => undefined);
  return resumo;
}
