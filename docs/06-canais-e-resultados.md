# 06 — Canais (SMS, E-mail e Futuros) e Painel de Resultados da Ação

## 1. Objetivo

Padronizar como cada canal funciona dentro da Ação e preparar a arquitetura para receber novos canais sem reescrever o sistema. Fechar o ciclo com indicadores de resultado.

## 2. Arquitetura de canais (plugável)

Cada canal implementa o mesmo contrato:

```ts
interface Channel {
  code: 'sms' | 'email' | 'whatsapp' | 'rcs' | 'voice' | 'push';
  contactField: string;                 // telefones[] ou emails[]
  constraints(): ChannelConstraints;   // limites de caracteres, peso, horário
  validateMessage(msg): ValidationResult;
  render(template, lead): RenderedMessage;
  exportProfiles(): ExportProfile[];
  parseReturn(file): DeliveryEvent[];
}
```

Adicionar um canal novo = implementar esse contrato. Ação, aprovação, auditoria e resultados não mudam.

## 3. Canais por fase

| Canal | Fase | Observações |
|---|---|---|
| **SMS** | MVP | Fraseologia + mailing exportado. Disparo pela plataforma parceira |
| **E-mail** | MVP | Assunto + template HTML + mailing. Decisão: só exportar **ou** disparar via provedor (SES, SendGrid etc.). Disparo próprio exige SPF, DKIM, DMARC e aquecimento de domínio |
| **WhatsApp** | V2 | API oficial (WhatsApp Business Platform). Templates precisam de aprovação prévia da Meta, e as categorias e custos variam. Confirmar as regras vigentes na documentação oficial |
| **RCS** | V2/V3 | Mensagem rica com marca verificada. Avaliar a disponibilidade nas operadoras |
| **URA / voz** | V3 | Roteiro de fraseologia falada (TTS) + mailing para discador |
| **Carta / boleto** | Avaliar | Template PDF com a mesma engine do módulo 03 |

## 4. Painel de resultados da Ação

Estrutura do dashboard (perguntas que cada bloco responde):

1. **O que aconteceu?** KPIs no topo: público inicial → higienizado → enviado → entregue → clique/resposta → acordo.
2. **Qual a magnitude?** Taxa de entrega, CTR, conversão em acordo, valor negociado e custo por acordo.
3. **Como evoluiu?** Linha temporal de cliques e acordos nas 72 h após o disparo.
4. **Onde estão os problemas?** Funil de descarte por motivo, operadora com baixa entrega e faixa de atraso com baixa conversão.
5. **Qual decisão tomar?** Comparativo A/B entre fraseologias, com indicação de vencedora **só quando houver volume estatisticamente suficiente**.

Visão consolidada: ranking de ações por credor/período e "fraseologias campeãs" por objetivo.

## 4.1 Atualização pós-ROD

- **Cores nos painéis** (DV-09): fase da régua com as 6 cores de fase; comparativo entre credores com as cores de **carteira** (Carrefour `#0F6F7A`, Serasa `#2E7D4F`, ARC4 `#3D4DB7`), porque três marcas são azuis. **Uma codificação de cor por visual.**
- **Chip de canal:** fundo suave por canal (SMS `#EEF1F5`, E-mail `#E8F0FB`, WhatsApp `#E6F5EC`, Ligação `#F3ECFB`); a cor forte continua sendo a da fase.
- **Padrão de painel** (DV-11): KPI na primeira dobra (no máximo um destaque forte por linha), funil em cascata, legenda só de cálculo, dado ausente não aparece, estimativa com selo `ESTIMATIVA`.
- **Estruturas prioritárias:** Painel executivo da régua, Conversão por fase, Ranking de textos (por `Cod_Modelo`), Teste A/B, Mapa de calor por horário, Comparativo de carteiras.

## 5. Critérios de aceite
- [ ] Um canal novo pode ser adicionado sem alterar o código dos módulos de Ação e Aprovação.
- [ ] O funil do painel bate com o manifesto e com o retorno importado.
- [ ] O comparativo A/B mostra intervalo de confiança e não declara vencedor com amostra insuficiente.

## 6. Prompt de construção

```
Atue como arquiteto de software e especialista em BI. Construa a camada de canais plugáveis
e o painel de resultados do CRM de Ações, conforme a especificação abaixo [cole este .md].

Implemente:
1. Contrato Channel e as implementações SMS e Email reutilizando os módulos 03, 04 e 05.
2. Modelo de eventos de entrega (delivery_events) normalizado entre canais.
3. Painel da ação com: KPIs em funil, série temporal, descartes por motivo e comparativo A/B
   com intervalo de confiança (teste de proporções).
4. Visão consolidada por credor e período.

Hierarquia visual: KPIs na primeira dobra, gráficos que respondem a uma pergunta cada, estados de vazio
e carregamento. Documente as fórmulas de cada indicador.
```
