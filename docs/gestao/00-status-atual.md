# Status atual — Mo$chos Pecuária v1.0

| Item | Valor |
| --- | --- |
| Atualizado em | 01/12/2026 (semana 4, fim do pacote 7) |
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
| 8 a 10 | Não iniciados | Próximo: 8 Mercado |

O que os pacotes 3 a 7 entregam:

- **Acesso (3):** cadastro, login, renovação da sessão e logout (ADR 0001).
- **Propriedade (3):** cadastro com declaração do papel e aceite do termo, que cria as categorias sugeridas (RN35); seletor de propriedade ativa e rotas protegidas, com 404 para quem não é membro (RNF05, ADR 0002).
- **Rebanho (4):** cadastro de lote ou animal com um animal por cabeça (RF03, RN01, RN06); lista com saldo, filtros por status e modo e inativos; detalhe com a lista de animais; edição; troca entre "Em produção" e "Pronto para venda" (RF05); inativação, reativação e exclusão só sem custos, vendas ou movimentações (RN04). O status exibido é derivado do saldo, por consulta testada contra a função do domínio (ADR 0003).
- **Custos (5):** registrar compra sem nota, com um custo por item e por lote dividido e o aviso da RN08 (com confirmação ao salvar quando os itens não fecham com o total); lançamentos com edição e estorno; categorias com criar, renomear, inativar e excluir sem uso; custo acumulado e custo por cabeça no rebanho e no lote, com os custos por categoria (RF18, RN16, RN17); custos travados no lote vendido (RN05).
- **Nota fiscal (6):** foto da nota pela câmera ou galeria, reduzida no aparelho (RNF07) e visível durante o lançamento; nota e custos gravados juntos; aba Notas com a foto, edição, troca da foto e exclusão sem lançamentos ativos; foto em armazenamento privado, atrás de uma interface, e só acessível pela API autenticada da propriedade, com teste de acesso negado (RNF06, RNF14, ADR 0006).
- **Vendas e margens (7):** venda total ou parcial por peso vivo ou arrobas de carcaça, com o rendimento da propriedade (RF20, RF21, ADR 0007); animais escolhidos na ordem de cadastro (RN32); custo alocado pela RN17, recalculado sempre que custos, vendas ou a aquisição mudam (ADR 0004); receita, margens bruta e líquida, custo por arroba e ponto de equilíbrio da venda e do saldo (RN19 a RN25); margem do lote identificada como parcial e sobre custos diretos (RN22, RN23).
- **Testes:** 208 no back-end e 328 no front-end. Os testes de banco não pulam mais em silêncio: credencial errada faz a suíte falhar.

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

## Fora do escopo da v1.0

- **Fora do MVP:** receitas avulsas, custos gerais com rateio, cotação automática, OCR da nota, integrações fiscais e bancárias, outros produtos e modo offline (escopo.md, seção 4.3).
- **Adiado por mudança de modelo:** confirmação de e-mail, logo e capa da propriedade, características, documentos e anotações do lote, cor da categoria e telefone (M1 a M7).
- **Sem requisito, oculto:** troca de senha, edição do perfil e dos dados da propriedade, cadastros de fornecedores e compradores e evolução do custo mensal (escopo.md, seção 5.5).
- **Ampliação e Complementos:** entram pela fila (escopo.md, seções 5.2 e 5.3) quando houver folga. Nenhum foi iniciado.

## Estado transitório e pendências

- As telas dos pacotes 8 e 9 ainda não foram integradas. Para uma propriedade real, mostram estados vazios, mas alguns dados de demonstração globais ainda aparecem no Resumo: a cotação de R$ 318,00 e os contadores "A confirmar" e "A pagar". Eles saem nos pacotes 8 e 9.
- No rebanho e no detalhe do lote, cotação, pastos, movimentações e pesagens ficam ocultos até o pacote de cada um; em Custos, pagamento, previstos, recorrência, projeção e filtros; em Vendas, editar e estornar, simulador e ofertas (escopo.md, seção 5.5). Registros encerrados (todos baixados) só aparecem com o A4.
- Venda parcial de um lote com dados individuais é recusada até a seleção manual (A3, RN32). No núcleo, lotes não recebem esses dados; só o animal individual, que é vendido inteiro.
- A tela "Painel financeiro" do lote (rebanho/:id/painel) continua com dados de demonstração e não tem link na v1.0; o painel do lote é a aba Painel. Ela será revista no pacote 9.
- As fotos ficam no disco do servidor (volume `fotos-notas`). Numa hospedagem sem disco persistente, será preciso outra implementação de `PhotoStorage` antes da implantação (ADR 0006).
- O CI no GitHub precisa ser conferido depois do push da develop.
- Limitação aceita (ADR 0001): o logout não invalida um refresh token já copiado, que vale até expirar (7 dias).
