import { describe, expect, it } from 'vitest';
import type { PendenciaAcao } from '@crm/contracts';
import { destinoDaPendencia, destinosUnicos, emLinguagemSimples, exigidosPelosTextos, problemaDoLink } from './preparo';

const KIT = '11111111-1111-4111-8111-111111111111';
const p = (onde: PendenciaAcao['onde'], etapa: PendenciaAcao['etapa'] = 'exportacao'): PendenciaAcao => ({
  mensagem: `pendência ${onde}`,
  onde,
  etapa,
});

describe('o que barra a ação', () => {
  it('cada pendência leva ao passo certo ou à tela que resolve', () => {
    expect(destinoDaPendencia(p('publico'), KIT)).toMatchObject({ tipo: 'passo', passo: 0 });
    expect(destinoDaPendencia(p('mensagem'), KIT)).toMatchObject({ tipo: 'passo', passo: 1 });
    expect(destinoDaPendencia(p('disparo'), KIT)).toMatchObject({ tipo: 'passo', passo: 2 });
    expect(destinoDaPendencia(p('marca'), KIT)).toEqual({
      tipo: 'link',
      href: `/marcas/${KIT}`,
      rotulo: 'Abrir a marca do credor',
    });
    expect(destinoDaPendencia(p('kolmeya'), KIT)).toMatchObject({ href: '/configuracoes/kolmeya' });
    expect(destinoDaPendencia(p('acao'), KIT)).toBeNull();
  });

  it('botões sem repetição, na ordem do assistente', () => {
    const d = destinosUnicos([p('kolmeya'), p('disparo'), p('mensagem'), p('disparo'), p('acao')], KIT);
    expect(d.map((x) => x.rotulo)).toEqual([
      'Voltar para Mensagem',
      'Voltar para Disparo',
      'Abrir Configurações › Kolmeya',
    ]);
  });

  it('sem jargão: snapshot vira retrato e marcador vira palavra', () => {
    expect(emLinguagemSimples('Gere o snapshot do público antes.')).toBe('Gere o retrato do público antes.');
    expect(emLinguagemSimples('O texto usa {whatsapp}, mas o credor não tem WhatsApp.')).toBe(
      'O texto usa o WhatsApp do credor, mas o credor não tem WhatsApp.',
    );
    expect(emLinguagemSimples('O texto usa {valor_divida}.')).toBe('O texto usa valor divida.');
  });
});

describe('variáveis do texto viram campos obrigatórios no passo 3 (item 10)', () => {
  it('{data_limite} e o apelido {data} exigem a data limite', () => {
    expect(exigidosPelosTextos(['Pague até {data_limite}'])).toEqual({ dataLimite: true, link: false });
    expect(exigidosPelosTextos(['Pague até {data}'])).toEqual({ dataLimite: true, link: false });
  });

  it('{link} em qualquer uma das variações exige o link', () => {
    expect(exigidosPelosTextos(['Oi {primeiro_nome}', 'Acesse {link}'])).toEqual({ dataLimite: false, link: true });
  });

  it('variável que não vem da ação não exige nada', () => {
    expect(exigidosPelosTextos(['{primeiro_nome}, chame no {whatsapp}'])).toEqual({ dataLimite: false, link: false });
    expect(exigidosPelosTextos([])).toEqual({ dataLimite: false, link: false });
  });
});

describe('link validado no passo 3 (Etapa 1, item 3)', () => {
  const dominios = ['pagar.lojaficticia.com.br'];

  it('link do domínio oficial (ou vazio) não tem problema', () => {
    expect(problemaDoLink('https://pagar.lojaficticia.com.br/x', 'Loja', dominios)).toBeNull();
    expect(problemaDoLink(null, 'Loja', dominios)).toBeNull();
  });

  it('fora do domínio, diz quais valem; sem domínio cadastrado, manda cadastrar', () => {
    expect(problemaDoLink('https://golpe.exemplo.net', 'Loja', dominios)).toBe(
      'Este link não é de um domínio oficial de Loja. Use um endereço de: pagar.lojaficticia.com.br.',
    );
    expect(problemaDoLink('https://golpe.exemplo.net', 'Loja', [])).toBe(
      'Loja não tem domínio oficial cadastrado: cadastre na marca antes de usar um link.',
    );
  });
});
