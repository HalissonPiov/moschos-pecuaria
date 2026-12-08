# Relatório de Conformidade — Mo$chos Pecuária v1.0

Comparação entre o **Documento de Requisitos enviado** (contrato, numeração RF01 a RF30) e o que está no repositório em 08/12/2026 (branch `feature/fechamento-de-conformidade`, a partir da `main` no commit `5343804`). A versão anterior deste relatório, de 06/12/2026 (commit `9feea0d`), apontava 21 RF cumpridos, 4 parciais e 4 não implementados.

**Método:** cada requisito foi conferido no código (endpoints em `backend/app/api/endpoints`, modelos, regras de domínio, rotas e chaves de recurso do front-end em `frontend/src/shared/config/recursos.ts`). Nesta conferência foram rodadas as suítes: 480 testes no back-end (pytest) e 458 no front-end (Vitest), todos passando, e a verificação de tipos do front-end (`tsc`).

**Atenção à numeração:** a partir de novembro o projeto adotou a "revisão 2" dos requisitos, e a numeração mudou (margens RF21→RF22, painel RF29→RF30 etc.). Este relatório usa **sempre a numeração do documento enviado**.

## 1. Resumo

| Situação | RF | % dos 29 RF |
| --- | --- | --- |
| Cumprido | 28 | 97% |
| Ajustado | 1 | 3% |
| Não implementado | 0 | 0% |

Prioridade **Alta**: 15 de 15 requisitos entregues por completo. Todo o fluxo principal funciona: cadastro de lote, nota por foto, custos, venda com margens, cotação e painel. A etapa de conformidade (07 e 08/12) entregou os oito requisitos que faltavam ou estavam parciais: RF02, RF07, RF08, RF12, RF17, RF25 e RF30, além do ajuste do RF06.

O contrato não tem RF28; o documento enviado lista 29 requisitos funcionais.

## 2. Requisitos funcionais

### Cumpridos (28)

| RF | O que foi entregue |
| --- | --- |
| RF01 | Cadastro e login por e-mail e senha, vinculados à propriedade |
| RF02 | Logout, renovação de sessão e recuperação de senha: `POST /auth/forgot-password` e `/auth/reset-password`, token de uso único guardado só como hash e válido por 60 minutos, e-mail pela API HTTP do Brevo (ou SMTP) |
| RF03 | Cadastro individual ou em lote, com origem, data, quantidade, peso inicial e custo de aquisição |
| RF04 | Lista, consulta, edição e inativação; saldo, raças, filtros por status e modo |
| RF05 | "Em produção" e "Pronto para venda" pelo usuário; "Parcialmente vendido" e "Vendido" automáticos |
| RF07 | Entrada de animais (com custo de aquisição e dados de cada animal) e baixa por morte ou descarte, com escolha dos animais, estorno da baixa, abas Movimentações e Histórico e perda explícita no resumo do lote |
| RF08 | Pesagens por animal (data não futura, só animal em estoque), com exclusão; o peso atual é a última pesagem e alimenta as arrobas e o custo por @ do saldo |
| RF09 | Foto da nota pela câmera ou galeria; fornecedor, data e valor |
| RF10 | Custo com categoria, fornecedor e data, com ou sem nota; foto visível no preenchimento; uma nota gera vários lançamentos |
| RF11 | Categorias livres (criar, renomear, inativar, excluir sem uso), com sugeridas na criação da propriedade |
| RF12 | Na compra, o cartão "Usar sugestão" traz descrição e categoria do último custo realizado do fornecedor; nada é gravado sem confirmação |
| RF13 | Custo recorrente (semanal a anual); próximo previsto gerado para confirmação |
| RF14 | Custos previstos, confirmados depois com valor e data efetivos |
| RF15 | "A pagar" (com vencimento) e "Pago"; alertas de vencimento; marcar como pago |
| RF16 | Listar, editar, estornar e excluir custos, notas e categorias, com bloqueio após venda total |
| RF17 | Em Custos > Lançamentos: busca por texto, filtros por período, fornecedor, categoria, destino e situação de pagamento, "Vence em até N dias", ordenação, estornados e aba "A pagar" |
| RF18 | Custo acumulado por registro, detalhado por categoria |
| RF19 | Aba Projeção: saídas por mês (3, 6 ou 12 meses), com previstos e contas a pagar |
| RF20 | Venda total ou parcial por peso vivo ou arrobas, com preço, comprador e despesas |
| RF21 | Margem bruta e líquida por venda e consolidada |
| RF22 | Custo por arroba e ponto de equilíbrio da venda e do saldo |
| RF23 | Listar, editar e estornar vendas, com recálculo |
| RF24 | Registro manual de cotação (data, valor, praça, fonte) |
| RF25 | Histórico de cotações em lista e em gráfico (uma série por praça e sub-praça), com filtro por período |
| RF26 | Comparação da cotação de referência com custo por arroba e ponto de equilíbrio, com alerta quando abaixo; ajuda "Como calculamos" com exemplo |
| RF27 | Simulador de venda (preço, peso, data, despesas) sem gravar nada |
| RF29 | Resumo com cabeças, registros por status, custos do mês, custo por lote, margem e próximos vencimentos |
| RF30 | Relatórios de custos e margens por registro e por período, com prévia em tela e exportação em CSV (ponto e vírgula, BOM, compatível com o Excel em português) e PDF |

### Ajustado (1)

| RF | Contrato | Entregue | Diferença |
| --- | --- | --- | --- |
| RF06 | Atributos livres do registro (nome e valor, vários valores) | Dados individuais de cada animal (brinco, sexo, raça, nascimento, observação), cadastro animal por animal, edição do animal e em massa, pastos e observações do lote (até 1000 caracteres) | As características livres nome/valor foram retiradas em 08/12 (migration 0006) em favor das observações do lote; é decisão de produto, não pendência técnica |

## 3. Requisitos não funcionais

| RNF | Situação | Evidência ou ressalva |
| --- | --- | --- |
| RNF01 Usabilidade | Cumprido | Linguagem do campo ("arroba", "lote"); fluxos curtos |
| RNF02 Responsividade | Cumprido | Interface mobile-first; sem medição formal em todos os aparelhos |
| RNF03 Acessibilidade | Cumprido com ressalva | Auditoria feita em 08/12 no navegador, em desktop e em 375 px, sobre as telas principais: fundo e texto com contraste mínimo de 4,5:1, áreas de toque de pelo menos 44 px (botão de voltar, favorito, etiquetas de saldo e de cotação corrigidos), sem rolagem horizontal. Ressalva: rótulos auxiliares de 11 px permanecem e não houve teste com leitor de tela |
| RNF04 Segurança | Cumprido | Senha com Argon2id, JWT de acesso e renovação em cookie. HTTPS depende da hospedagem na Render (preparada, ver seção 5) |
| RNF05 Isolamento | Cumprido | Propriedade na rota, resposta 404 para quem não é membro, testes de acesso negado |
| RNF06 Imagens (LGPD) | Cumprido, com ajuste | Foto só pela API autenticada, nunca como arquivo público; aviso de LGPD no cadastro. Ajuste: as fotos migraram do disco para o banco (`bytea`) por causa da hospedagem gratuita (ADR 0008) |
| RNF07 Captura | Cumprido | `capture="environment"` e redução para até 1600 px antes do envio |
| RNF09 Integridade | Cumprido | Validação no front-end, no Pydantic e com CHECKs no banco |
| RNF10 Resiliência | Cumprido | Mensagem de falta de conexão; faixa de conexão (online/offline); rascunho da compra guardado no aparelho por propriedade, com pergunta ao voltar; falha de rede no envio da nota mantém foto e dados e oferece "Enviar a foto de novo" sem duplicar o lançamento. Verificado no navegador |
| RNF12 Docker | Cumprido | `docker compose` sobe banco, API e front-end (Nginx) |
| RNF13 Manutenibilidade | Cumprido | Camadas (api, application, domain, infrastructure), FastAPI separado do React/TypeScript, 8 migrations Alembic, 8 ADRs |
| RNF14 Extensibilidade | Cumprido | Armazenamento atrás da interface `PhotoStorage` (a troca de disco para banco provou isso). Módulo de extração automática não existe, como previsto |
| RNF17 Compatibilidade | Não verificado | Só foi possível usar um navegador baseado em Chromium (o mesmo motor do Chrome e do Edge). Edge, Safari e Firefox não foram testados; roteiro manual na seção 8 |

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
- 480 testes no back-end e 458 no front-end, todos passando em 08/12.
- Etapa de conformidade: recuperação de senha por e-mail, pesagens, relatórios CSV e PDF, movimentações, sugestão por fornecedor, gráfico de cotações, filtros de custos, rascunho da compra e ajuda de cotação.

## 7. Planejado e não entregue (fora do contrato)

Convites e gestão de membros (modelo existe, tela oculta), ofertas de frigoríficos, troca de senha (com a pessoa logada) e edição de perfil, confirmação de e-mail.

## 8. Publicação

O código está preparado para Render e Neon (`render.yaml`, `docs/deploy.md`, migration das fotos). O repositório **não traz prova** de que o deploy foi concluído nem de que o cookie de renovação atravessa o rewrite; esse teste está descrito em `docs/deploy.md` como verificação pendente. Backup fica por conta de `pg_dump` manual (RNF08 não faz parte do contrato enviado).

Roteiro manual de compatibilidade (RNF17), a ser feito em Edge, Safari (macOS ou iOS) e Firefox: (1) entrar e sair; (2) cadastrar um lote; (3) lançar uma compra com foto da nota pela câmera ou galeria; (4) registrar uma venda e conferir as margens; (5) abrir Mercado e conferir o gráfico; (6) baixar um relatório em CSV e em PDF; (7) repetir em 375 px de largura. Registrar o resultado de cada passo por navegador.

## 9. Pontos para a apresentação

- **Entregue:** 28 de 29 RF completos e 1 ajustado por decisão (RF06); todos os de prioridade Alta.
- **Não funcional:** resiliência (RNF10) cumprida; acessibilidade (RNF03) auditada com uma ressalva; compatibilidade (RNF17) ainda sem teste em Edge, Safari e Firefox.
- **Diferença de desenho:** animal por cabeça e papéis na propriedade, decisões de novembro.
- **Risco aberto:** validar o rendimento de carcaça com o produtor, confirmar o deploy (incluindo o envio de e-mail pelo Brevo na Render) e testar nos outros navegadores.
