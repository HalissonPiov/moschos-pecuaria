# Status atual — Mo$chos Pecuária v1.0

| Item | Valor |
| --- | --- |
| Atualizado em | 08/12/2026 (fazenda de teste no cadastro) |
| Como usar | Retrato curto do andamento. É atualizado e versionado ao fim de cada pacote e na revisão semanal. Não substitui as fontes abaixo. |
| Fontes da verdade | Requisitos: Documento-Requisitos-Moschos-Pecuaria.md · Escopo e fila: escopo.md · Datas e riscos: cronograma.md · Decisões: docs/adr · Modelo: db/ e docs/db/modelo-de-dados.md · Estrutura: docs/arquitetura.md |

## Pacotes do núcleo (escopo.md, seção 5.1)

| Pacote | Situação | Observação |
| --- | --- | --- |
| 1 Gerenciamento | Concluído até a S2 | A revisão semanal continua a cada domingo |
| 2 Fundação | Concluído | ADRs 0001 a 0007; modelo v2 com migration 0001; Vitest no CI |
| 3 Acesso e propriedade | Concluído | Validado no navegador contra a API real e integrado à develop |
| 4 Rebanho | Concluído | Validado no navegador contra a API real e integrado à develop |
| 5 Custos | Concluído | Validado no navegador contra a API real e integrado à develop |
| 6 Nota fiscal com foto | Concluído | Validado no navegador e no Docker contra a API real e integrado à develop |
| 7 Vendas e margens | Concluído | Roteiro de aceitação (passos 5 a 7) reproduzido no navegador e integrado à develop |
| 8 Mercado | Concluído | Validado no navegador e no Docker contra a API real e integrado à develop |
| 9 Painel | Concluído | Passo 8 do roteiro de aceitação reproduzido no navegador e integrado à develop |
| A1 Editar e estornar vendas | Concluído | Passo 11 do roteiro reproduzido no navegador e integrado à develop |
| A2 Pagamento, alertas e parâmetros | Concluído | Passo 12 do roteiro reproduzido no navegador e integrado à develop |
| A6 Custos previstos | Concluído | Passo 13 do roteiro reproduzido no navegador contra a API real; branch feature/custos-previstos |
| A7 Recorrência | Concluído | Passo 14 do roteiro reproduzido no navegador contra a API real; branch feature/recorrencia |
| A8 Projeção de saídas | Concluído | Passo 15 do roteiro reproduzido no navegador contra a API real; branch feature/projecao-de-saidas, criada a partir da feature/recorrencia |
| A10 Simulação de venda | Concluído | Passo 16 do roteiro reproduzido no navegador contra a API real; branch feature/simulacao-de-venda, criada a partir da feature/projecao-de-saidas |
| A13 Correção justificada | Concluído | Passo 17 do roteiro reproduzido no navegador contra a API real; branch feature/correcao-justificada, criada a partir da feature/simulacao-de-venda |
| Edição da propriedade e capa | Concluído | Pedido de 05/12, fora da fila; reproduzido no navegador contra a API real; branch feature/edicao-da-propriedade |
| P Publicação (preparo) | Código pronto | Fotos em `bytea` (ADR 0008, migration 0004), Dockerfile com `PORT`, `render.yaml` e docs/deploy.md; falta criar as contas e fazer o deploy na Render e no Neon e validar o cookie pelo rewrite |
| Ampliação | Em andamento | Próximo: concluir a publicação (pacote 10 e C5). Ordem em plano-ampliacao.md: A6, A7, A8, A10, A13 e publicação; A3, A4, A5, A9, A11, A12 e A14 ficam para depois |
| A4 Entradas e baixas | Concluído | Etapa de conformidade (RF07); entrada de animais com custo de aquisição, baixa por morte ou descarte (com escolha dos animais, RN32), estorno de baixa (RN34), abas Movimentações e Histórico e atividade recente pela API; entrada com dados de cada animal, perda por morte explícita no resumo do lote e na movimentação; migrations 0007 (autor da movimentação) e 0008 (custo perdido); branch feature/movimentacoes; falta validar no navegador contra a API real |
| A12 Sugestão pelo fornecedor | Concluído | Etapa de conformidade (RF12, RN15); `GET /suppliers/suggestion` devolve descrição e categoria do último custo realizado do fornecedor (categoria ativa); a compra mostra o cartão "Usar sugestão" e nada é gravado sem confirmação; sem migration; branch feature/sugestao-fornecedor; falta validar no navegador contra a API real |
| A11 Gráfico de cotações | Concluído | Etapa de conformidade (RF25); o gráfico do histórico em Mercado (uma série por praça e sub-praça, marcadores e traços diferentes, filtro de período compartilhado com a lista) estava pronto e escondido; flag graficoDeCotacoes ligada; sem back-end novo; branch feature/grafico-cotacoes; falta validar no navegador |
| A14 Resiliência de rede | Concluído | Etapa de conformidade (RNF10); a compra guarda o que foi digitado no aparelho (localStorage, por propriedade, sem a foto) e pergunta se quer continuar; faixa de conexão pelos eventos online/offline; falha de rede no envio da nota mantém foto e dados e oferece "Enviar a foto de novo" (a nota é uma só requisição, então o reenvio não duplica o lançamento); flag rascunhoDaCompra ligada; sem back-end; branch feature/resiliencia; falta validar no navegador |
| C4 Recuperação de senha | Concluído | Etapa de conformidade (RF02); `POST /auth/forgot-password` (resposta igual exista ou não a conta, um pedido por minuto) e `POST /auth/reset-password`; token de uso único guardado só como hash, vale 60 minutos; e-mail pela API HTTP do Brevo (BREVO_API_KEY, SMTP_FROM, PUBLIC_URL) ou por SMTP; sem nenhum dos dois o link sai no log da API; validado no navegador |
| C1 Pesagens | Concluído | Etapa de conformidade (RF08); `GET/POST/DELETE /properties/{id}/records/{id}/animals/{id}/weighings`; a data não pode ser futura e só animal em estoque é pesado; o peso atual é a última pesagem (por data) ou o peso inicial e alimenta as arrobas e o custo por @ do saldo (RN24); validado no navegador |
| C3 Relatórios | Concluído | Etapa de conformidade (RF30); `GET /properties/{id}/reports?tipo=custos\|margens&de&ate&registro_id&formato=json\|csv\|pdf`; o período vale para o que foi lançado nele (custos pela data da compra, aquisição pela formação ou entrada, margens pela data da venda, sem estornos); CSV com ponto e vírgula e BOM para o Excel em português; PDF com fpdf2 (dependência nova); validado no navegador |
| A3 Dados do animal, pastos e atributos | Concluído | Etapa de conformidade (RF06); edição do animal e em massa, pastos e seleção manual na venda (RN32); migration 0005. Em 08/12 as características livres saíram (migration 0006) e entraram observações do lote (até 1000 caracteres), cadastro animal por animal e data de nascimento aproximada só pelo ano; branch feature/dados-do-animal; falta validar no navegador contra a API real |
| A9 Filtros de custos | Concluído | Etapa de conformidade (RF17); período, fornecedor, pagamento e destino ligados; branch feature/filtros-de-custos; falta validar no navegador contra a API real |
| Fechamento | Concluído | Etapa de conformidade (RNF03, RNF10, RNF17); auditoria de acessibilidade no navegador (contraste e áreas de toque corrigidos em `.sidebar__foot`, `.back-link`, `.favorite`, `.balance-tag` e nos textos de cotação); RNF10 verificado; RNF17 sem teste fora do Chromium, com roteiro manual no relatório; relatório de conformidade atualizado (28 de 29 RF cumpridos); branch feature/fechamento-de-conformidade |
| Fazenda de teste no cadastro | Concluído | Pedido de 08/12, fora da fila; cada conta nova recebe a sua "Fazenda da Baixada" (Piedade de Ponte Nova/MG, dados fictícios), copiada em segundo plano de um modelo montado uma vez pelos próprios endpoints (na subida da API; com 0,1 CPU a montagem leva minutos e a cópia, segundos) (FAZENDA_DE_TESTE_NO_CADASTRO, ligada no render.yaml e no docker-compose); `GET /properties/fazenda-de-teste` diz se ainda está sendo criada e Minhas propriedades mostra só um cartão carregando, com a tela liberada; contas já existentes não recebem; sem migration; branch feature/fazenda-de-teste; validado no Docker local, falta validar em produção |
| GTA no cadastro e na venda | Concluído | Pedido de 08/12, fora da fila; etapa opcional Documentação no cadastro do lote ou animal (passo 3 do assistente) e na venda (seção 03), para anexar a Guia de Trânsito Animal em imagem (JPEG, PNG, WebP), PDF ou XML, até 8 MB; o tipo é conferido pelo conteúdo; o arquivo vai no armazenamento privado das fotos e é enviado depois de salvar o registro ou a venda; `PUT/GET/DELETE /properties/{id}/records/{rid}/gta` e `/sales/{vid}/gta`, só para membros, download sempre como anexo; detalhe do lote e da venda mostram "Baixar GTA"; migration 0009 (colunas gta_* em registro_estoque e venda); branch feature/gta; validado no Docker local, falta validar em produção |
| 10 Encerramento | Não iniciado | Depois da publicação |

O que os pacotes 3 a 9 e a Ampliação entregam:

- **Acesso (3):** cadastro, login, renovação da sessão e logout (ADR 0001).
- **Propriedade (3):** cadastro com declaração do papel e aceite do termo, que cria as categorias sugeridas (RN35); seletor de propriedade ativa e rotas protegidas, com 404 para quem não é membro (RNF05, ADR 0002).
- **Rebanho (4):** cadastro de lote ou animal com um animal por cabeça (RF03, RN01, RN06); lista com saldo, filtros por status e modo e inativos; detalhe com a lista de animais; edição; troca entre "Em produção" e "Pronto para venda" (RF05); inativação, reativação e exclusão só sem custos, vendas ou movimentações (RN04). O status exibido é derivado do saldo, por consulta testada contra a função do domínio (ADR 0003).
- **Custos (5):** registrar compra sem nota, com um custo por item e por lote dividido e o aviso da RN08 (com confirmação ao salvar quando os itens não fecham com o total); lançamentos com edição e estorno; categorias com criar, renomear, inativar e excluir sem uso; custo acumulado e custo por cabeça no rebanho e no lote, com os custos por categoria (RF18, RN16, RN17); custos travados no lote vendido (RN05).
- **Nota fiscal (6):** foto da nota pela câmera ou galeria, reduzida no aparelho (RNF07) e visível durante o lançamento; nota e custos gravados juntos; aba Notas com a foto, edição, troca da foto e exclusão sem lançamentos ativos; foto em armazenamento privado, atrás de uma interface, e só acessível pela API autenticada da propriedade, com teste de acesso negado (RNF06, RNF14, ADR 0006).
- **Vendas e margens (7):** venda total ou parcial por peso vivo ou arrobas de carcaça, com o rendimento da propriedade (RF20, RF21, ADR 0007); animais escolhidos na ordem de cadastro (RN32); custo alocado pela RN17, recalculado sempre que custos, vendas ou a aquisição mudam (ADR 0004); receita, margens bruta e líquida, custo por arroba e ponto de equilíbrio da venda e do saldo (RN19 a RN25); margem do lote identificada como parcial e sobre custos diretos (RN22, RN23).
- **Mercado (8):** registro, edição e exclusão de cotações por data, praça, sub-praça opcional e fonte, com aviso e confirmação para substituir a repetida (RF25, RN26); histórico com filtro por período; cotação de referência da praça configurada (a geral ou, sem ela, a regional mais recente), com a data e o aviso de desatualizada após 7 dias (RN27); comparação da cotação com o custo por arroba e o ponto de equilíbrio do saldo no rebanho, no lote e em Vendas, com alerta quando ela está abaixo (RF27, RN28); o preço da venda começa com a última cotação registrada, de qualquer praça ou sub-praça, e pode ser trocado por outra cotação salva em Mercado.
- **Painel (9):** Resumo com cabeças em estoque, registros por status (com atalho para o Rebanho filtrado), custos do mês corrente, custo acumulado dos lotes com animais, margem líquida das vendas identificada como parcial (RN23), custo por lote comparado à cotação de referência e custo por categoria, tudo pela API (RF30). Contam os registros ativos, como no Rebanho.
- **Editar e estornar vendas (A1):** correção de data, quantidade, peso ou arrobas, preço, comprador e despesas, com o custo alocado e as margens recalculados (RF24); estorno com os animais de volta ao saldo e o status anterior (RN34); a venda estornada fica na lista com o selo. Vendas de lote todo vendido ficam travadas até a correção justificada (RN05, A13). O detalhe mostra o saldo logo depois de cada venda, calculado na API (antes saía errado).
- **Pagamento, alertas e parâmetros (A2):** cada compra (e cada item, se preciso) é "Pago" ou "A pagar" com vencimento (RF15); a situação não muda o custo acumulado (RN12). Aba A pagar com vencidos e os que vencem nos dias de aviso, "Marcar como pago" na lista, no detalhe e no Resumo, que mostra os próximos vencimentos (RN13). Configurações > Parâmetros altera o rendimento de carcaça (RN18; vendas registradas guardam o rendimento usado), a praça da cotação de referência (RN27) e os dias de aviso. Custos lançados antes do A2 aparecem como "Pagamento não informado" e podem ser marcados.
- **Custos previstos (A6):** "Lançar previsto" em Custos e no atalho de Registrar compra com data futura; o previsto exige data futura e não entra no custo acumulado (RF14, RN11). Aba A confirmar com confirmar (valor, data e pagamento efetivos; o custo passa a realizado e o custo alocado é recalculado), editar valor e data, cancelar e "Mostrar cancelados". Previsto de lote vendido por inteiro só pode ser cancelado (RN05). O Resumo mostra os gastos previstos dos próximos 30 dias e avisa os que chegaram à data.
- **Recorrência (A7):** em Registrar compra e em Lançar previsto, a compra pode se repetir (semanal a anual), com a próxima data calculada e editável; o próximo previsto vai para A confirmar (RF13). Ao confirmar ou pular o previsto, o seguinte é gerado; "Alterar próximas ocorrências" muda valor e periodicidade do pendente em diante, nunca os confirmados; encerrar tira o pendente e não gera mais nenhum (RN14). A venda total encerra as recorrências do lote. O histórico mostra pulados, cancelados e encerrados.
- **Projeção de saídas (A8):** aba Projeção em Custos com o total dos próximos 3, 6 ou 12 meses e o gráfico por mês, separando contas a pagar (pelo vencimento) e previstos (pela data esperada); as próximas ocorrências das recorrências ativas entram como estimadas, sem gravar (RF19). O que passou da data e segue pendente entra no mês corrente, destacado como atrasado. Pagos, estornados, pulados, cancelados e custos sem situação de pagamento ficam fora. Filtro por lote e, ao tocar num mês, só os lançamentos dele. O "Ver todos" dos gastos previstos do Resumo abre a Projeção.
- **Simulação de venda (A10):** sub-aba Simulador em Vendas, com atalhos no Resumo, em Mercado (leva a cotação de referência) e no detalhe do lote. Lote, quantidade, peso, rendimento, data, preço e despesas (em reais ou em % da receita) dão receita, custo alocado estimado, margens, custo por arroba e ponto de equilíbrio pelas mesmas regras da venda real (RF28, RN17 a RN25). O custo soma os previstos e as recorrências estimadas até a data. Nada é gravado e a tela diz "Estimativa — não altera os dados." (RN29). "Transformar em venda" abre o registro já preenchido.
- **Correção justificada (A13):** depois da venda total, custos e vendas do lote só mudam com uma justificativa de pelo menos 10 caracteres (RN05). "Corrigir com justificativa" e "Estornar com justificativa" no detalhe do lançamento e da venda; custo novo em lote vendido entra por Registrar compra, com a justificativa na revisão. Cada correção grava o autor, a data, o motivo e os valores de antes, e aparece no fim do detalhe do lote. O custo alocado e as margens são recalculados como em qualquer edição.
- **Edição da propriedade e capa (05/12):** em Minhas propriedades (menu do cartão, "Editar dados") e em Configurações > Propriedade ativa, qualquer membro edita nome, município, UF e área e envia, troca ou remove a foto de capa. A foto é reduzida no aparelho, guardada como as fotos das notas e só aparece para os membros (RNF06); o cartão da propriedade passa a mostrá-la. O titular continua mudando só com o A5, e o logo com o M2.
- **Testes:** 480 no back-end e 458 no front-end. Os testes de banco não pulam mais em silêncio: credencial errada faz a suíte falhar.

## Decisões e mudanças de escopo aprovadas

| Data | Decisão | Registro |
| --- | --- | --- |
| 11/11 | Requisitos v2: animal por cabeça, papéis e convites, Vitest | escopo.md, seção 8 |
| 15/11 | Modelo de dados v2 e status "Encerrado" | escopo.md, seção 8; docs/db/modelo-de-dados.md |
| 15/11 | JWT com refresh em cookie, propriedade na rota, status derivado, custo alocado gravado, enumerados com CHECK, fotos privadas, rendimento de 50% | ADRs 0001 a 0007 |
| 19/11 | Funções do protótipo sem suporte no modelo (M1 a M7) adiadas para depois da v1.0; P1 a P7 com solução provisória | escopo.md, seção 8 |
| 21/11 | Telas do protótipo V2 no front-end; cada parte de tela fica oculta até o pacote dela; edição dos parâmetros da propriedade entra no A2 (+0,5 h) | escopo.md, seções 5.5 e 8; cronograma.md 2.1 |
| 27/11 | Rotas da API sem o prefixo /api/v1; o docker compose sobe também o app (Nginx na porta 3000) | ADR 0001 (atualização); docs/arquitetura.md; README |
| 28/11 | Categorias geridas só em Custos > Categorias; a seção Cadastros das Configurações continua oculta | escopo.md, seção 5.5 |
| 02/12 | Prazo estendido: congelamento de 03/12 desconsiderado e Ampliação na ordem da fila (seção 5.2), a partir do A1; pacote 10 depois dela | escopo.md, seção 8; cronograma.md |
| 02/12 | Tela "Painel financeiro" removida | escopo.md, seção 8 |
| 02/12 | Cotações com sub-praça, edição e exclusão; na venda, preço pela última cotação ou por outra salva (2 h da contingência, migration 0002); A10 e A11 continuam na fila | escopo.md, seção 8; requisitos RF25, RN26 e RN27 |
| 03/12 | Próxima etapa: A6, A7, A8, A10, A13 e publicação (pacote 10 e C5), nessa ordem; os demais itens da fila ficam para depois | plano-ampliacao.md; escopo.md, seção 8 |
| 04/12 | A7: dia de fim de mês escorrega; encerrar e venda total estornam o previsto pendente; "Pular desta vez" incluído | plano-ampliacao.md, seção 5 |
| 04/12 | A8: recorrências estimadas nos meses seguintes, sem gravar; atrasados no mês corrente | plano-ampliacao.md, seção 6 |
| 04/12 | A10: a simulação soma ao custo os previstos e as recorrências estimadas até a data | plano-ampliacao.md, seção 7 |
| 04/12 | A13: qualquer membro corrige; custo novo em lote vendido também por correção; correções no detalhe do lote | plano-ampliacao.md, seção 8 |
| 05/12 | Editar dados e foto de capa da propriedade, fora da fila (migration 0003) | escopo.md, seção 8 |
| 06/12 | "Hoje" das regras de negócio no fuso America/Sao_Paulo (`FUSO_HORARIO`), numa função só (`app/core/datas.py`); timestamps continuam em UTC | docs/arquitetura.md, Regras e integridade |
| 08/12 | Características livres do RF06 removidas; no lugar, observações do lote e do animal (1000 caracteres). Cadastro de lote com dados de cada animal e ano aproximado de nascimento | migration 0006; feature/cadastro-individual-de-animais |
| 07/12 | Etapa de conformidade com o contrato: A9, A3, A4, A12, A11, A14, C4, C1, C3 e fechamento, nessa ordem, sem estimativa de horas | plano-ampliacao.md, seção 11; cronograma.md, seção 9; relatorio-conformidade-requisitos.md |

## Fora do escopo da v1.0

- **Fora do MVP:** receitas avulsas, custos gerais com rateio, cotação automática, OCR da nota, integrações fiscais e bancárias, outros produtos e modo offline (escopo.md, seção 4.3).
- **Adiado por mudança de modelo:** confirmação de e-mail, logo e capa da propriedade, características, documentos e anotações do lote, cor da categoria e telefone (M1 a M7).
- **Sem requisito, oculto:** troca de senha, edição do perfil e dos dados da propriedade, cadastros de fornecedores e compradores e evolução do custo mensal (escopo.md, seção 5.5).
- **Ampliação e Complementos:** com o prazo estendido em 02/12, a Ampliação segue a ordem da fila (escopo.md, seção 5.2), a partir do A1. Os Complementos (seção 5.3) continuam fora até nova decisão.

## Estado transitório e pendências

- No Resumo, a evolução do custo mensal fica oculta, por não ter requisito. "Custos do mês" soma o que entra no custo acumulado com compra do dia 1 até hoje.
- Em Mercado, o gráfico do histórico fica oculto até o A11. A praça configurada é editada em Configurações > Parâmetros. A tabela não guarda quem lançou a cotação, por isso a lista não mostra o autor.
- No rebanho e no detalhe do lote, pastos e movimentações ficam ocultos até o pacote de cada um; em Custos, os filtros; em Vendas, as ofertas (escopo.md, seção 5.5). Registros encerrados (todos baixados) só aparecem com o A4.
- Venda parcial de um lote com dados individuais é recusada até a seleção manual (A3, RN32). No núcleo, lotes não recebem esses dados; só o animal individual, que é vendido inteiro.
- A tela "Painel financeiro" do lote (rebanho/:id/painel) foi removida no pacote 9; o painel do lote é a aba Painel do detalhe.
- As fotos ficam no disco do servidor (volume `fotos-notas`). Numa hospedagem sem disco persistente, será preciso outra implementação de `PhotoStorage` antes da implantação (ADR 0006).
- Com a suíte maior, o Vitest com o número padrão de processos chegou a ser encerrado por falta de memória nesta máquina; com `--maxWorkers=2` a suíte passa inteira.
- O CI no GitHub precisa ser conferido depois do push da develop.
- Limitação aceita (ADR 0001): o logout não invalida um refresh token já copiado, que vale até expirar (7 dias).
