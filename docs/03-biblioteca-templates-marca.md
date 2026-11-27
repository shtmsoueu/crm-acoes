# 03 — Biblioteca de Marcas (Brand Kits) e Motor de Templates Visuais

## 1. Objetivo

Permitir que cada ação de e-mail (e, no futuro, de outros canais visuais) seja gerada **automaticamente com a identidade do credor** (ex.: Carrefour, Serasa, BTG Pactual), com fidelidade de marca, aparência profissional e compatibilidade com os clientes de e-mail.

## 2. Ponto crítico: uso de marca de terceiros

Comunicação de cobrança com a marca do credor só é legítima quando a operação **é contratada por esse credor** e está **autorizada** a usar a marca. Por isso:

- Cada Brand Kit tem um campo obrigatório de **base de autorização** (contrato/aditivo, data, responsável) e de **validade**.
- Um Brand Kit vencido ou sem autorização **bloqueia** a exportação de ações com aquela marca.
- O sistema **não raspa nem baixa automaticamente** logos da internet para uso direto. A importação a partir de uma referência (URL do site oficial, manual de marca em PDF) é **assistida**: o sistema sugere as cores e a tipografia encontradas, e um Admin **confirma** e faz o upload do arquivo oficial recebido do credor.
- Toda mensagem traz a identificação de quem está cobrando (assessoria, em nome do credor) e usa **links de domínio próprio e verificável**. Isso protege o devedor contra golpe e protege a operação de ser confundida com phishing.

> Isso não é burocracia. Golpes de "boleto falso" usando a marca de bancos e varejistas são muito comuns, e uma mensagem com aparência improvisada ou link genérico perde conversão e pode ser bloqueada pelos provedores de e-mail e pelas operadoras.

## 3. Brand Kit — estrutura

| Campo | Exemplo | Uso |
|---|---|---|
| Nome do credor | "Atacadão" | Seleção na ação |
| Logos | Horizontal, vertical, negativo (SVG/PNG) | Header do template |
| Cores | Primária, secundária, texto, fundo, alerta | Tokens do template |
| Tipografia | Família + fallback web-safe | E-mail usa fallback (Arial/Helvetica) |
| Tom de voz | "Respeitoso, direto, sem jargão" | Insumo para o motor de fraseologia (04) |
| Palavras proibidas | "processo", "SPC" (conforme regra do credor) | Validador de fraseologia |
| Assinatura padrão | "Assessoria X, em nome de Y" | Rodapé obrigatório |
| Domínios/links permitidos | `negocie.exemplo.com.br` | Validação de link |
| Autorização | Contrato nº, vigência, responsável | Bloqueio de exportação |
| Referências | URLs, PDF do manual de marca | Importação assistida |

## 4. Motor de templates

### 4.1 Abordagem recomendada: templates determinísticos com slots
- Os templates são **componentes de layout** (ex.: "Oferta com desconto", "Lembrete de vencimento", "Quitação à vista", "Parcelamento") com **slots**: `{logo}`, `{titulo}`, `{corpo}`, `{destaque_valor}`, `{cta}`, `{rodape}`.
- O Brand Kit injeta **tokens** (cores, logo, tipografia) e a fraseologia (04) preenche os slots de texto.
- Resultado: **e-mail HTML compatível** (tabelas, CSS inline, largura de 600 px, dark mode tratado) + **versão em imagem (PNG)** para prévia ou para canais que exigem imagem.
- Renderização de imagem: HTML → PNG com navegador headless ou motor tipo Satori. É reproduzível e fiel à marca.

### 4.2 Onde entra a IA
- Sugerir **qual layout** usar para o objetivo da ação.
- Sugerir **hierarquia e textos** dos slots (via motor de fraseologia).
- Checar contraste e legibilidade automaticamente.
- **Não** usar IA generativa de imagem para desenhar logo ou peça de marca: ela distorce elementos oficiais.

### 4.3 Requisitos de qualidade do e-mail
- Texto alternativo em todas as imagens. A mensagem precisa ser compreensível com as imagens bloqueadas.
- Contraste mínimo de 4,5:1 (WCAG AA).
- Versão texto puro (multipart) gerada automaticamente.
- Peso total < 100 KB de HTML (evita corte no Gmail).
- Link de descadastro/opt-out e identificação do remetente.
- Prévia em desktop, mobile e dark mode antes de aprovar.

## 5. Telas
1. **Marcas:** lista de Brand Kits com status (ativo, autorização vencendo, bloqueado).
2. **Editor de Brand Kit:** upload, cores (com validação de contraste), tom de voz, regras e autorização.
3. **Importação assistida:** colar URL/PDF → sugestões → confirmação humana.
4. **Galeria de layouts:** prévia de cada layout com a marca aplicada.
5. **Prévia da ação:** desktop/mobile/dark, troca de layout em um clique.

## 6. Critérios de aceite
- [ ] Ação com Brand Kit sem autorização válida não exporta.
- [ ] O mesmo layout com dois Brand Kits diferentes gera saídas visualmente corretas sem ajuste manual.
- [ ] O HTML gerado passa em teste de renderização nos principais clientes (Gmail, Outlook, Apple Mail).
- [ ] Contraste abaixo de AA gera alerta no editor.

## 6.1 Atualização pós-ROD

- **Dois tipos de Brand Kit** (DC-02): **Tenant** (assessoria: logo, assinatura "Parceira oficial", canais próprios) e **Credor**. O Brand Kit do credor define a **posição da assinatura da assessoria** (topo na maioria; rodapé no BTG).
- **Brand Kits iniciais** pré-preenchidos com os valores do `11-design-tokens.json` (coleção `credor`): Serasa, ARC4, BTG (pendente Q1), Carrefour CSF, Cartão Atacadão. Todos com status `a confirmar com kit oficial`.
- **Sem autorização vigente** → a peça sai **sem logo**, com o nome do credor por escrito (DC-03). Bancos de origem da ARC4 nunca têm logo.
- **Novos campos do Brand Kit:** regras verbais "usar/evitar" (DF-04), diretriz de fotografia, regra de logo (ex.: Atacadão sempre sobre fundo claro), raio do bloco dentro da escala 16/24/32.
- **Ofertas, selos de campanha e canais oficiais** são entidades separadas com **fonte e validade** (DF-03). Selo Black Friday vencido não renderiza.
- **Contraste corrigido nas peças:** âmbar ARC4 e laranja Atacadão só com texto escuro (A4, A5).
- **Formatos de saída** (DF-09): e-mail 600 px · imagem de régua 2000 px PNG @2x · card 1080 × 1350 · A4.
- **Elementos fixos de toda peça para o cliente:** "Se você já pagou, desconsidere", "Nunca informe senhas ou códigos", canais oficiais e aviso antifraude do próprio credor (sem paráfrase).
- **E-mail:** Arial/Helvetica fixo; a fonte da marca entra só em imagem (DT-04).

## 7. Prompt de construção

```
Atue como especialista em UI/UX, design systems e engenharia frontend. Construa o módulo
"Brand Kits e Templates" do CRM de Ações, conforme a especificação abaixo [cole este .md].

Implemente:
1. CRUD de Brand Kit com tokens de design (cores, logos, tipografia, tom de voz, regras, autorização).
2. Validação de contraste WCAG entre pares de cores do kit.
3. Biblioteca de 4 layouts de e-mail de cobrança (oferta, lembrete, quitação, parcelamento) em HTML
   compatível com clientes de e-mail (tabelas, CSS inline, 600px, dark mode), com slots tipados.
4. Renderizador: (layout + brand kit + textos) → HTML final + texto puro + PNG de prévia.
5. Importação assistida: extrair cores dominantes e fontes declaradas de uma URL/PDF fornecido,
   apresentando como SUGESTÃO para confirmação humana. Nunca publicar automaticamente.
6. Regra de bloqueio de exportação quando a autorização do Brand Kit estiver ausente ou vencida.

Use marcas fictícias nos exemplos e testes. Documente os tokens como se fossem variáveis do Figma
(coleções e modos), para facilitar o handoff design ↔ código.
```
