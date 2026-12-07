// Centros de custo do Kolmeya (item 25) e configurações da empresa (itens 3 e 26).
// SEM integração: o id do centro de custo é digitado à mão, como aparece na tela do Kolmeya.
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import {
  CentroCustoEntrada,
  ConfiguracoesEmpresa,
  type CentroCusto,
  type ProdutoKolmeya,
} from '@crm/contracts';
import { z } from 'zod';
import { auditar } from '../auditoria/auditoria.js';
import { ErroApi, Ip, Requer, Sessao, ValidacaoZod, type SessaoAtual } from '../comum/http.js';
import { Banco } from '../db/banco.js';
import { BANCO } from '../db/banco.module.js';
import type pg from 'pg';

interface LinhaCentro {
  id: string;
  brand_kit_id: string;
  credor: string;
  centro_id: number;
  nome: string;
  produto: ProdutoKolmeya;
  faixa_score: 2 | 3;
  remover_nao_perturbe: boolean;
  ativo: boolean;
  ficticio: boolean;
  atualizado_em: Date;
}

const publica = (c: LinhaCentro) => ({
  id: c.id,
  brandKitId: c.brand_kit_id,
  credor: c.credor,
  centroId: c.centro_id,
  nome: c.nome,
  produto: c.produto,
  faixaScore: c.faixa_score,
  removerNaoPerturbe: c.remover_nao_perturbe,
  ativo: c.ativo,
  ficticio: c.ficticio,
  atualizadoEm: c.atualizado_em.toISOString(),
});

const SELECT = `SELECT c.id, c.brand_kit_id, k.nome AS credor, c.centro_id, c.nome, c.produto, c.faixa_score, c.remover_nao_perturbe, c.ativo, c.ficticio, c.atualizado_em
  FROM kolmeya_centros_custo c JOIN brand_kits k ON k.id = c.brand_kit_id`;

@Injectable()
export class KolmeyaService {
  constructor(@Inject(BANCO) private readonly banco: Banco) {}

  /**
   * Semente fictícia (CLAUDE.md, regra 10): um centro por credor semeado, INATIVO e com id 9000xx.
   * Só exporta depois que alguém digita o id real (visto no Kolmeya) e ativa.
   */
  private async garantirSementes(c: pg.PoolClient) {
    await c.query(
      `INSERT INTO kolmeya_centros_custo (tenant_id, brand_kit_id, centro_id, nome, ativo, ficticio, semente)
       SELECT app_tenant_id(), k.id, 900000 + row_number() OVER (ORDER BY k.semente)::int, upper(k.nome) || ' (FICTICIO)', false, true, k.semente
         FROM brand_kits k
        WHERE k.tipo = 'credor' AND k.semente IS NOT NULL AND NOT k.arquivado
          AND NOT EXISTS (SELECT 1 FROM kolmeya_centros_custo x WHERE x.semente = k.semente)
       ON CONFLICT DO NOTHING`,
    );
  }

  async listar(s: SessaoAtual) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      await this.garantirSementes(c);
      return (
        await c.query<LinhaCentro>(`${SELECT} ORDER BY lower(k.nome), c.ativo DESC, c.centro_id`)
      ).rows.map(publica);
    });
  }

  private async validarKit(c: pg.PoolClient, brandKitId: string) {
    const k = (
      await c.query<{ tipo: string; arquivado: boolean }>(
        'SELECT tipo, arquivado FROM brand_kits WHERE id = $1',
        [brandKitId],
      )
    ).rows[0];
    if (!k || k.arquivado || k.tipo !== 'credor')
      throw new ErroApi(
        HttpStatus.BAD_REQUEST,
        'kit_invalido',
        'Escolha o Brand Kit de um credor (carteira).',
        [{ campo: 'brandKitId', mensagem: 'Escolha a carteira.' }],
      );
  }

  private erro(e: unknown): never {
    const err = e as { code?: string; constraint?: string };
    if (err.code === '23505' && err.constraint === 'kolmeya_centros_kit_ativo')
      throw new ErroApi(
        HttpStatus.CONFLICT,
        'centro_ativo_existe',
        'Essa carteira já tem um centro de custo ativo. Desative o outro antes.',
      );
    throw e;
  }

  async criar(s: SessaoAtual, d: CentroCusto, ip: string | null) {
    return this.banco
      .comTenant(s.tenantId, async (c) => {
        await this.validarKit(c, d.brandKitId);
        const id = (
          await c.query<{ id: string }>(
            `INSERT INTO kolmeya_centros_custo (tenant_id, brand_kit_id, centro_id, nome, produto, faixa_score, remover_nao_perturbe, ativo, criado_por)
             VALUES (app_tenant_id(), $1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
            [
              d.brandKitId,
              d.centroId,
              d.nome,
              d.produto,
              d.faixaScore,
              d.removerNaoPerturbe,
              d.ativo,
              s.usuarioId,
            ],
          )
        ).rows[0]!.id;
        await auditar(c, {
          tenantId: s.tenantId,
          usuarioId: s.usuarioId,
          acao: 'kolmeya.centro_criado',
          entidade: 'kolmeya_centro_custo',
          entidadeId: id,
          ip,
          metadados: { centroId: d.centroId, nome: d.nome },
        });
        return publica((await c.query<LinhaCentro>(`${SELECT} WHERE c.id = $1`, [id])).rows[0]!);
      })
      .catch((e) => this.erro(e));
  }

  async atualizar(s: SessaoAtual, id: string, d: CentroCusto, ip: string | null) {
    return this.banco
      .comTenant(s.tenantId, async (c) => {
        await this.validarKit(c, d.brandKitId);
        // Editar o id ou o nome tira a marca de "fictício": alguém conferiu no Kolmeya.
        const r = await c.query(
          `UPDATE kolmeya_centros_custo SET brand_kit_id = $2, centro_id = $3, nome = $4, produto = $5, faixa_score = $6, remover_nao_perturbe = $7, ativo = $8,
             ficticio = ficticio AND centro_id = $3 AND nome = $4, atualizado_em = now() WHERE id = $1`,
          [id, d.brandKitId, d.centroId, d.nome, d.produto, d.faixaScore, d.removerNaoPerturbe, d.ativo],
        );
        if (!r.rowCount)
          throw new ErroApi(HttpStatus.NOT_FOUND, 'nao_encontrado', 'Centro de custo não encontrado.');
        await auditar(c, {
          tenantId: s.tenantId,
          usuarioId: s.usuarioId,
          acao: 'kolmeya.centro_alterado',
          entidade: 'kolmeya_centro_custo',
          entidadeId: id,
          ip,
          metadados: { centroId: d.centroId, nome: d.nome, ativo: d.ativo },
        });
        return publica((await c.query<LinhaCentro>(`${SELECT} WHERE c.id = $1`, [id])).rows[0]!);
      })
      .catch((e) => this.erro(e));
  }

  async configuracoes(s: SessaoAtual) {
    return this.banco.comTenant(s.tenantId, async (c) => {
      const t = (
        await c.query<{ aprovacao_outra_pessoa: boolean; preco_sms: string }>(
          'SELECT aprovacao_outra_pessoa, preco_sms FROM tenants WHERE id = app_tenant_id()',
        )
      ).rows[0]!;
      return { aprovacaoOutraPessoa: t.aprovacao_outra_pessoa, precoSms: Number(t.preco_sms) };
    });
  }

  async salvarConfiguracoes(s: SessaoAtual, d: ConfiguracoesEmpresa, ip: string | null) {
    await this.banco.comTenant(s.tenantId, async (c) => {
      await c.query(
        'UPDATE tenants SET aprovacao_outra_pessoa = $1, preco_sms = $2 WHERE id = app_tenant_id()',
        [d.aprovacaoOutraPessoa, d.precoSms],
      );
      await auditar(c, {
        tenantId: s.tenantId,
        usuarioId: s.usuarioId,
        acao: 'empresa.configuracoes_alteradas',
        entidade: 'tenant',
        entidadeId: s.tenantId,
        ip,
        metadados: d,
      });
    });
    return this.configuracoes(s);
  }
}

const uuid = new ParseUUIDPipe();

@Controller('v1')
export class KolmeyaController {
  constructor(@Inject(KolmeyaService) private readonly k: KolmeyaService) {}

  @Get('kolmeya/centros-custo')
  @Requer('ver')
  listar(@Sessao() s: SessaoAtual) {
    return this.k.listar(s);
  }

  @Post('kolmeya/centros-custo')
  @Requer('marcas')
  @HttpCode(201)
  criar(
    @Sessao() s: SessaoAtual,
    @Body(new ValidacaoZod(CentroCustoEntrada)) d: z.output<typeof CentroCustoEntrada>,
    @Ip() ip: string | null,
  ) {
    return this.k.criar(s, d, ip);
  }

  @Put('kolmeya/centros-custo/:id')
  @Requer('marcas')
  atualizar(
    @Sessao() s: SessaoAtual,
    @Param('id', uuid) id: string,
    @Body(new ValidacaoZod(CentroCustoEntrada)) d: z.output<typeof CentroCustoEntrada>,
    @Ip() ip: string | null,
  ) {
    return this.k.atualizar(s, id, d, ip);
  }

  @Get('configuracoes/empresa')
  @Requer('ver')
  configuracoes(@Sessao() s: SessaoAtual) {
    return this.k.configuracoes(s);
  }

  @Put('configuracoes/empresa')
  @Requer('usuarios')
  salvar(
    @Sessao() s: SessaoAtual,
    @Body(new ValidacaoZod(ConfiguracoesEmpresa)) d: ConfiguracoesEmpresa,
    @Ip() ip: string | null,
  ) {
    return this.k.salvarConfiguracoes(s, d, ip);
  }
}
