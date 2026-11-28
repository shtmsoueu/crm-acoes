# 10 — ROD · Registro de Decisões da Identidade Visual

> Versão 1.0 · 27/11/2026 · Status: **proposta para aprovação**
> Escopo: consolidar a identidade visual e as regras funcionais derivadas do material já produzido, para uso no CRM de Ações (shell do SaaS, painéis, templates de e-mail, imagens e SMS).
> Método: inventário → comparação → 3 rodadas de validação → decisões finais. Cada decisão tem ID (`DV-xx` visual, `DF-xx` funcional, `DC-xx` conceitual, `DT-xx` técnica) e é citada nas etapas 00–09.

---

## 1. Inventário do material analisado

| ID | Material | Natureza | Público | Data | O que define |
|---|---|---|---|---|---|
| **M1** | `leal-identidade-visual.zip` (CSS, tokens.json, guia HTML, 5 PDFs, logos, Roboto) | **Kit técnico** de painéis | Interno (gestão) | nov/2026 v1.0 | Motor de temas (5 cores por contratante), componentes `li-*`, squircle, escala de raios, modo escuro, paleta categórica |
| **M2** | `Identidades_Visuais_Projeto.pdf` (7 p.) | **Fichas de marca dos credores** | Peças para o cliente (Feirão + régua) | 27/11/2026 | Cores oficiais, fontes, logos, canais, regras verbais "usar/evitar", fotografia (Serasa, ARC4, BTG, Carrefour CSF, Atacadão) |
| **M3** | `Brandbook_Comunicacao_Cobranca.pdf` (17 p.) | **Sistema visual e verbal da operação** | Cliente + time + gestão | v1.0 | Princípios, fases da régua, estados, canais, componentes, voz e tom, anatomia SMS/e-mail, 35 formatos, checklist |
| **M4** | `brand-book-identidades-visuais.pdf` (15 p.) | **Identidades aplicadas a dados** | Interno (Daily, painéis, deck, SaaS) | nov/2026 | Serasa/Carrefour (Roboto) e ARC4 (Manrope), contraste medido, escala tipográfica, componentes de KPI/funil/sidebar |

**Leitura de conjunto:** os quatro materiais não concorrem entre si, mas também não encaixam por acaso. Cada um resolve uma **camada diferente** do problema (componentes, marca do credor, gramática da cobrança, visualização de dados). Os conflitos aparecem onde duas camadas definem a mesma coisa com valores diferentes.

---

## 2. Linha do tempo do processo criativo (reconstruída)

| Etapa | Material | Decisão-chave tomada na época | O que evoluiu depois |
|---|---|---|---|
| 1. Identidade por painel | M4 (Serasa, Carrefour) | "Uma identidade por credor, sem logo, só cor e fonte" + título em dois pesos | Mantido. Virou base dos painéis |
| 2. Versão SaaS | M4 (ARC4 · Clean) | Primeira tradução para interface (sidebar, estados, skeleton) com Manrope | Fonte diferente das demais: **fragmentação** |
| 3. Kit reutilizável | M1 | Unificar painéis em **um CSS com temas** trocáveis por atributo; Roboto; squircle; modo escuro | Resolve a escala técnica, mas herda cores aproximadas de algumas marcas |
| 4. Gramática da operação | M3 | Separar **cor da operação** (fases, estados, canais) de **cor do credor**; logo só com kit e autorização; tudo com código | A camada mais madura conceitualmente |
| 5. Peças para o cliente | M2 | Pesquisa nas **fontes oficiais** de cada credor (manuais, sites, portais) com data | Fonte de verdade mais recente para as marcas. Diverge de M1 e M4 em vários hex |

**Evolução observável:** o processo foi de *"uma estética por painel"* para *"um sistema com camadas"*. O passo que faltava (e que este ROD fecha) é declarar **qual camada manda em cada decisão**.

---

## 3. Convergências (o que já é consenso em 3 ou 4 materiais)

| # | Convergência | M1 | M2 | M3 | M4 | Decisão |
|---|---|---|---|---|---|---|
| C1 | Espaçamento em **base 4** (4·8·12·16·24·32·48) | ✅ | — | ✅ | ✅ | Mantido sem mudança (DV-06) |
| C2 | **Título em dois pesos** (leve + forte) | ✅ 300+700 | — | — | ✅ 300+700/800 | Mantido (DV-03) |
| C3 | **Algarismos tabulares** e padrão numérico BR | ✅ | — | ✅ | ✅ | Mantido (DV-03) |
| C4 | **Cor nunca é o único sinal** (rótulo/▲▼/texto) | ✅ | — | ✅ | ✅ | Regra obrigatória (DV-10) |
| C5 | Logo do credor **só com autorização** | ✅ (LEIA-ME) | (usa) | ✅ | ✅ (nenhum logo) | Regra de bloqueio (DC-03) |
| C6 | **Sem ameaça**; "até" no desconto; "se já pagou, desconsidere"; aviso antifraude | — | ✅ | ✅ | — | Validador (DF-04) |
| C7 | **Âmbar = atenção tratável**; vermelho não aponta pessoas | ✅ | — | ✅ | ✅ (ARC4) | Mantido (DV-05) |
| C8 | **KPI na primeira dobra**; legenda explica só o cálculo; dado ausente não aparece | ✅ | — | ✅ | ✅ | Regra de painel (DV-11) |
| C9 | Squircle / cantos em escala | ✅ | ✅ (Serasa 16,8%) | — | ✅ | Escala unificada (DV-04) |

---

## 4. Divergências e inconsistências encontradas

### 4.1 Valores de marca conflitantes

| # | Item | M1 (kit) | M2 (fichas oficiais) | M4 (brand book) | Gravidade | Resolução |
|---|---|---|---|---|---|---|
| I1 | **ARC4 primária** | `#10408D` | `#195AB4` | `#195AB4` | 🔴 Alta | `#195AB4` primária; `#10408D` vira hover/escuro (DV-02) |
| I2 | **Carrefour azul principal** | `#0970E6` (primária) / `#002B47` (topo) | `#004E9B` | `#004E9F` | 🔴 Alta | `#004E9B` (M2, com fonte e data). `#0970E6` é o **azul médio** de detalhe, não a primária. `#002B47` não aparece em nenhuma fonte oficial: removido |
| I3 | **Carrefour vermelho** | — | `#DF1116` | `#E3000D` | 🟡 Média | `#DF1116` (M2). Confirmar no kit oficial |
| I4 | **Texto escuro Serasa** | `#000824` | `#1A1A1A` | `#000000` | 🟢 Baixa | Usar a Tinta neutra do produto (`#16202B`) em interface; `#1A1A1A` nas peças Serasa |
| I5 | **Fonte ARC4** | Roboto | BTG Pactual Sans → Inter | Manrope | 🟡 Média | **Inter** (DV-03). Manrope é descontinuada no sistema |
| I6 | **Atacadão** | ausente | ficha completa | ausente | 🟡 Média | Criar Brand Kit a partir de M2 |
| I7 | **Sams Club** | ausente | ausente | ausente | 🟡 Média | Citado em M3 como carteira, sem identidade. Pendência |
| I8 | **BTG Pactual** | tema próprio | carteira própria (Feirão, guia PAN) | ausente | 🔴 Alta (conceitual) | M3 trata BTG como **banco de origem da ARC4** (sem logo). M2 trata como **credor direto** (com logo). Decisão pendente: **Q1** |

### 4.2 Sistemas de base conflitantes

| # | Item | M1 | M3 | M4 | Resolução |
|---|---|---|---|---|---|
| I9 | **Neutros** | quentes (`#faf9f6`, `#e6e2d9`) | frios (`#16202B`, `#F6F7F9`, `#D9DEE4`) | frios (`#F5F7F9`, `#E6EAEE`) | **Frios (M3)**. Ver DV-01 |
| I10 | **Família tipográfica** | Roboto | Inter / Inter Display | Roboto + Manrope | **Inter** no produto. Ver DV-03 |
| I11 | **Raios** | 4·8·16·24·48 | — | 32·24·16 e 16·10·6·999 | **4·8·16·24 + pill**. Ver DV-04 |
| I12 | **Sombras** | 3 níveis em repouso/hover | — | "sem sombras" | **Hierarquia por fundo + borda**. Sombra só em sobreposição. Ver DV-07 |
| I13 | **Gradiente** | 120° no topo | — | Serasa "sem gradiente"; ARC4 135° | **Sem gradiente no shell**; permitido no Brand Kit (peças) se a marca usa |
| I14 | **Estados** | ok `#1a7f4b` · atenção `#b7791f` · crítico `#c0392b` | OK `#1F8F5F` · Atenção `#C98A00` · Barrado `#C43C3C` | ARC4: `#159E5C`/`#0F7A47`, `#B42318` | **Nomes de M3** + **valores com contraste corrigido**. Ver DV-05 |
| I15 | **Cor dos credores em gráfico comparativo** | categórica: ARC4 `#195AB4`, BTG `#c9821a`, Carrefour `#2f8f83`, Serasa `#8a5cc2` | destaque de carteira: Carrefour `#0F6F7A`, Serasa `#2E7D4F`, ARC4 `#3D4DB7` | — | **M3**. A paleta de M1 colide com as fases (BTG ≈ Preventivo, Serasa ≈ Pós-quebra). Ver DV-09 |

### 4.3 Falhas de acessibilidade no próprio material (medidas)

Contraste WCAG calculado sobre os hex declarados:

| # | Regra no material | Medição | Resultado | Correção |
|---|---|---|---|---|
| A1 | M3: "Sobre Preventivo e Atraso, texto branco em negrito a partir de 9 pt" | Branco/`#D99A00` = **2,45:1**; branco/`#E2702B` = **3,19:1** | ❌ Reprova (mínimo 3:1 só para texto grande; 9 pt não é grande) | Texto **Tinta** sobre Preventivo (6,72:1) e Atraso (5,16:1) |
| A2 | M3: status OK `#1F8F5F` em texto | **4,08:1** | ❌ Reprova AA em texto normal | Texto OK = `#1A7F4B` (5,02:1) |
| A3 | M3: Atenção `#C98A00` em texto | **2,95:1** | ❌ | Fundo `#C98A00` com texto Tinta; texto solto = `#8A5F00` (5,65:1) |
| A4 | M2: ARC4 âmbar `#FFAF25` em "botões" | Branco/âmbar = **1,84:1** | ❌ com texto branco | Âmbar só com texto Navy `#05132A` (10,07:1), como M4 já prevê |
| A5 | M2: Atacadão laranja `#FF6633` em botões | Branco/laranja = **2,92:1** | ❌ | Texto Tinta sobre laranja (5,64:1) ou botão verde `#007A24` (5,51:1) |
| A6 | M1: Leal ouro `#C2A545` | **2,40:1** sobre branco | ⚠️ Só decorativo | Nunca texto. Já é acento em M1 |
| A7 | Serasa `#E80070` com texto branco | **4,50:1** exato | ⚠️ No limite | Botão OK; texto rosa solto usa `#C81869` (5,54:1), como M4 já diz |

> Conclusão: as regras de contraste de M4 estão corretas. As de M3 e M2 têm **5 falhas** que precisam ser corrigidas antes de virar token.

---

## 5. Opções de direção avaliadas

| Opção | Descrição |
|---|---|
| **O1 · Kit Leal (M1) como sistema do produto** | Adotar o CSS/tokens do zip inteiro; o shell muda de cor conforme o credor |
| **O2 · Uma identidade por credor (M4)** | Cada credor tem seu sistema (fonte, raios, cores próprios) |
| **O3 · Gramática da operação (M3) pura** | Brandbook de cobrança como sistema único; credor só no texto |
| **O4 · Sistema em camadas (híbrido)** | **Shell neutro próprio** + **gramática semântica de M3** + **componentes/motor de tema de M1** + **Brand Kits com dados de M2** + **padrões de dados de M4** |

---

## 6. Validação — 3 rodadas

### Rodada 1 · Fidelidade factual (os dados estão certos?)

Pergunta: cada valor tem fonte e é coerente entre materiais?

| Critério | O1 | O2 | O3 | O4 |
|---|---|---|---|---|
| Hex de marca batem com fonte oficial (M2) | ❌ I1, I2 | ⚠️ I2, I3 | ➖ não usa marca | ✅ usa M2 como verdade |
| Contraste aprovado | ⚠️ ouro | ✅ | ❌ A1–A3 | ✅ após correções A1–A7 |
| Cobre todos os credores | ❌ sem Atacadão | ❌ sem BTG/Atacadão | ✅ por texto | ✅ (com pendências I7, I8) |

**Resultado R1:** O1 e O2 caem por usar valores de marca divergentes da fonte oficial. O3 precisa de correção de contraste. **O4 lidera**, condicionada a corrigir A1–A7.
**Ajuste feito na R1:** a primeira escolha de fonte foi **Roboto** (presente em 3 materiais).

### Rodada 2 · Aderência ao projeto (serve ao CRM de Ações?)

Critérios ponderados pelos requisitos das etapas 00–09:

| Critério (peso) | O1 | O2 | O3 | O4 |
|---|---|---|---|---|
| Multi-tenant: outra assessoria consegue usar (×3) | 1 (marca Leal no núcleo) | 2 | 4 | **5** |
| Multi-credor numa mesma tela (×3) | 2 (3 azuis iguais) | 1 (troca de sistema inteiro) | 4 | **5** |
| Gramática de cobrança: fases, canais, códigos (×3) | 1 | 1 | **5** | **5** |
| Fidelidade ao credor nas peças do cliente (×2) | 3 | 4 | 1 | **5** |
| Esforço de implementação e manutenção (×2) | **5** (já existe CSS) | 1 (N sistemas) | 4 | 4 |
| Acessibilidade (×2) | 4 | 4 | 2 | **5** |
| **Total (máx. 75)** | **36** | **30** | **53** | **73** |

**Resultado R2:** O4 vence com folga. O3 é o segundo e é exatamente o **núcleo** do O4. Isso confirma que a gramática de M3 tem que ser a espinha do produto.
**Ajuste feito na R2:** fonte revista de Roboto para **Inter**. Motivos: (1) M3, o documento conceitualmente mais completo, já define Inter; (2) Inter tem variante Display para títulos grandes e algarismos tabulares nativos; (3) substitui a Manrope do ARC4 e a alternativa da BTG Pactual Sans com uma família só; (4) as próprias amostras de M4 foram renderizadas em Inter. Roboto não sai do sistema: continua como fonte de marca nas **peças da Serasa** (DV-03).

### Rodada 3 · Teste de estresse (o que quebra a direção escolhida?)

Cenários simulados contra O4:

| # | Cenário | O que aconteceu | Ajuste na decisão |
|---|---|---|---|
| E1 | Analista alterna entre Serasa, Carrefour e ARC4 na mesma sessão, com o **shell recolorindo** pelo credor (motor de M1) | Botão primário rosa (Serasa) fica a um passo do vermelho de "Último aviso". Vermelho Carrefour colide com "Barrado". A cor de ação muda de lugar a cada tela: **carga cognitiva alta** | **Revisada:** a cor do credor **sai dos controles**. O shell tem cor de ação fixa; o credor aparece só como faixa de contexto, chip e prévia das peças (DV-08) |
| E2 | Botão primário em Tinta `#16202B` × fase Quebra `#2A2F36` | São quase iguais | Aceito com regra: fase sempre em **selo com rótulo**, nunca em botão; Quebra é fase **interna** (M3) e não aparece em peças |
| E3 | Comparativo Carrefour × ARC4 × BTG num gráfico | Três azuis indistinguíveis | Paleta de **carteira** (M3) em comparativos; nunca misturar cor de carteira e cor de fase no mesmo visual (DV-09) |
| E4 | Nova assessoria (não Leal) assina o produto | Com O1 o produto nasceria com o ouro e a marca da Leal | Marca da assessoria vira **Brand Kit de Tenant**, separado do Brand Kit do Credor (DC-02) |
| E5 | E-mail aberto no Outlook desktop | Fontes web (Inter, Ubuntu, BTG Sans) não carregam; gradiente e squircle não renderizam | Peças de e-mail: **fallback Arial/Helvetica** fixo, raio via imagem ou VML opcional, sem dependência de gradiente (DT-04) |
| E6 | SMS de Serasa com "oficial" e acento | Viraria UCS-2 (70 caracteres) | SMS **sem acento obrigatório** (M3), validado no pior caso (DF-01) |
| E7 | Credor sem kit (Sams Club) ou BTG em dúvida | Peça sairia com logo não autorizado | Brand Kit com status `pendente` → peça sai **sem logo, só com o nome por escrito** (regra de M3 para bancos de origem) (DC-03) |
| E8 | Modo escuro | M3 e M4 não preveem; fases têm contraste calculado só no claro | **MVP só em claro**; modo escuro na V1 com a derivação de M1 e recálculo das fases (DT-03) |
| E9 | Campanha Black Friday termina | Selo e "até 99%" continuariam nas peças | Ofertas e selos de campanha são **dados com validade**, não token visual (DF-03) |

**Resultado R3:** O4 se mantém, com **duas mudanças estruturais** (E1 e E4) e cinco regras novas. A direção final é a O4 revisada.

---

## 7. Direção final: arquitetura de identidade em 4 camadas

```
┌─────────────────────────────────────────────────────────────────────┐
│ CAMADA 4 · CREDOR (Brand Kit do credor — fonte: M2)                 │
│ Logo*, cores oficiais, fonte da marca, regras verbais, fotografia   │
│ Aparece em: peças do cliente (e-mail, imagem), prévias, chip/faixa  │
│ * só com autorização válida                                         │
├─────────────────────────────────────────────────────────────────────┤
│ CAMADA 3 · ASSESSORIA (Brand Kit do tenant)                         │
│ Logo e assinatura "Parceira oficial", canais próprios               │
│ Aparece em: topo ou rodapé das peças (regra por credor), login      │
├─────────────────────────────────────────────────────────────────────┤
│ CAMADA 2 · GRAMÁTICA DA COBRANÇA (fonte: M3, com contraste corrigido)│
│ Fases da régua, estados de validação, canais, códigos, voz e tom    │
│ Igual para todos os tenants e credores. Nunca customizável          │
├─────────────────────────────────────────────────────────────────────┤
│ CAMADA 1 · SHELL DO PRODUTO (fonte: M1 componentes + M3 neutros)    │
│ Neutros frios, Inter, raios 4·8·16·24, cor de ação fixa, foco,      │
│ componentes li-* renomeados, padrões de dados de M4                 │
└─────────────────────────────────────────────────────────────────────┘
```

**Princípio que resolve todos os conflitos:** *quanto mais perto do cliente final, mais manda o credor; quanto mais perto da operação, mais manda a gramática; a interface em si é neutra.*

---

## 8. Registro de decisões

### 8.1 Decisões visuais (DV)

| ID | Decisão | Fonte | Alternativa descartada | Justificativa |
|---|---|---|---|---|
| **DV-01** | Neutros frios: Tinta `#16202B`, Apoio `#5B6673`, Linha `#D9DEE4`, Fundo `#F6F7F9`, Branco `#FFFFFF`; Cinza 20 `#EFF2F5` para cabeçalho de tabela | M3 + M4 | Neutros quentes de M1 | 2 de 3 sistemas; casam com credores majoritariamente azuis; tom mais "fintech/SaaS" |
| **DV-02** | Valores de marca = **M2** (fichas com fonte e data). ARC4 `#195AB4`; Carrefour `#004E9B`; Serasa `#E80070`/`#C81869`; Atacadão `#008A28`/`#007A24`; BTG `#195AB4` sobre `#05132A` | M2 | Valores de M1/M4 | Única fonte com origem declarada e a mais recente (27/11/2026). Status: "a confirmar com kit oficial" |
| **DV-03** | **Inter** (texto) + **Inter Display** (títulos ≥ 24 px) no produto. Título em dois pesos: 300 + 700. Tabular nums sempre. Fallback: Segoe UI → Arial. Fonte da marca só nas peças (Roboto Serasa; Ubuntu Carrefour/Atacadão; Inter no lugar da BTG Pactual Sans) | M3 + C2 | Roboto (R1), Manrope | Ver Rodada 2 |
| **DV-04** | Raios: **4** (marcador) · **8** (controles) · **16** (cards) · **24** (seções, modal) · **999** (pill/selo). 32+ só decorativo | M1 + M4 | 10, 6, 32, 40 px | Escala em múltiplos de 8 e compatível com M1 sem retrabalho |
| **DV-05** | Estados (nomes de M3, valores acessíveis): **OK** fundo `#1F8F5F` / texto `#1A7F4B` · **Atenção** fundo `#C98A00` / texto `#8A5F00` · **Barrado** `#C43C3C` | M3 + medição | Três conjuntos diferentes | Mesmos nomes do validador de SMS; contraste corrigido (A2, A3) |
| **DV-06** | Espaçamento base 4: 4·8·12·16·24·32·48·64. Card 16–24, entre cards 16, entre seções 32 | C1 | — | Consenso |
| **DV-07** | Hierarquia **por fundo + borda de 1 px**. Sombra só em modal/popover/menu | M4 | Sombras em repouso (M1) | Interface densa de dados; menos ruído; mais robusto em modo escuro |
| **DV-08** | **Cor de ação fixa do produto** = Tinta `#16202B` (botão primário), foco com anel de 3 px. A cor do credor **nunca** pinta botões, abas ou links do shell; aparece como faixa de contexto de 4 px, chip do credor e nas prévias | R3 · E1 | Shell recolorido por credor (M1) | Evita colisão com fases/estados e mantém a ação sempre no mesmo lugar |
| **DV-09** | Cores de **fase** (M3) com texto corrigido: Antecipação `#2F6FDE` (branco) · Preventivo `#D99A00` (**Tinta**) · Atraso `#E2702B` (**Tinta**) · Último aviso `#D23C3C` (branco) · Quebra `#2A2F36` (branco) · Pós-quebra `#7A4FD0` (branco). Comparativo de **carteiras**: Carrefour `#0F6F7A`, Serasa `#2E7D4F`, ARC4 `#3D4DB7`. **Uma codificação de cor por visual** | M3 + A1 + E3 | Paleta categórica de M1 | Paleta de M1 colide com as fases |
| **DV-10** | Cor nunca é sinal único: selo de fase com rótulo; variação com ▲▼ e valor | C4 | — | Consenso + WCAG 1.4.1 |
| **DV-11** | Padrão de painel (M4): KPI na 1ª dobra (padrão / destaque suave / destaque forte, no máximo 1 forte por linha), funil em cascata, legenda só de cálculo, dado ausente não aparece, estimativa com selo `ESTIMATIVA` | M4 + C8 | — | Já testado com dados reais (Daily, Painel G1) |
| **DV-12** | Squircle (raio 16,8%) **só no ícone do produto**; CTA com seta "→" no botão primário, que segue `raio-sm` (8 px) como nos tokens (`botao-primario.raio`). Ambos mantidos **como assinatura visual do produto** | M1 | Squircle no botão primário | Elemento proprietário do sistema, não de nenhum credor; botão alinhado à escala de raios (DV-04) e aos tokens |

### 8.2 Decisões conceituais (DC)

| ID | Decisão | Justificativa |
|---|---|---|
| **DC-01** | O produto (CRM de Ações) tem **identidade própria e neutra**, distinta da Leal e dos credores. Nome e logo a definir | O produto pode ser vendido a outras assessorias (E4) |
| **DC-02** | Dois tipos de Brand Kit: **Tenant** (assessoria) e **Credor**. Cada credor define onde a assinatura da assessoria entra (ex.: topo "Parceira oficial"; no BTG, rodapé) | Padrão observado em M2 |
| **DC-03** | Logo do credor só com Brand Kit `autorizado` e vigente. Sem isso: nome por escrito. Bancos de origem da ARC4 **nunca** com logo; GERAL/DESENROLA/não mapeados saem sem nome do banco | M3 + C5 + E7 |
| **DC-04** | A **fase da régua** é atributo obrigatório da Ação (Antecipação, Preventivo, Atraso, Último aviso, Pós-quebra; Quebra é só interna) | M3; dá cor, tom e regras ao fluxo |
| **DC-05** | Voz fixa, tom por fase (tabela de M3) entra no prompt do motor de fraseologia | M3 §08 |
| **DC-06** | Princípios do produto = 5 princípios de M3: clareza, segurança visível, verdade na oferta, cor tem significado, tudo é medido | M3 §01 |

### 8.3 Decisões funcionais (DF)

| ID | Decisão | Etapa |
|---|---|---|
| **DF-01** | SMS: **até 160 caracteres, GSM-7, sem acento/cedilha/emoji e sem `^ { } [ ] ~ \ |`**, medido no pior caso (nome de 12 letras, `R$ 99.999,99`, maior nome de banco). Nome: primeiro nome sem acento, até 12 letras, "Cliente" se vazio | 04 |
| **DF-02** | **Todo texto tem código** (`SMS-PRE-1`, `S01`, `A01`, `C01`, `EML-ULT`…) gravado no mailing e no log (`Cod_Modelo`) | 04, 05, 06 |
| **DF-03** | Ofertas ("até 90%", "até 99%", "a partir de R$ 9,90", "até 30x"), selos de campanha (Black Friday, Feirão, 13º) e **canais oficiais** são **entidades com fonte e validade**, não parte do visual. O validador bloqueia oferta acima da publicada ou vencida | 03, 04 |
| **DF-04** | Regras verbais por credor no Brand Kit (ex.: Serasa "oficial" minúsculo, "prorrogado" e nunca "continua", desconto é das empresas parceiras; BTG sem percentual/prazo e sem "última chance"; ARC4 "até 90%" e sem datas de prazo) | 03, 04 |
| **DF-05** | E-mail: assunto ≤ 50 caracteres com o nome; pré-header que completa o assunto; ordem fixa (saudação → fato → **um** botão → "já pagou?" → canais → segurança); 600 px | 03, 04 |
| **DF-06** | **Rodízio de WhatsApps** em partes iguais no mailing (variável `{whatsapp}` por linha), com conferência da distribuição | 05 |
| **DF-07** | **Janela de disparo por credor** (ex.: ARC4 seg–sex 8h–20h, sáb 8h–14h) | 05 |
| **DF-08** | Campo `banco_origem` com tabela de mapeamento (ARC4) | 02 |
| **DF-09** | Formatos de saída do motor de render: e-mail 600 px; imagem de régua 2000 px PNG @2x; card 1080 × 1350; Power BI 1920 × 1080; A4 | 03 |
| **DF-10** | Estruturas do catálogo de M3 priorizadas no produto: **9 Book de fraseologias, 10 Teste A/B, 11 Template de e-mail, 12 Simulador de SMS, 17 Painel executivo, 19 Ranking de textos, 23 Qualidade do lote, 31 Checklist de disparo, 32 Kit de nova carteira, 35 Guia antifraude** | 04, 05, 06 |

### 8.4 Decisões técnicas (DT)

| ID | Decisão | Justificativa |
|---|---|---|
| **DT-01** | Tokens em **3 níveis**: primitivos (hex) → semânticos (`acao`, `fase.atraso`, `estado.ok.texto`) → componente. Arquivo-fonte único `11-design-tokens.json` exportado para CSS, Tailwind, Figma Variables (coleções: Primitivos, Semânticos, Credor; modos: Claro/Escuro) e tema JSON do Power BI | Uma fonte, vários destinos |
| **DT-02** | Reaproveitar o **CSS de M1**: renomear o prefixo `li-` para o do produto, trocar os neutros (DV-01) e a fonte (DV-03), e remover o tema por credor do shell (DV-08). O motor de tema de M1 continua sendo usado **nas prévias e peças** | M1 tem a maior parte dos componentes prontos |
| **DT-03** | MVP em modo claro; modo escuro na V1 com a derivação de M1 + recálculo de contraste das fases | E8 |
| **DT-04** | E-mail: Arial/Helvetica fixo, CSS inline, sem gradiente obrigatório, logo em PNG @2x com `alt`, versão texto puro | E5 |
| **DT-05** | Teste automatizado de contraste no CI para todos os pares semânticos (falha o build abaixo de 4,5:1 em texto) | A1–A7 não podem voltar |
| **DT-06** | Logos de credor armazenados por Brand Kit com versão; nunca em pasta pública do produto | DC-03 |

---

## 9. Pendências que precisam da sua resposta

| # | Pergunta | Impacto |
|---|---|---|
| **Q1** | O **BTG Pactual** é credor direto (com Brand Kit e logo) ou só banco de origem da ARC4? | I8, DC-03 |
| **Q2** | Existe **kit oficial e autorização** por escrito de Serasa, Carrefour/Atacadão, ARC4 e BTG? | Status dos Brand Kits |
| **Q3** | **Sams Club** entra no MVP? Há material de marca? | I7 |
| **Q4** | Nome e marca do **produto** (DC-01) | Logo, login, landing |
| **Q5** | O material produzido para a Leal pode ser reaproveitado no produto (direitos sobre o que foi criado no contexto da empresa)? | DT-02. Os **componentes e regras** são reaproveitáveis; a marca Leal entra só como um tenant, se for cliente |

---

## 10. Checklist de aplicação (o que muda nas etapas)

- [x] **00** · Camadas de identidade e fase da régua no conceito de Ação
- [x] **03** · Brand Kit de Tenant × Credor, regras verbais, ofertas com validade, formatos de saída
- [x] **04** · SMS sem acento obrigatório, pior caso, código de texto, tom por fase
- [x] **05** · Rodízio de WhatsApps, janela por credor, código no mailing
- [x] **06** · Cores de fase e de carteira nos painéis
- [x] **08** · Tokens em 3 níveis e teste de contraste no CI
- [x] **11** · Tokens consolidados (`11-design-tokens.json`)
