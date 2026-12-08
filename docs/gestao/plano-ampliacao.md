# Plano da Ampliação e da publicação — Mo$chos Pecuária

| Item | Valor |
| --- | --- |
| Versão | 1.0 — 03/12/2026 |
| Base | escopo.md (seções 5.2, 5.3, 5.5, 6 e 7), cronograma.md, 00-status-atual.md, Documento-Requisitos-Moschos-Pecuaria.md, db/modelo-relacional-logico.dbml |
| Como usar | Um pacote por vez, na ordem da seção 2. Cada pacote vira uma branch `feature/`, segue a DoD do escopo.md (seção 7) e, ao terminar, atualiza este plano (seção 2) e o 00-status-atual.md. |

## 1. Recorte

Com o prazo estendido em 02/12 (escopo.md, seção 8), a Ampliação segue em pacotes. Este plano cobre os dois já feitos e os seis escolhidos para a próxima etapa. A ordem escolhida **pula** A3, A4, A5, A9, A11, A12 e A14: eles continuam na fila do escopo.md (seção 5.2) e entram depois da publicação ou na versão seguinte.

Nenhum dos pacotes novos exige migration: as tabelas `recorrencia` e `correcao_justificada` e a coluna `custo.natureza` já existem desde a migration 0001. As telas também já existem (protótipo V2) e estão ocultas pelas chaves de `frontend/src/shared/config/recursos.ts`.

## 2. Painel dos pacotes

| Ordem | Pacote | Requisitos | Estimativa | Real | Branch | Chave em recursos.ts | Passo do roteiro | Situação |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | A1 Editar e estornar vendas | RF24, RN34 (venda) | 2 h | | feature/edicao-de-vendas | — | 11 | **Concluído** |
| 2 | A2 Situação de pagamento, alertas e parâmetros | RF15, RN12, RN13, RN18, RN27 | 2,5 h | | feature/pagamentos-e-parametros | — | 12 | **Concluído** |
| 3 | A6 Custos previstos | RF14, RN11 | 2 h | | feature/custos-previstos | `custosPrevistos` | 13 | **Concluído** |
| 4 | A7 Recorrência | RF13, RN14 | 2,5 h | | feature/recorrencia | `recorrencia` | 14 | **Concluído** |
| 5 | A8 Projeção de saídas | RF19 | 1,5 h | | feature/projecao-de-saidas | `projecaoDeSaidas` | 15 | **Concluído** |
| 6 | A10 Simulação de venda | RF28, RN29 | 2 h | | feature/simulacao-de-venda | `simuladorDeVenda` | 16 | **Concluído** |
| 7 | A13 Correção justificada | RN05 | 2 h | | feature/correcao-justificada | `correcaoJustificada` | 17 | **Concluído** |
| 8 | P Publicação do sistema | RNF04, RNF08, pacote 10 | 7 h | | release/1.0.0 e feature/deploy | — | 1 a 17 | Fila |
| | **Total restante** | | **7 h** | | | | | |

A coluna "Real" é preenchida ao fim de cada pacote, para medir a velocidade (cronograma.md, seção 8).

## 3. Pacotes concluídos (referência)

### A1 Editar e estornar vendas

Correção de data, quantidade, peso ou arrobas, preço, comprador e despesas, com o custo alocado e as margens recalculados (RF24). Estorno com os animais de volta ao saldo e o status anterior (RN34). Venda de lote todo vendido fica travada até o A13 (RN05). Roteiro: passo 11 do escopo.md (seção 6).

### A2 Situação de pagamento, alertas e parâmetros

Compra e item "Pago" ou "A pagar" com vencimento (RF15), sem mudar o custo acumulado (RN12). Aba A pagar, "Marcar como pago" e próximos vencimentos no Resumo (RN13). Configurações > Parâmetros com rendimento de carcaça (RN18), praça de referência (RN27) e dias de aviso. Roteiro: passo 12.

## 4. A6 Custos previstos (RF14, RN11) — 2 h

**Objetivo.** Lançar compras que ainda não aconteceram e confirmá-las quando acontecerem. O previsto fica fora do custo acumulado e passa a contar só ao ser confirmado. É a base do OE4 e do A7.

**O que já existe.** `custo.natureza` (`previsto` | `realizado`), o enum `NaturezaCusto.PREVISTO`, os filtros por `REALIZADO` nos repositórios de custos, painel, vendas e registros, e o CHECK que proíbe situação de pagamento em custo previsto.

**Regras a implementar (domínio, com testes).**

- O previsto exige data futura (RN11); o realizado continua sem data futura (RN10).
- O previsto não tem situação de pagamento nem nota.
- Previsto com data já passada continua pendente e aparece como "atrasado" em A confirmar.
- Confirmar exige valor e data efetivos (data até hoje, RN10) e a situação de pagamento do A2. O custo passa a `realizado` e dispara o recálculo do custo alocado (ADR 0004).
- O previsto pode ser editado e estornado. Não pode ser lançado em registro vendido por inteiro nem em registro inativo (mesma trava do realizado).

**API.** Lançamento com natureza prevista; listagem com filtro de natureza; `POST .../custos/{id}/confirmar`; edição e estorno pelas rotas já existentes. Teste de acesso negado em cada rota nova.

**Front-end.** Ligar `custosPrevistos`: "Lançar previsto" em Registrar compra e em Custos, aba A confirmar com a ação Confirmar, e "Previstos" e "A confirmar" no Resumo.

**Roteiro, passo 13.** Lançar um previsto de R$ 300 para daqui a 10 dias e ver que o custo acumulado não muda. Confirmar com R$ 320 e a data de hoje e ver o acumulado subir R$ 320 e o custo alocado ser recalculado.

**Decidido em 03/12 (pelas recomendações).**

- Previsto sem data: não existe; a data esperada é obrigatória e futura.
- Foto da nota na confirmação: não é pedida; a nota pode ser lançada depois pelo fluxo do pacote 6.
- Cancelar o previsto usa o estorno (`estornado_em`) e vale também em lote vendido, porque o previsto nunca entrou no custo. Confirmar e editar seguem a trava da RN05.
- O Resumo mostra os previstos dos próximos 30 dias e avisa os que chegaram à data. O "Ver todos" leva a A confirmar até o A8.

**Como ficou.** Rotas `planned-costs` (lançar, listar, editar, cancelar e confirmar) em `app/application/costs/previstos.py`; resumo com `previstos`; tela A confirmar, "Lançar previsto" e o Resumo ligados à API. Testes: 303 no back-end e 387 no front-end. Passo 13 reproduzido no navegador contra a API real.

## 5. A7 Recorrência (RF13, RN14) — 2,5 h

**Objetivo.** Marcar um custo como recorrente e ter o próximo previsto gerado sozinho, para confirmar quando a compra acontecer.

**O que já existe.** Tabela `recorrencia` (valor, periodicidade de semanal a anual, `proxima_data`, `ativa`, `encerrada_em`), o modelo SQLAlchemy e `custo.recorrencia_id`.

**Regras a implementar (domínio, com testes).**

- Cálculo da próxima data para cada periodicidade, com o fim de mês tratado (31/01 mensal vira 28/02).
- Ao marcar um custo como recorrente, criar a recorrência e o primeiro previsto (RF13).
- Ao confirmar um previsto que veio de recorrência ativa, gerar o próximo previsto (RN14).
- Uma recorrência tem no máximo um previsto pendente.
- Alterar o valor muda as próximas ocorrências e o previsto pendente, nunca os realizados (RN14).
- Encerrar grava `ativa = false` e `encerrada_em`.

**API.** Campo de recorrência no lançamento; listagem das recorrências do registro e da propriedade; alterar valor; encerrar. Teste de acesso negado.

**Front-end.** Ligar `recorrencia`: opção de recorrência em Registrar compra, lista de recorrências em Custos com alterar valor e encerrar.

**Roteiro, passo 14.** Lançar "Sal mineral" mensal de R$ 400. Ver o previsto do mês seguinte em A confirmar. Confirmá-lo e ver o previsto do outro mês aparecer. Encerrar a recorrência e ver que nenhum previsto novo surge.

**A decidir no início do pacote.**

- Fim de mês: com só `proxima_data` gravada, 31/01 → 28/02 → 28/03 (o dia "escorrega"). Recomendação: aceitar, sem mudar o modelo.
- Previsto pendente ao encerrar. Recomendação: estornar junto.
- Venda total do registro. Recomendação: encerrar as recorrências do registro.

**Decidido em 04/12 (pelas recomendações).**

- Fim de mês: o dia escorrega (31/01 → 28/02 → 28/03), sem mudar o modelo. O front calcula a próxima data igual à API.
- Encerrar a recorrência estorna o previsto pendente, que fica no histórico como "encerrado".
- A venda total encerra as recorrências do registro (também quando a edição da venda leva o saldo a zero). Estornar a venda depois não as reabre.
- "Pular desta vez", que a tela V2 já tinha, entrou no pacote: o previsto pulado sai de A confirmar sem entrar no custo e o seguinte é gerado. O previsto de recorrência ativa não é cancelado; usa-se pular ou encerrar.
- "Alterar próximas ocorrências" muda valor e periodicidade. A data do previsto pendente fica; a nova periodicidade conta a partir dela.
- A próxima data conta da data agendada (`proxima_data`), não da data em que o previsto foi confirmado nem de uma data editada só naquela ocorrência.
- A situação do previsto no histórico (pendente, pulado, cancelado ou encerrado) é calculada, sem coluna nova: o cancelado de recorrência com ocorrência seguinte foi pulado; sem seguinte, foi encerrado.
- A lista das recorrências (GET recurrences) já existe na API; a tela que lista todas fica na aba Projeção, com o A8.

**Como ficou.** Regras em `domain/costs/regras.py` (`proxima_data`, `situacao_do_previsto`); casos de uso em `app/application/costs/recorrencias.py`; recorrência no item da compra e no previsto; rotas `planned-costs/{id}/pulo` e `recurrences` (listar, alterar e encerrar). Em Custos, A confirmar tem pular, alterar as próximas e encerrar; Registrar compra e Lançar previsto têm a opção de repetir; o detalhe do lançamento mostra a recorrência. Testes: 330 no back-end e 396 no front-end. Passo 14 reproduzido no navegador contra a API real.

## 6. A8 Projeção de saídas (RF19) — 1,5 h

**Objetivo.** Mostrar quanto vai sair do caixa em cada mês, para o produtor se planejar (OE4).

**O que já existe.** Os custos a pagar com vencimento (A2), os custos previstos (A6) e os previstos gerados pela recorrência (A7). O modelo já define a projeção como previstos mais realizados a pagar. Nenhuma tabela nova.

**Regras a implementar (domínio, com testes).**

- Por mês: soma dos previstos pendentes pela data esperada e dos realizados a pagar pela data de vencimento.
- Ficam fora: custos pagos, estornados e de pagamento não informado.
- Previstos e contas vencidos e ainda pendentes entram no mês corrente, destacados como atrasados.
- Cada mês mostra o total e a divisão entre previsto e a pagar.

**API.** `GET .../projecao-de-saidas`, com o número de meses (padrão de 6). Teste de acesso negado.

**Front-end.** Ligar `projecaoDeSaidas`: aba Projeção em Custos, com o total por mês e a lista de lançamentos de cada mês.

**Roteiro, passo 15.** Com o previsto do passo 13 já confirmado, a recorrência do passo 14 e a compra a pagar do passo 12, ver cada valor no mês certo. Marcar a compra como paga e ver a projeção baixar.

**A decidir no início do pacote.**

- Recorrência ativa com um só previsto pendente (A7): a projeção mostra só esse previsto ou estima os meses seguintes. Recomendação: estimar os meses seguintes pela periodicidade e pelo valor da recorrência, sem gravar, identificados como estimados.

**Decidido em 04/12 (pela recomendação).**

- As recorrências ativas são estimadas depois do previsto pendente, pela periodicidade e pelo valor da recorrência, sem gravar. Só datas futuras: um pendente atrasado não gera estimativas no passado.
- Atrasado é o que passou da data (antes de hoje) e continua pendente; o de antes do mês corrente entra no mês corrente.
- A rota segue o padrão em inglês das demais: `GET .../cost-projection?meses=6&registro_id=` (de 1 a 24 meses).
- Na tela, tocar num mês filtra as listas abaixo do gráfico; a lista "Recorrências ativas" mostra todas as recorrências, com a próxima data.
- O "Ver todos" dos gastos previstos do Resumo passa a abrir a Projeção.

**Como ficou.** Regras em `domain/costs/projecao.py` (puro, com testes) e o caso de uso em `app/application/costs/projecao.py`, que reaproveita as consultas de custos e de recorrências; nenhuma tabela nova. Aba Projeção ligada à API, com 3, 6 ou 12 meses, filtro por lote e por mês, e os atrasados destacados; as funções de demonstração que só a Projeção usava saíram. Testes: 344 no back-end e 399 no front-end. Passo 15 reproduzido no navegador contra a API real.

## 7. A10 Simulação de venda (RF28, RN29) — 2 h

**Objetivo.** Estimar a margem de uma venda variando preço da arroba, peso e data, sem gravar nada (OE8).

**O que já existe.** O domínio de vendas do pacote 7 (`backend/app/domain/sales/regras.py`): arrobas, custo alocado pela RN17, margens, custo por arroba e ponto de equilíbrio. O modelo já prevê que a simulação é calculada na hora e não é gravada.

**Regras a implementar (domínio, com testes).**

- A simulação recebe registro, quantidade, peso vivo ou arrobas, preço da arroba, data e despesas, e devolve receita, custo alocado estimado, margens, custo por arroba e ponto de equilíbrio.
- Reaproveita as funções da venda real, sem duplicar fórmula.
- Não altera nenhum dado (RN29). Um teste confere que nenhuma linha muda depois da chamada.

**API.** `POST .../simulacoes-de-venda`, sem gravação. Teste de acesso negado.

**Front-end.** Ligar `simuladorDeVenda`: simulador em Vendas, atalhos no Resumo, em Mercado e no detalhe do lote, com o preço começando pela cotação de referência. A tela mostra "Estimativa — não altera os dados" (RN29).

**Roteiro, passo 16.** Simular a venda das 7 cabeças restantes a dois preços. Ver as margens mudarem e o lote, as vendas e o painel continuarem iguais.

**A decidir no início do pacote.**

- Efeito da data. Recomendação: somar ao custo os previstos (A6) até a data simulada, pela mesma consulta da projeção (A8), o que liga a simulação ao planejamento preventivo.

**Decidido em 04/12 (pela recomendação).**

- Ao custo ainda não alocado somam-se os previstos pendentes e as ocorrências estimadas das recorrências até a data simulada, pela projeção de saídas (A8). As contas a pagar já estão no custo.
- O custo alocado simulado é o da RN17 depois de todos os eventos reais do registro (`custo_alocado_simulado`, que usa o mesmo percurso da venda real); a venda do saldo inteiro leva todo o custo restante.
- A data simulada vai de hoje a dois anos à frente. Só lotes ativos, com saldo e não vendidos.
- As despesas vão em reais e em % da receita (a comissão), como na tela V2.
- A rota segue o padrão em inglês: `POST .../records/{id}/sale-simulations`, que responde 200 e não grava nada.
- O selo da tela diz "Estimativa — não altera os dados." (RN29). O botão "Buscar do CEPEA" e a escolha de praça saíram do simulador: não têm requisito.

**Como ficou.** Regra em `domain/sales/regras.py` e caso de uso em `app/application/sales/simulacao.py`; um teste confere que nenhuma tabela muda depois de simular. Simulador em Vendas ligado à API, com o preço pela cotação de referência (ou pelo atalho de Mercado), atalhos no Resumo, em Mercado e no detalhe do lote; os previstos de demonstração do simulador saíram. Testes: 357 no back-end e 403 no front-end. Passo 16 reproduzido no navegador contra a API real.

## 8. A13 Correção justificada (RN05) — 2 h

**Objetivo.** Permitir corrigir custos e vendas de um registro vendido por inteiro, com justificativa registrada.

**O que já existe.** O bloqueio da venda total (`regras.py` de vendas e de custos), a tabela `correcao_justificada` (usuário, entidade, justificativa, `dados_anteriores` em jsonb) e o modelo em `models/auditoria.py`.

**Regras a implementar (domínio, com testes).**

- Em registro vendido por inteiro, editar ou estornar custo ou venda exige justificativa não vazia.
- Cada correção grava quem fez, quando, a entidade e os valores anteriores.
- Fora da venda total nada muda: edição e estorno seguem sem justificativa.
- O recálculo do custo alocado continua valendo depois da correção.

**API.** Campo `justificativa` nas rotas de edição e estorno de custo e de venda; recusa sem ela em registro vendido; listagem das correções do registro. Teste de acesso negado.

**Front-end.** Ligar `correcaoJustificada`: diálogo de justificativa em Custos, Vendas e no detalhe do lote, e a lista de correções do registro.

**Roteiro, passo 17.** Vender as 7 cabeças restantes. Tentar corrigir o preço e ver a recusa. Corrigir com justificativa e ver a margem recalculada e a correção na lista, com o valor anterior.

**A decidir no início do pacote.**

- Quem pode corrigir. Recomendação: qualquer membro, como nas demais edições, já que a correção fica registrada.
- Lançar custo novo em registro vendido. Recomendação: também por correção justificada.
- Onde mostrar as correções enquanto a aba Histórico (A4) fica oculta. Recomendação: seção própria no detalhe do lote.

**Decidido em 04/12 (pelas três recomendações).**

- Qualquer membro corrige, como nas demais edições; a correção fica registrada com o autor.
- Lançar custo em registro vendido por inteiro também é correção justificada, em Registrar compra (com ou sem nota). O lote vendido aparece no fim da lista de destinos, marcado "(vendido)"; a revisão pede a justificativa. Compra recorrente e previsto continuam recusados em lote vendido, e a divisão entre lotes só usa os não vendidos.
- As correções aparecem numa seção "Correções com justificativa" no fim do detalhe do lote, com o autor, a data, o motivo e os valores de antes.
- A justificativa tem pelo menos 10 caracteres (a tela V2 já pedia isso), conferidos na tela e na API.
- Sem a justificativa, a API responde 409 com `campo: "justificativa"`; enviada fora da venda total, é ignorada e nada é gravado como correção.
- Os valores de antes ficam em `dados_anteriores` (jsonb) com a ação (`lancamento`, `edicao` ou `estorno`), sem migration nova.
- A edição dos dados da nota de um lançamento em lote vendido continua travada: o fornecedor e o número não mudam o resultado.
- O modal de demonstração "Novo valor" da V2 saiu; a correção usa os formulários reais de editar e estornar, com o campo "Por que esta correção?".

**Como ficou.** Regra em `domain/correcoes/regras.py`; `app/application/correcoes.py` exige a justificativa e grava a correção na mesma transação da mudança; os casos de uso de custo, compra, nota e venda aceitam a `justificativa`; `GET .../records/{id}/corrections` lista as correções. `venda_travada` saiu, trocada pela regra da correção. Na tela: "Corrigir com justificativa" e "Estornar com justificativa" no detalhe do lançamento e da venda, justificativa em Registrar compra e a seção no detalhe do lote. Testes: 372 no back-end e 410 no front-end (um teste antigo do detalhe do lote, que falhava às vezes por esperar pouco, foi corrigido). Passo 17 reproduzido no navegador contra a API real.

## 9. P Publicação do sistema — 7 h

Junta o pacote 10 do núcleo (encerramento, 4 h) e o C5 (deploy com HTTPS e backup, 3 h). Publicar é uma ação externa: cada passo de deploy é confirmado antes de executar.

### P1 Encerramento (pacote 10) — 4 h

| Passo | Atividade | Horas |
| --- | --- | --- |
| P1.1 | Script de dados de demonstração: propriedade, membros, lotes, custos realizados e previstos, recorrência, vendas e cotações | 1 |
| P1.2 | Roteiro de aceitação (passos 1 a 17) no celular e no desktop, no Chrome e no Firefox, com correções | 1,5 |
| P1.3 | Rotas sob demanda (`lazy`) e nova medição do pacote JavaScript (risco R10); busca por `shared/demo` e `TODO(integração)` no build (R12) | incluído no P1.2 |
| P1.4 | `release/1.0.0`, tag `v1.0.0`, merge na main, slides e ensaio | 1,5 |

### P2 Deploy com HTTPS e backup (C5) — 3 h

| Passo | Atividade |
| --- | --- |
| P2.1 | `docker-compose.prod.yml`: sem porta do Postgres exposta, `restart` nos serviços, segredos só no `.env` do servidor |
| P2.2 | HTTPS com proxy reverso e certificado automático; cookie do refresh com `Secure`; `FRONTEND_ORIGINS` com o domínio (RNF04) |
| P2.3 | Migrations aplicadas no deploy e healthcheck da API |
| P2.4 | Backup diário do banco (`pg_dump`) e do volume `fotos-notas`, com retenção e um restore testado (RNF08) |
| P2.5 | Roteiro de aceitação repetido no endereço público, no celular |
| P2.6 | README com o passo a passo do deploy e do restore |

**A decidir antes do P2.**

- Hospedagem. Recomendação: uma VPS com docker compose, porque as fotos ficam em disco (ADR 0006). Uma plataforma sem disco persistente exigiria outra implementação de `PhotoStorage`.
- Domínio, ou subdomínio gratuito.
- Dados no ar: só demonstração ou uso real. Com uso real, o seed não roda em produção.

## 10. Depois deste plano

Continuam na fila do escopo.md (seção 5.2): A3, A4, A5, A9, A11, A12 e A14; e os Complementos C1 a C4 (seção 5.3). Sem o A3, a venda parcial de lote com dados individuais continua recusada (RN32).

## 11. Etapa de conformidade com o contrato — 07/12/2026

Origem: o relatório [relatorio-conformidade-requisitos.md](relatorio-conformidade-requisitos.md) comparou o documento de requisitos enviado com o código. Esta etapa fecha os requisitos que ficaram **ajustados, parciais ou não implementados**. Os números de RF abaixo seguem o **documento enviado** (o escopo.md usa a numeração da revisão 2: RF25 do contrato é RF26 lá, RF30 é RF31).

Por decisão do responsável, esta etapa **não estima horas**: só ordena a prioridade. Um pacote por vez, cada um em uma branch `feature/`, com a DoD do escopo.md (seção 7), e ao terminar atualiza esta tabela e o 00-status-atual.md.

**Critério da ordem:** prioridade do contrato (Média antes de Baixa), depois dependência entre pacotes (o A3 vem antes do A4).

| Ordem | Pacote | RF do contrato | Situação hoje | O que entrega | Chave em recursos.ts | Branch | Situação |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | A9 Pesquisa e filtros | RF17 (Média) | Parcial | Filtro por período (30 dias, este mês, este ano, pela data de hoje) e seletores de fornecedor, destino e pagamento em Custos > Lançamentos; filtragem no navegador, URL guarda os filtros | `filtrosDeCustos` | feature/filtros-de-custos | **Concluído** (falta validar no navegador contra a API real) |
| 2 | A3 Dados do animal, pastos e atributos | RF06 (Média) | Ajustado | Edição dos dados individuais, preenchimento em massa e pastos (tabelas já existem); atributos livres nome/valor por registro, com mais de um valor (migration nova); seleção manual de animais na venda (RN32), que libera a venda parcial de lote com dados individuais | `edicaoDosAnimais`, `pastos`, `caracteristicasDoLote` | feature/dados-do-animal | Concluído (falta validar no navegador contra a API real) |
| 3 | A4 Entradas e baixas | RF07 (Média) | Não feito | Entrada de animais (com custo de aquisição) e baixa por morte ou descarte, saldo pela RN03, estorno de baixa (RN34), histórico no lote | `movimentacoes` | feature/movimentacoes | Concluído (falta validar no navegador contra a API real) |
| 4 | A12 Sugestão pelo fornecedor | RF12 (Média) | Concluído (falta validar no navegador contra a API real) | Descrição e categoria sugeridas pelo último lançamento do mesmo fornecedor; o usuário aceita ou altera, nada é gravado sem confirmação (RN15) | `sugestaoPorFornecedor` | feature/sugestao-por-fornecedor | Concluído |
| 5 | A11 Gráfico de cotações | RF25 (Média) | Concluído (falta validar no navegador) | Gráfico do histórico em Mercado, com o filtro de período que já existe | `graficoDeCotacoes` | feature/grafico-de-cotacoes | Concluído |
| 6 | A14 Resiliência de rede | RNF10 | Concluído (falta validar no navegador) | Rascunho da compra guardado no aparelho, aviso de conexão e reenvio da foto sem refazer o lançamento | `rascunhoDaCompra` | feature/resiliencia-de-rede | Concluído |
| 7 | C4 Recuperação de senha | RF02 (Baixa) | Parcial | Pedido e redefinição de senha por link de uso único com prazo de 60 minutos; e-mail pela API HTTP do Brevo ou por SMTP configurável (sem nenhum dos dois, o link vai só para o log da API) | `recuperacaoDeSenha` | feature/recuperacao-de-senha | Concluído
| 8 | C1 Pesagens | RF08 (Baixa) | Não feito | Pesagens por animal ao longo do tempo (registrar, listar e excluir), histórico e gráfico no detalhe do animal e peso atual (última pesagem) alimentando a arroba estimada do saldo | `pesagens` | feature/pesagens | Concluído
| 9 | C3 Relatórios | RF30 (Baixa) | Não feito | Relatórios de custos e margens por registro e por período (Configurações > Relatórios), com prévia em tela e exportação em CSV e PDF | `relatorios` | feature/relatorios | Concluído
| 10 | Fechamento | RNF03, RNF10, RNF17 | Não verificados | Conferir acessibilidade e Edge e Safari, repetir o roteiro de aceitação com os novos passos, atualizar o relatório de conformidade e o status | — | feature/fechamento-de-conformidade | Concluído |

Regras desta etapa:

- Cada pacote liga a tela que já existe (protótipo V2) pela chave de `recursos.ts`; uma função desligada nunca mostra dados de demonstração.
- Só o pacote 2 exige migration (atributos livres). Os demais usam tabelas criadas na migration 0001.
- O pacote 7 só começa depois de decidir o serviço de e-mail; se a decisão atrasar, o 8 e o 9 sobem na fila.
- Ao fechar cada pacote, a linha correspondente do relatório de conformidade muda de situação.
