# Status atual — Mo$chos Pecuária v1.0

| Item | Valor |
| --- | --- |
| Atualizado em | 27/11/2026 (semana 3, depois do pacote 4) |
| Como usar | Retrato curto do andamento. É atualizado e versionado ao fim de cada pacote e na revisão semanal. Não substitui as fontes abaixo. |
| Fontes da verdade | Requisitos: Documento-Requisitos-Moschos-Pecuaria.md · Escopo e fila: escopo.md · Datas e riscos: cronograma.md · Decisões: docs/adr · Modelo: db/ e docs/db/modelo-de-dados.md · Estrutura: docs/arquitetura.md |

## Pacotes do núcleo (escopo.md, seção 5.1)

| Pacote | Situação | Observação |
| --- | --- | --- |
| 1 Gerenciamento | Concluído até a S2 | A revisão semanal continua a cada domingo |
| 2 Fundação | Concluído | ADRs 0001 a 0007; modelo v2 com migration 0001; Vitest no CI |
| 3 Acesso e propriedade | Concluído | Validado no navegador contra a API real e integrado à develop |
| 4 Rebanho | Concluído | Validado no navegador contra a API real e integrado à develop |
| 5 a 10 | Não iniciados | Próximo: 5 Custos |

O que os pacotes 3 e 4 entregam:

- **Acesso (3):** cadastro, login, renovação da sessão e logout (ADR 0001).
- **Propriedade (3):** cadastro com declaração do papel e aceite do termo, que cria as categorias sugeridas (RN35); seletor de propriedade ativa e rotas protegidas, com 404 para quem não é membro (RNF05, ADR 0002).
- **Rebanho (4):** cadastro de lote ou animal com um animal por cabeça (RF03, RN01, RN06); lista com saldo, filtros por status e modo e inativos; detalhe com a lista de animais; edição; troca entre "Em produção" e "Pronto para venda" (RF05); inativação, reativação e exclusão só sem custos, vendas ou movimentações (RN04). O status exibido é derivado do saldo, por consulta testada contra a função do domínio (ADR 0003).
- **Testes:** 138 no back-end e 274 no front-end. Os testes de banco não pulam mais em silêncio: credencial errada faz a suíte falhar.

## Decisões e mudanças de escopo aprovadas

| Data | Decisão | Registro |
| --- | --- | --- |
| 11/11 | Requisitos v2: animal por cabeça, papéis e convites, Vitest | escopo.md, seção 8 |
| 15/11 | Modelo de dados v2 e status "Encerrado" | escopo.md, seção 8; docs/db/modelo-de-dados.md |
| 15/11 | JWT com refresh em cookie, propriedade na rota, status derivado, custo alocado gravado, enumerados com CHECK, fotos privadas, rendimento de 50% | ADRs 0001 a 0007 |
| 19/11 | Funções do protótipo sem suporte no modelo (M1 a M7) adiadas para depois da v1.0; P1 a P7 com solução provisória | escopo.md, seção 8 |
| 21/11 | Telas do protótipo V2 no front-end; cada parte de tela fica oculta até o pacote dela; edição dos parâmetros da propriedade entra no A2 (+0,5 h) | escopo.md, seções 5.5 e 8; cronograma.md 2.1 |
| 27/11 | Rotas da API sem o prefixo /api/v1; o docker compose sobe também o app (Nginx na porta 3000) | ADR 0001 (atualização); docs/arquitetura.md; README |

## Fora do escopo da v1.0

- **Fora do MVP:** receitas avulsas, custos gerais com rateio, cotação automática, OCR da nota, integrações fiscais e bancárias, outros produtos e modo offline (escopo.md, seção 4.3).
- **Adiado por mudança de modelo:** confirmação de e-mail, logo e capa da propriedade, características, documentos e anotações do lote, cor da categoria e telefone (M1 a M7).
- **Sem requisito, oculto:** troca de senha, edição do perfil e dos dados da propriedade, cadastros de fornecedores e compradores e evolução do custo mensal (escopo.md, seção 5.5).
- **Ampliação e Complementos:** entram pela fila (escopo.md, seções 5.2 e 5.3) quando houver folga. Nenhum foi iniciado.

## Estado transitório e pendências

- As telas dos pacotes 5 a 9 ainda não foram integradas. Para uma propriedade real, mostram estados vazios, mas alguns dados de demonstração globais ainda aparecem: a cotação de R$ 318,00 e os contadores "A confirmar" e "A pagar". Eles saem nos pacotes 5 e 8.
- No rebanho e no detalhe do lote, custos, margem, cotação, pastos, movimentações e pesagens ficam ocultos até o pacote de cada um (escopo.md, seção 5.5). Lotes vendidos ou encerrados só aparecem quando os pacotes 7 e A4 existirem.
- O CI no GitHub precisa ser conferido depois do push da develop.
- Limitação aceita (ADR 0001): o logout não invalida um refresh token já copiado, que vale até expirar (7 dias).
