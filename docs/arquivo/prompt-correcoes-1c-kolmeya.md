# Prompt em vigor: Correções 1c + Kolmeya (arquivo)

Leia docs/12-integracao-kolmeya.md (seções 3 a 6). Trabalhe na feat/fase-1c, com testes, sem merge.
REGRA: nenhuma integração com o Kolmeya (sem API, token, webhook ou chamada de rede). O CRM só
GERA arquivos no formato exigido pelo Kolmeya + ficha de disparo, e IMPORTA o retorno baixado à mão.
Foco só em SMS. E-mail fica fora deste ciclo.

## PARTE 1 — Correções do teste no navegador

### P0
1. O link da ação e qualquer URL mesclada ({link}) precisam estar nos domínios oficiais do Brand Kit
   do credor. Sem domínio cadastrado, bloquear. Validar ao salvar a ação, na qualidade (linha barrada
   com o motivo "link fora do domínio oficial") e na exportação.
2. Download do arquivo: vale 15 min, uso único, só para usuário logado. Registrar quem baixou, IP e
   horário na auditoria. Link usado ou vencido = 403.
3. Quem criou ou editou a versão do texto não pode aprová-la (configurável por tenant, ligado por padrão).
4. Janela de disparo: exigir a janela do credor e limitar sempre a 08:00–20:00 (regra do Kolmeya).
   Sem janela = bloquear a exportação.

### P1
5. Retorno: aceitar o relatório "Disparos" do Kolmeya (Latin-1, quebra LF, coluna "produto" repetida,
   data dd/mm/aaaa hh:mm, status em texto: entregue / não entregue / rejeitado no broker / enviado /
   expirada / tentando enviar) e o CSV genérico (status PT/EN, maiúsculas e minúsculas tanto faz).
   Mostrar os status que não reconheceu.
6. Datas no nome do arquivo e na tela em America/Sao_Paulo.
7. Formulário de perfil: limpar depois de salvar e não deixar enviar duas vezes.
8. Nenhum valor pré-selecionado em campo obrigatório (fase na Nova ação; credor e fase na fraseologia).
9. Validador: avisar quando o objetivo não combina com a fase. O gerador segue o tom de cada fase.
10. Seeds dos Brand Kits com os canais oficiais das fichas (status "a confirmar").

### P2
11. Seta duplicada nos botões.
12. Menu agrupado: Operação · Público · Conteúdo · Configurações (sem rolagem horizontal).
13. Mapeamento automático do segmento pelo nome da coluna, com modelo salvo por fonte.
14. Tirar da tela os códigos de documento (DF-xx, M2, Qx).
15. Estado vazio só quando for de fato o próximo passo. Sem botões repetidos.
16. Campo de arquivo e selects no padrão do design system (40 px).
17. Auditoria legível, com filtros (evento, usuário, data) e paginação.
18. Tabela de fraseologia sem rolagem horizontal.
19. Snapshot só pela ação. No segmento fica só a prévia.
20. Na fraseologia, o campo credor lista só Brand Kits de credor.
21. Cod_Modelo com prefixo da carteira (S-ATR-04, C-PRE-02, A-ATR-01...), mantendo os códigos antigos.

## PARTE 2 — Formatos do Kolmeya (só arquivo)

22. Perfis de exportação fixos (semente, só leitura, duplicáveis):
    a) "Kolmeya · Leal 3 colunas" (PADRÃO): cabeçalho Telefone;Msg;CPF/CNPJ
    b) "Kolmeya · Leal 2 colunas": cabeçalho Telefone;Mensagem
    c) "Kolmeya · Layout 2489": colunas TELEFONE;NOME;PRODUTO;CODIGO DE BARRAS, com a mensagem usando
       as variáveis do Kolmeya (@NOME, @PRODUTO, @COD_BARRAS, @_PRIMEIRO_NOME). Marcar "a confirmar
       com arquivo de exemplo". O contador de tamanho usa o pior caso de cada variável.
    Regras de todos: separador ";", quebra CRLF, UTF-8 sem BOM, extensão .txt, telefone 55+DDD+número
    (13 dígitos), mensagem GSM-7 sem acento e sem ";" com no máximo 160 caracteres, CPF/CNPJ só com
    dígitos. Se o arquivo passar de 200 MB, dividir em partes (_01, _02...).
    Remover ou arquivar os perfis genéricos de teste.
23. Nome do arquivo: {CODACAO}_{CARTEIRA}_{FASE}_{CODMODELO}_{AAAAMMDD}_{SEQ}.txt, com CODACAO curto
    e único por tenant. É a chave para casar o job do Kolmeya com a ação na volta.
24. Uma variação (A/B) = um arquivo, para cada job do Kolmeya ter um único Cod_Modelo.
25. Cadastro "Centros de custo Kolmeya" (id e nome digitados à mão, com RLS), vinculado ao Brand Kit
    da carteira. Semente com dados fictícios. Exportar sem vínculo = bloqueado.
26. Ficha de disparo (tela + PDF + .md) gerada com o arquivo, como passo a passo do formulário
    "Novo envio" do Kolmeya:
    - produto recomendado (padrão: SMS Score short code), centro de custo (nome e id),
      faixa de Score (Alta), remover histórico negativo = SIM, ignorar blacklist = NÃO (fixo),
      remover Não Perturbe = conforme o credor, remover duplicados = Telefones, layout, broker,
      lote (1.000/min ou agendado) e horário de início dentro da janela;
    - quantidade de linhas, custo estimado (preço por SMS configurável, padrão 0,047) e o texto
      de cada Cod_Modelo com o pior caso de caracteres;
    - checklist "conferi antes de subir".
27. Nova ação SMS como assistente de 4 passos, para qualquer pessoa usar:
    1 Público (segmento + prévia) → 2 Mensagem (escolher o texto aprovado ou gerar, com contador ao
    vivo) → 3 Disparo (data, horário, perfil Kolmeya) → 4 Conferir e baixar (qualidade, ficha,
    arquivo). Explicação curta em cada passo. Nada de jargão. Os botões avançados ficam escondidos
    em "Mais opções".
28. Retorno manual: o operador baixa o relatório no Kolmeya e sobe no CRM. A ação é encontrada pelo
    CODACAO do nome do job ou escolhida à mão. Casar por telefone+CPF. As respostas com
    SAIR/PARE/CANCELAR viram supressão. Gerar o arquivo telefone;cpf no modelo de blacklist do
    Kolmeya, para o operador subir lá.
29. Painel da ação: enviados, entregues, falhas e respostas por variação, com taxa de entrega e custo real.
30. Testes de ponta a ponta com dados fictícios: arquivo gerado byte a byte (CRLF, sem BOM, 13 dígitos,
    ≤160, sem acento), nome do arquivo, ficha e importação de um relatório Kolmeya fictício em Latin-1.

Ao final: rode tudo e gere docs/estado-atual/AAAA-MM-DD-correcoes-1c-kolmeya/resumo-claude.md só com
o que mudou. Liste cada item de 1 a 30 como corrigido, parcial ou adiado (com o motivo).
