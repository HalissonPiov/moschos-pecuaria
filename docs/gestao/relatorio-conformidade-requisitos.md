# Relatório de Conformidade — Mo$chos Pecuária v1.0

Comparação entre o **Documento de Requisitos enviado** (contrato, numeração RF01 a RF30) e o que está no repositório em 06/12/2026 (branch `main`, commit `9feea0d`).

**Método:** cada requisito foi conferido no código (endpoints em `backend/app/api/endpoints`, modelos, regras de domínio, rotas e chaves de recurso do front-end em `frontend/src/shared/config/recursos.ts`). Não foi rodada a suíte de testes nesta conferência.

**Atenção à numeração:** a partir de novembro o projeto adotou a "revisão 2" dos requisitos, e a numeração mudou (margens RF21→RF22, painel RF29→RF30 etc.). Este relatório usa **sempre a numeração do documento enviado**.

## 1. Resumo

| Situação | RF | % dos 29 RF |
| --- | --- | --- |
| Cumprido | 21 | 72% |
| Ajustado ou parcial | 4 | 14% |
| Não implementado | 4 | 14% |

Prioridade **Alta**: 15 de 15 requisitos entregues por completo. Todo o fluxo principal funciona: cadastro de lote, nota por foto, custos, venda com margens, cotação e painel.

O contrato não tem RF28; o documento enviado lista 29 requisitos funcionais.

## 2. Requisitos funcionais

### Cumpridos (21)

| RF | O que foi entregue |
| --- | --- |
| RF01 | Cadastro e login por e-mail e senha, vinculados à propriedade |
| RF03 | Cadastro individual ou em lote, com origem, data, quantidade, peso inicial e custo de aquisição |
| RF04 | Lista, consulta, edição e inativação; saldo, raças, filtros por status e modo |
| RF05 | "Em produção" e "Pronto para venda" pelo usuário; "Parcialmente vendido" e "Vendido" automáticos |
| RF09 | Foto da nota pela câmera ou galeria; fornecedor, data e valor |
| RF10 | Custo com categoria, fornecedor e data, com ou sem nota; foto visível no preenchimento; uma nota gera vários lançamentos |
| RF11 | Categorias livres (criar, renomear, inativar, excluir sem uso), com sugeridas na criação da propriedade |
| RF13 | Custo recorrente (semanal a anual); próximo previsto gerado para confirmação |
| RF14 | Custos previstos, confirmados depois com valor e data efetivos |
| RF15 | "A pagar" (com vencimento) e "Pago"; alertas de vencimento; marcar como pago |
| RF16 | Listar, editar, estornar e excluir custos, notas e categorias, com bloqueio após venda total |
| RF18 | Custo acumulado por registro, detalhado por categoria |
| RF19 | Aba Projeção: saídas por mês (3, 6 ou 12 meses), com previstos e contas a pagar |
| RF20 | Venda total ou parcial por peso vivo ou arrobas, com preço, comprador e despesas |
| RF21 | Margem bruta e líquida por venda e consolidada |
| RF22 | Custo por arroba e ponto de equilíbrio da venda e do saldo |
| RF23 | Listar, editar e estornar vendas, com recálculo |
| RF24 | Registro manual de cotação (data, valor, praça, fonte) |
| RF26 | Comparação da cotação de referência com custo por arroba e ponto de equilíbrio, com alerta quando abaixo |
| RF27 | Simulador de venda (preço, peso, data, despesas) sem gravar nada |
| RF29 | Resumo com cabeças, registros por status, custos do mês, custo por lote, margem e próximos vencimentos |

### Ajustados ou parciais (4)

| RF | Contrato | Entregue | Falta |
| --- | --- | --- | --- |
| RF02 | Logout e recuperação de senha | Logout e renovação de sessão | Recuperação de senha. A tabela existe, mas não há endpoint nem tela (exige serviço de e-mail) |
| RF06 | Atributos livres do registro (nome e valor, vários valores) | Trocado por dados individuais de cada animal (brinco, sexo, raça, nascimento, observação), preenchidos no cadastro. A raça aparece na lista | Atributos livres nome/valor. Edição posterior dos dados do animal e pastos ficaram ocultos |
| RF17 | Pesquisa e filtros por período, fornecedor, categoria, registro e pagamento | Em Custos > Lançamentos: busca por texto (descrição, fornecedor, destino), filtro por categoria, "Vence em até N dias", ordenação, estornados e aba "A pagar" (vencidos e a vencer). Tudo filtrado no navegador | Filtro por **período** e os seletores dedicados de fornecedor, destino e pagamento (ocultos pela chave `filtrosDeCustos`, A9). A API filtra só por registro e estornados |
| RF25 | Histórico de cotações em gráfico, com filtro por período | Histórico em lista, com filtro por período | Gráfico (oculto, previsto como A11) |

### Não implementados (4)

| RF | Requisito | Situação |
| --- | --- | --- |
| RF07 | Movimentações: entrada de animais e baixa por morte ou descarte | Tabela criada no banco, sem endpoint e sem tela. Sem isso, o saldo só diminui por venda |
| RF08 | Pesagens ao longo do tempo | Tabela criada, sem endpoint e sem tela (prioridade Baixa) |
| RF12 | Sugestão de descrição e categoria pelo histórico do fornecedor | Não implementado. Existe só a lista de fornecedores já usados |
| RF30 | Relatórios com exportação CSV ou PDF | Não implementado (prioridade Baixa) |

## 3. Requisitos não funcionais

| RNF | Situação | Evidência ou ressalva |
| --- | --- | --- |
| RNF01 Usabilidade | Cumprido | Linguagem do campo ("arroba", "lote"); fluxos curtos |
| RNF02 Responsividade | Cumprido | Interface mobile-first; sem medição formal em todos os aparelhos |
| RNF03 Acessibilidade | Parcial | Fontes, contraste e áreas de toque tratados no desenho; sem auditoria formal de acessibilidade |
| RNF04 Segurança | Cumprido | Senha com Argon2id, JWT de acesso e renovação em cookie. HTTPS depende da hospedagem na Render (preparada, ver seção 5) |
| RNF05 Isolamento | Cumprido | Propriedade na rota, resposta 404 para quem não é membro, testes de acesso negado |
| RNF06 Imagens (LGPD) | Cumprido, com ajuste | Foto só pela API autenticada, nunca como arquivo público; aviso de LGPD no cadastro. Ajuste: as fotos migraram do disco para o banco (`bytea`) por causa da hospedagem gratuita (ADR 0008) |
| RNF07 Captura | Cumprido | `capture="environment"` e redução para até 1600 px antes do envio |
| RNF09 Integridade | Cumprido | Validação no front-end, no Pydantic e com CHECKs no banco |
| RNF10 Resiliência | Parcial | Mensagem de falta de conexão no cliente HTTP. Rascunho do formulário e reenvio de foto não implementados (oculto, A14) |
| RNF12 Docker | Cumprido | `docker compose` sobe banco, API e front-end (Nginx) |
| RNF13 Manutenibilidade | Cumprido | Camadas (api, application, domain, infrastructure), FastAPI separado do React/TypeScript, 4 migrations Alembic, 8 ADRs |
| RNF14 Extensibilidade | Cumprido | Armazenamento atrás da interface `PhotoStorage` (a troca de disco para banco provou isso). Módulo de extração automática não existe, como previsto |
| RNF17 Compatibilidade | Não verificado | Não há registro de teste em Edge e Safari |

## 4. Regras de negócio

RN01 a RN29 estão implementadas e cobertas por testes de domínio, **exceto** as que dependem de funções não entregues:

| Regra | Situação |
| --- | --- |
| RN03 | Parcial: o saldo considera a quantidade inicial e as vendas; entradas e baixas não existem (RF07) |
| RN15 | Sem efeito prático: não há sugestões (RF12); nada é gravado sem confirmação |
| RN05 | Cumprido e ampliado: correção justificada com autor, data, motivo e valores anteriores |
| RN17 a RN25 | Cumpridos: custo alocado por cabeça, margens, custo por arroba e ponto de equilíbrio |
| RN18 | Ajuste: rendimento de carcaça padrão de 50%, configurável por propriedade (ADR 0007), ainda a validar com o produtor |
| RN26, RN27 | Cumpridos, com ajuste: cotação única também por sub-praça; cotação de referência com aviso de desatualizada após 7 dias |

## 5. Ajustes em relação ao contrato

1. **Numeração dos requisitos** mudou na revisão 2 (seção do início).
2. **Animal por cabeça:** o registro cria um animal para cada cabeça, o que o contrato não previa.
3. **Propriedades e papéis:** um usuário pode ter várias propriedades e declarar ser proprietário ou gestor, com aceite de termo. O contrato previa uma propriedade por usuário e acesso igual para todos.
4. **Status derivado** do saldo, calculado por consulta (ADR 0003).
5. **Fotos no banco** em vez de disco (ADR 0008).
6. **Cotação:** sub-praça opcional, edição e exclusão. No cadastro da venda, o preço sugerido vem da última cotação.
7. **Rendimento de carcaça** de 50% como padrão configurável.
8. **Fuso horário** `America/Sao_Paulo` nas regras de "hoje".

## 6. Entregas além do contrato

- Correção justificada após venda total, com histórico no lote.
- Edição da propriedade e foto de capa.
- Cancelar e "pular desta vez" em previstos e recorrências; alterar próximas ocorrências.
- Simulador com atalhos em Resumo, Mercado e lote, e "Transformar em venda".
- Estorno de venda com devolução dos animais ao saldo.
- Parâmetros da propriedade: rendimento, praça de referência e dias de aviso.
- Pipeline de CI (ruff, pytest, Vitest), 8 ADRs, modelo de dados documentado e `render.yaml`.
- Cerca de 290 funções de teste no back-end e 350 casos no front-end (contagem estática; o status do projeto cita 383 e 417 com os parametrizados).

## 7. Planejado e não entregue (fora do contrato)

Convites e gestão de membros (modelo existe, tela oculta), pastos, ofertas de frigoríficos, troca de senha e edição de perfil, confirmação de e-mail.

## 8. Publicação

O código está preparado para Render e Neon (`render.yaml`, `docs/deploy.md`, migration das fotos). O repositório **não traz prova** de que o deploy foi concluído nem de que o cookie de renovação atravessa o rewrite; esse teste está descrito em `docs/deploy.md` como verificação pendente. Backup fica por conta de `pg_dump` manual (RNF08 não faz parte do contrato enviado).

## 9. Pontos para a apresentação

- **Entregue:** 21 de 29 RF completos e 4 parciais; todos os de prioridade Alta.
- **Fora:** movimentações (RF07), pesagens (RF08), sugestão por fornecedor (RF12) e relatórios (RF30), além da recuperação de senha (parte do RF02).
- **Diferença de desenho:** animal por cabeça e papéis na propriedade, decisões de novembro.
- **Risco aberto:** validar o rendimento de carcaça com o produtor e confirmar o deploy.
