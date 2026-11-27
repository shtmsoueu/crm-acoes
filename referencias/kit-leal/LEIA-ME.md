# Identidade visual · Painéis de operação Leal Assessoria

Versão 1.0 · novembro/2026. É a mesma identidade do painel "Tempos da Operação", organizada para reaproveitar em outros projetos.

## O que tem aqui

| Pasta / arquivo | Para que serve |
|---|---|
| `guia/identidade-visual.html` | Guia completo e interativo. Abra no navegador, troque o tema (Arc4, BTG Pactual, Carrefour, Serasa, Leal) e o modo claro/escuro. Funciona sem internet. |
| `guia/pdf/identidade-visual-<tema>.pdf` | O mesmo guia em PDF, um por projeto, para imprimir ou mandar a fornecedores. |
| `css/identidade.css` | Folha de estilo pronta: tokens, os 5 temas, modo escuro e todos os componentes (classes `li-…`). |
| `css/fontes.css` | Carrega a Roboto da pasta `fontes/` quando não houver acesso ao Google Fonts. |
| `tokens/tokens.json` | Todos os valores em formato de dados (cores, tipografia, raios, espaços, sombras, movimento, gráficos, medidas de componentes). Serve para Figma, Power BI, Excel ou outro código. |
| `fontes/` | Roboto Light, Regular, Medium e Bold (.ttf) com a licença. |
| `logos/` | Logos dos contratantes (SVG) e da Leal (PNG). |
| `exemplo/painel-base.html` | Página inicial pronta para começar um painel novo. |

## Começar um projeto novo

1. Copie a pasta inteira para o projeto.
2. Parta de `exemplo/painel-base.html`.
3. No `<body>`, troque `data-tema="..."` pelo projeto: `arc4`, `btg`, `carrefour`, `serasa` ou `leal`.
4. Modo escuro: `data-modo="escuro"`. Sem esse atributo, a página segue o sistema do usuário.
5. Use as classes do guia (`li-btn`, `li-card`, `li-secao`, `li-tabela`...). Cada componente tem suas medidas e estados no guia.

## Contratante novo

Um tema precisa de só cinco cores. Copie um bloco `[data-tema=...]` do `identidade.css` e preencha:

```css
.li[data-tema="novo"]{
  --li-topo-1:#000000;   /* início do degradê do topo */
  --li-topo-2:#000000;   /* fim do degradê (igual ao 1 = topo sólido) */
  --li-primaria:#000000; /* botões, abas, dados */
  --li-acento:#000000;   /* detalhes sobre o topo */
  --li-secundaria:#000000;
}
```

Hover, fundo suave, texto colorido e as versões do modo escuro saem automaticamente da primária. Confira o contraste da primária com o branco (mínimo 4,5:1 para texto em botão).

## Regras que não mudam

- **Fonte:** Roboto, sem itálico. Título principal em Light + Bold, seções em Medium.
- **Cantos:** só 4 · 8 · 16 · 24 · 48 px. Squircle de referência: raio = 16,8% do lado.
- **Degradê do topo:** 120°.
- **Logo:** sempre sobre placa branca com raio 16.
- **Cor de alerta:** âmbar para o que a gestão pode tratar. Vermelho nunca aponta pessoas.
- **Água/banheiro e pausas situacionais:** nunca aparecem como problema, nota ou comparação.
- **Contratantes lado a lado:** use a paleta categórica, porque três marcas são azuis.

## Direitos de uso

- **Roboto:** licença Apache 2.0 (`fontes/LICENSE-Roboto.txt`). Uso livre, inclusive comercial.
- **Logos e cores dos contratantes:** são marcas registradas da Arc4, do BTG Pactual, do Carrefour e da Serasa. Use só em materiais feitos para o próprio contratante.
- **Base visual (squircle, CTA com seta, escala de raios):** adaptada das regras do brandbook enviado em novembro/2026, aplicada sobre as cores oficiais de cada contratante.
