# 04 — Motor de Fraseologia (SMS e E-mail)

## 1. Objetivo

Gerar automaticamente o **assunto** e as **fraseologias** de cada ação **dentro do limite de caracteres** do canal, respeitando o tom de voz do credor, as regras de cobrança e as variáveis do lead, com aprovação humana antes do uso.

## 2. Entradas e saídas

**Entradas:**
- Objetivo da ação (lembrete, oferta de desconto, quitação, parcelamento, reativação de contato)
- Canal (SMS / e-mail)
- Brand Kit (tom de voz, palavras proibidas, assinatura, domínios de link)
- Variáveis disponíveis no segmento (`{primeiro_nome}`, `{valor_proposta}`, `{data_limite}`, `{link}`…)
- Restrições do plano/plataforma (limite de caracteres e de segmentos)

**Saídas:**
- SMS: **3 a 5 variações** de texto, cada uma com contagem de caracteres, codificação e nº de segmentos.
- E-mail: **3 assuntos** + pré-header + textos para os slots do template (título, corpo, CTA).
- Relatório de validação de cada variação (aprovada pelas regras ou com alertas).

## 3. Regras técnicas de SMS (essenciais)

| Codificação | 1 SMS | Concatenado (por segmento) |
|---|---|---|
| GSM-7 | 160 caracteres | 153 caracteres |
| UCS-2 (Unicode) | 70 caracteres | 67 caracteres |

- Basta **um** caractere fora do alfabeto GSM-7 (ex.: `ã`, `õ`, `á`, `í`, `ó`, `ú`, `ê`, `â`, emojis, aspas "curvas") para a mensagem inteira virar UCS-2, e o limite cai de 160 para 70.
- Alguns caracteres GSM-7 contam em dobro (extensão): `€ [ ] { } \ ~ ^ |`.
- **Consequência para o português:** o motor precisa oferecer o modo **"sem acentuação"** (transliteração `ã→a`, `ç→c` etc.) e mostrar o custo de cada opção: "com acento = 3 segmentos; sem acento = 1 segmento".
- **Variáveis têm tamanho variável.** A contagem tem que usar o **pior caso** (maior `primeiro_nome` e maior valor do segmento) ou um tamanho máximo configurado, nunca o texto com o placeholder.
- Confirme na plataforma de disparo se ela cobra por segmento e se aceita concatenação.

## 4. Regras de conteúdo (validador)

O validador roda **depois** da geração e é **determinístico** (código, não IA):

- [ ] Dentro do limite de caracteres/segmentos configurado (pior caso).
- [ ] Contém identificação do remetente (assessoria/credor).
- [ ] Link apenas de domínios permitidos no Brand Kit.
- [ ] Sem palavras proibidas do credor e da operação.
- [ ] Sem linguagem de ameaça, constrangimento ou exposição. Lista de termos e padrões de risco, alinhada ao **CDC (arts. 42 e 71)**, sem referência a "nome sujo", "processo" ou "polícia" quando isso não corresponder à realidade.
- [ ] Sem dado sensível no texto (CPF completo, valor detalhado em SMS quando o credor proíbe).
- [ ] Todas as variáveis usadas existem no segmento.
- [ ] Instrução de opt-out quando aplicável (ex.: "Responda SAIR").

## 5. Geração com IA: arquitetura

```
Prompt do sistema (regras fixas) + Brand Kit (tom/regras) + objetivo + variáveis + limites
        → LLM gera N variações em JSON estruturado
        → Validador determinístico (seção 4) filtra/marca
        → Se < 3 aprovadas, regenera com feedback dos erros (máx. 2 tentativas)
        → Humano escolhe, edita e APROVA
```

- **Saída sempre em JSON** com schema (texto, variáveis usadas, intenção), nunca texto livre.
- **A contagem de caracteres é feita por código**, nunca confiada à IA.
- **Biblioteca de fraseologias aprovadas:** toda fraseologia aprovada fica salva por credor e objetivo. Ela vira exemplo (few-shot) nas próximas gerações e pode ser reaproveitada sem custo de IA.
- **Teste A/B:** a ação pode dividir o público entre 2 ou 3 variações. O resultado (etapa 06) mostra qual converteu mais.

## 6. Exemplo de saída (SMS, marca fictícia)

```json
{
  "variacoes": [
    {
      "texto": "{primeiro_nome}, a Loja Exemplo tem uma condicao especial para regularizar seu cartao. Acesse {link} ate {data_limite}. Assessoria XYZ. SAIR p/ cancelar",
      "codificacao": "GSM-7",
      "caracteres_pior_caso": 158,
      "segmentos": 1,
      "validacao": "aprovada"
    }
  ]
}
```

## 7. Telas
1. Painel de geração: objetivo, canal, toggle de acentuação e limite de segmentos.
2. Cards de variação com contador ao vivo (caracteres, codificação, segmentos e custo estimado).
3. Prévia em "celular" (SMS) e em template (e-mail).
4. Fluxo de aprovação: enviar para o aprovador → aprovar/reprovar com comentário.
5. Biblioteca de fraseologias aprovadas (busca por credor e objetivo).

## 8. Critérios de aceite
- [ ] O contador de caracteres bate com o da plataforma de disparo (testado com 20 casos, com e sem acento e com caracteres de extensão).
- [ ] Nenhuma fraseologia reprovada pelo validador pode ser aprovada sem justificativa registrada.
- [ ] Toda fraseologia usada numa ação fica vinculada a ela, com versão e aprovador.

## 8.1 Atualização pós-ROD (substitui o que conflitar acima)

- **SMS sem acento é obrigatório**, não opcional (DF-01): GSM-7, até 160 caracteres, sem acento, cedilha, emoji ou `^ { } [ ] ~ \ |`. O toggle de acentuação sai da tela de SMS; a transliteração é automática.
- **Pior caso padrão:** primeiro nome sem acento com até 12 letras ("Cliente" se vazio), `R$ 99.999,99`, maior nome de banco de origem.
- **Anatomia do SMS:** remetente (credor primeiro, quando autorizado) → nome → objeto (parcela, valor, CPF final) → momento (dd/mm ou "hoje") → **um verbo de ação** → canal (link curto oficial e, se couber, WhatsApp/0800).
- **Código obrigatório por texto** (DF-02): `SMS-PRE-1`, `S01`, `A01`, `C01`, `EML-ULT`… O código vai para o mailing e para o log, e alimenta o ranking de textos e o A/B.
- **Tom por fase** (DC-05) entra no prompt: Antecipação = lembrete gentil; Preventivo = prático; Atraso = acolhedor; Último aviso = claro e firme, com o prazo real; Pós-quebra = recomeço.
- **Palavras proibidas globais:** "urgente" (fora do último aviso), "processo", "ação judicial" sem base, "nome sujo", "grátis" sem ser. Mais as **regras verbais de cada credor** (DF-04).
- **Ofertas:** o validador compara o texto com as ofertas vigentes do credor (DF-03). Desconto acima do publicado ou vencido = barrado. Sempre "até" no desconto e "a partir de" no mínimo.
- **E-mail:** assunto ≤ 50 caracteres com o nome; pré-header que completa o assunto; ordem fixa e **um** botão (DF-05).
- **Status do validador** com os mesmos nomes da gramática: `OK`, `ACIMA DO LIMITE`, `CARACTERE INVÁLIDO`, `MARCADOR SOBRANDO`, `OFERTA INVÁLIDA`.

## 9. Prompt de construção

```
Atue como engenheiro de software sênior especializado em NLP aplicado e comunicação de cobrança.
Construa o módulo "Motor de Fraseologia" do CRM de Ações, conforme a especificação abaixo [cole este .md].

Implemente:
1. Biblioteca de contagem SMS: detecção GSM-7 vs UCS-2, caracteres de extensão, segmentação 160/153 e 70/67,
   transliteração opcional PT-BR, cálculo com pior caso das variáveis.
2. Validador determinístico de conteúdo com regras configuráveis por tenant e por Brand Kit.
3. Serviço de geração via LLM com saída JSON validada por schema, loop de regeneração com feedback
   (máx. 2 tentativas) e registro de custo/uso em usage_events.
4. Fluxo de aprovação com estados: rascunho → em_revisao → aprovada | reprovada.
5. Biblioteca de fraseologias aprovadas reutilizáveis como exemplos.

Inclua uma suíte de testes de contagem com casos-limite. A IA nunca é a fonte da contagem de caracteres.
```
