# Arquitetura do Mo$chos Pecuária

Data da decisão: 25 de outubro de 2026. Revisado em 11 de novembro de 2026 para a versão revisada 2 dos requisitos e em 15 de novembro de 2026 para a versão 2 do modelo de dados. O escopo está definido no documento de requisitos do repositório, e o modelo de dados, em db/ (validação em docs/db/modelo-de-dados.md).

## Decisão

O sistema é um monólito modular em um único repositório, com dois aplicativos independentes:

- frontend: React, TypeScript e Vite;
- backend: FastAPI, PostgreSQL, SQLAlchemy e Alembic.

O front-end é organizado por domínio de negócio. O back-end usa API, aplicação, domínio e infraestrutura. Essa combinação preserva a familiaridade com MVC, mas retira regras financeiras de controllers e componentes visuais.

~~~mermaid
flowchart LR
  UI[React: páginas e componentes] --> Feature[Feature e adaptador HTTP]
  Feature --> API[FastAPI: endpoint e schema]
  API --> UseCase[Aplicação: caso de uso]
  UseCase --> Domain[Domínio: regras e cálculos]
  UseCase --> Ports[Repositório e armazenamento]
  Ports --> Infra[PostgreSQL e armazenamento de fotos]
~~~

O MVP tem poucos usuários, mas regras importantes de saldo, venda parcial, custo alocado, margem e recorrência. Microserviços acrescentariam complexidade de implantação e transação sem resolver uma necessidade atual.

## MVC e camadas

| Papel | Local | Responsabilidade |
| --- | --- | --- |
| View | frontend/src/features e shared/ui | Interação, acessibilidade e estado de tela |
| Controller | backend/app/api/endpoints | HTTP, autenticação, entrada e resposta |
| Model | domain e infrastructure/database | Regras e persistência |
| Caso de uso | backend/app/application | Coordenação da transação e das regras |

Assim, endpoint não calcula margem, página não conhece PostgreSQL e repositório não contém regra de negócio.

## Estrutura

~~~
moschos-pecuaria/
├── frontend/
│   ├── public/assets/                 # ativos trazidos do protótipo (Figma Make)
│   └── src/
│       ├── app/                       # bootstrap e rotas
│       ├── features/                  # auth, properties, herd, costs, sales...
│       ├── shared/                    # api, config, demo, layout, routing e ui
│       └── styles/                    # estilos por área (acesso, rebanho, custos, vendas)
├── backend/
│   ├── app/
│   │   ├── api/endpoints/             # controllers HTTP
│   │   ├── application/               # casos de uso por domínio
│   │   ├── domain/                    # entidades e regras puras
│   │   ├── infrastructure/database/   # SQLAlchemy e sessão
│   │   ├── infrastructure/repositories/
│   │   └── infrastructure/storage/    # provedor de fotos privado
│   ├── alembic/versions/              # migrations
│   └── tests/
├── db/                              # modelo relacional lógico (.dbml) e SQL gerado
├── docs/                            # arquitetura, ADRs, modelo de dados e gestão
└── docker-compose.yml
~~~

As pastas de domínio no back-end foram criadas para identity, properties, herd, costs, sales e market. Elas permanecem vazias até o respectivo caso de uso ser iniciado, evitando um diretório genérico de serviços.

## Tratamento do protótipo

O protótipo do Figma Make passou por duas versões. A primeira foi transferida de Prototipo Navegável Mo$chos para frontend. Em 21/11/2026, as telas foram substituídas pelo protótipo V2, ajustado aos requisitos v2 e ao modelo de dados (etapas 0 a 6 do prompt de ajustes da interface). A estrutura do projeto Vite, o cliente de API, a configuração, os testes e o CI foram mantidos.

| Conteúdo do V2 (src/legacy) | Destino em frontend/src |
| --- | --- |
| pages/LoginPage | features/auth/pages |
| pages/PropertiesPage, pages/InvitePage, components/PropertyRegistration | features/properties |
| pages/DashboardPage | features/dashboard/pages |
| pages/HerdPage, AnimalFormPage, LotDetailPage; components/LotAnimals, LotMovements, PastureSheet | features/herd |
| pages/CostsPage, PurchasePage; components/PredictedCostModal | features/costs |
| pages/FinancialPage, SalesPage, MarketPage, SettingsPage | features do respectivo domínio |
| components/UI, components/BusinessRules | shared/ui |
| components/AppShell | shared/layout |
| app/navigation (propriedade ativa pela rota) | shared/routing |
| app/data, livestock, corrections, demo-backend, backend-data | shared/demo |
| legacy.css e os estilos da etapa 6 | index.css e styles/ |

A infraestrutura do Figma Make não entrou no projeto: Next.js, Payload CMS, a pasta .figma, AGENTS.md, regras de Git LFS e o formatador oxfmt. O `next/image` virou `<img>`, e os tipos que vinham do Payload estão em shared/demo/types.ts. As versões das dependências do front-end continuam as do projeto.

Os valores das telas continuam sendo dados de demonstração, todos em shared/demo, para preservar a navegação. O app/integration-notes.ts diz onde está cada dado fictício, e os pontos de troca estão marcados com `TODO(integração)` nas telas. Para integrar uma tela, a feature deve declarar contratos em shared/api/contracts, implementar seu adaptador em features/nome-do-dominio/api e usar shared/api/client. Páginas e componentes não devem chamar fetch diretamente. Ao integrar, a leitura de shared/demo é trocada pela resposta da API, e o que sobrar de shared/demo é apagado.

As funções do protótipo que o modelo de dados v2 não sustenta (M1 a M7, por exemplo a confirmação de e-mail e a logo da propriedade) ficam ocultas na integração, conforme o controle de mudanças do escopo.

## Fronteira HTTP

As rotas da API não têm prefixo de versão: /auth, /properties e /health (desde 27/11/2026; antes, /api/v1). O front-end as chama na mesma origem (VITE_API_URL vazio em frontend/.env). No desenvolvimento, o Vite encaminha esses caminhos para http://localhost:8000 (proxy); no Docker, o Nginx do serviço web faz o mesmo. Assim front-end e API ficam na mesma origem, como exige o cookie de renovação SameSite=Strict (ADR 0001). As telas usam caminhos em português (/entrar, /propriedades, /fazenda/...), então não há conflito; a lista de caminhos da API fica em frontend/vite.config.ts e frontend/nginx.conf, que devem ser mantidos iguais. Os endpoints GET /health (API no ar) e GET /health/db (conexão com o PostgreSQL) validam a comunicação.

Os recursos devem respeitar a propriedade como fronteira:

| Domínio | Recursos iniciais |
| --- | --- |
| Acesso | POST auth/register, auth/login, auth/refresh e auth/logout |
| Propriedades | GET/POST properties, GET/PATCH properties/{id} (o PATCH edita nome, município, UF e área; 05/12), PUT properties/{id}/parametros (rendimento de carcaça, praça da cotação e dias de aviso; A2), GET/PUT/DELETE properties/{id}/cover (foto de capa no armazenamento das notas, só para membros; 05/12), membros e convites (aceite em invites/{token}; incluir invites na lista de caminhos da API quando o A5 entrar) |
| Rebanho | GET/POST properties/{id}/records, GET/PATCH/DELETE records/{id}, PUT records/{id}/situacao e records/{id}/ativo (pacote 4); pastos (A3); GET records/{id}/movements, POST records/{id}/movements/entries (entrada: cria um animal por cabeça, com custo de aquisição; só em lote), POST records/{id}/movements/write-offs (baixa por morte ou descarte, com os animais escolhidos quando há dados individuais e a baixa não é do saldo inteiro) e POST records/{id}/movements/{movement_id}/estorno (só baixa; os animais voltam ao saldo) (A4, RF07, RN03, RN32, RN34); pesagens depois |
| Custos | GET/POST categories, PATCH/DELETE categories/{id}, PUT categories/{id}/ativa, GET suppliers, POST purchases (uma compra, um custo por item), GET costs, PATCH costs/{id} e POST costs/{id}/estorno (pacote 5); cada item da compra leva o pagamento (pago ou a pagar com vencimento) e PUT costs/{id}/pagamento muda a situação (A2, RF15); GET/POST planned-costs, PATCH planned-costs/{id}, POST planned-costs/{id}/cancelamento e POST planned-costs/{id}/confirmacao (custos previstos: o previsto é uma linha de custo com natureza "previsto", fora do custo acumulado até a confirmação, que a passa a "realizado" com valor, data e pagamento efetivos; A6, RF14, RN11); o item da compra e o previsto podem levar a recorrência, POST planned-costs/{id}/pulo, GET recurrences, PATCH recurrences/{id} e POST recurrences/{id}/encerramento (a recorrência tem no máximo um previsto pendente; confirmar ou pular gera o seguinte; A7, RF13, RN14); POST invoices (multipart: foto e dados, cria a nota e os custos), GET invoices, GET/PUT invoices/{id}/photo, PATCH e DELETE invoices/{id} (pacote 6); GET cost-projection (previstos pendentes pela data esperada, contas a pagar pelo vencimento e as próximas ocorrências das recorrências ativas, estimadas e não gravadas; os atrasados entram no mês corrente; A8, RF19) |
| Vendas | POST records/{id}/sales (venda total ou parcial, animais escolhidos na ordem de cadastro), GET sales (com o saldo logo depois de cada venda) e GET buyers (pacote 7); PUT sales/{id} e POST sales/{id}/estorno, só em registro que ainda tem saldo (A1, RF24, RN05, RN34); POST records/{id}/sale-simulations (simulação sem gravar: mesmas regras da venda, com os previstos e as recorrências estimadas até a data; A10, RF28, RN29); GET records/{id}/corrections (correções justificadas dos custos e das vendas do registro; A13, RN05); PATCH costs/{id}, POST costs/{id}/estorno, POST purchases, POST invoices, PUT sales/{id} e POST sales/{id}/estorno aceitam `justificativa`, obrigatória em registro todo vendido; ofertas depois (C2) |
| Mercado | POST e GET quotes, PUT e DELETE quotes/{id} (cotação manual com sub-praça opcional; a da mesma data, praça, sub-praça e fonte só é trocada com `substituir`, senão 409 com campo `duplicada`) e GET quotes/reference (a geral mais recente da praça configurada ou, sem ela, a regional, com dias e aviso de desatualizada) (pacote 8); os registros trazem `diferenca_cotacao` e `abaixo_do_equilibrio` (RF27, RN28) |
| Painel | GET summary: cabeças em estoque, registros por status, custos do mês, custo acumulado e margem dos registros ativos e custo por categoria dos registros com saldo (pacote 9, RF30, domain/dashboard/regras.py); a pagar que vencem dentro dos dias de aviso, e os vencidos (A2, RN13); previstos dos próximos 30 dias e os que já chegaram à data (A6, RF14) |

Exceto acesso, convites e a lista das próprias propriedades, todo recurso fica sob /properties/{property_id}/. Uma dependência do FastAPI resolve a propriedade ativa a partir da rota, confere o vínculo do usuário autenticado e entrega ao caso de uso o vínculo com o papel (RN31, RN37). Os repositórios sempre filtram por propriedade, então um id de outra propriedade é tratado como inexistente (404).

Os erros de regra seguem o formato do FastAPI (`detail` com a mensagem) e, quando a causa é um campo do formulário, trazem também `campo` (por exemplo, `identificacao` ou `brinco` num 409). O front-end usa esse campo para mostrar o erro no lugar certo (`ApiError.campo`).

## Regras e integridade

- O saldo de cabeças é derivado dos animais sem venda e sem baixa e nunca fica negativo (RN03).
- Venda e baixa vinculam os animais que saíram, com seleção automática quando nenhum animal tem dados individuais (RN32); o estorno os devolve ao saldo (RN34). Ao editar a quantidade de uma venda, entram os primeiros em estoque ou voltam os últimos da venda (`ajustar_animais`), e a venda continua sendo os primeiros animais. Depois da venda total, editar e estornar ficam travados até a correção justificada (RN05, A13).
- Venda parcial segue a RN17. O custo alocado é gravado na venda e recalculado pela função pura `alocar_custos` (domain/sales/regras.py), que percorre os eventos do registro por data: custos e entradas antes das saídas no mesmo dia, e a venda que zera o saldo leva o custo restante. Lançar, editar ou estornar um custo, registrar uma venda e mudar a aquisição ou a formação do registro chamam o recálculo na mesma transação (ADR 0004).
- Cotações (RN26 a RN28): praça, sub-praça e fonte são comparadas sem diferença de maiúsculas e espaços (domain/market/regras.py); a sub-praça vazia é a cotação geral. A cotação de referência é a geral mais recente da praça configurada na propriedade (`praca_padrao`, padrão Minas Gerais) ou, sem nenhuma, a regional mais recente, e é tratada como desatualizada com mais de 7 dias. Editar para a chave de outra cotação também pede confirmação, e a outra sai. A comparação de cada registro é a cotação menos o ponto de equilíbrio do saldo, calculada na API.
- Só a decisão do produtor ("Em produção" ou "Pronto para venda") é gravada, na coluna `situacao_producao`. "Parcialmente vendido", "Vendido" e "Encerrado" (saldo zero sem venda, isto é, todos os animais baixados) são calculados a partir do saldo e das vendas não estornadas, por consulta ou view, de modo que o estorno de uma venda não perde a decisão original (RN02).
- Custo previsto não entra no custo acumulado; custo realizado entra mesmo a pagar.
- Venda total bloqueia edição sem justificativa registrada (RN05). A correção justificada (A13, domain/correcoes/regras.py e app/application/correcoes.py) vale para editar e estornar custo e venda e para lançar custo novo; grava `correcao_justificada` com o autor, a ação e os valores de antes na mesma transação da mudança, e o custo alocado é recalculado como em qualquer edição.
- A margem do MVP é sobre custos diretos, como definido nas RN20 a RN22.
- Valores monetários usam Decimal no back-end e NUMERIC no PostgreSQL; float é proibido.
- O banco é criado e alterado somente por migrations Alembic. Toda mudança estrutural gera uma migration, e o .dbml em db/ é atualizado junto, com o .sql regerado por `dbml2sql`. O .dbml e o .sql servem de referência e diagrama; a aplicação não os executa.
- Regras simples de valor ficam também em CHECKs no banco, com nomes no padrão `ck_<tabela>_<regra>`, abreviando a tabela quando o nome é longo (`ck_registro_*`, `ck_movimentacao_*`). Nos modelos SQLAlchemy, o `naming_convention` do `MetaData` nomeia índices e chaves, e cada CHECK recebe o nome do .dbml com `conv()`. O animal só pode apontar para um registro da mesma propriedade (chave estrangeira composta); as demais ligações entre propriedades são verificadas na aplicação, com teste.
- Valores enumerados são gravados como `varchar` com CHECK, usando `Enum(..., native_enum=False, create_constraint=True)` no SQLAlchemy. Incluir um valor novo exige uma migration escrita à mão, pois o Alembic não detecta mudança em CHECK.
- Datas e horas de registro usam `timestamptz` (`DateTime(timezone=True)`); datas de negócio usam `date`.
- O "hoje" das regras de negócio (compra não futura, previsto futuro, vencimentos, custo acumulado, Resumo do mês) é o dia no fuso do produtor, `America/Sao_Paulo`, configurável em `FUSO_HORARIO`. Ele sai de uma função só, `hoje()` em app/core/datas.py, usada pelos endpoints, pelas consultas (parâmetro calculado a cada execução, no lugar do `CURRENT_DATE` do banco) e pelos testes. Em UTC o dia vira às 21h de Brasília, o que aceitava compra com data de amanhã e recusava previsto de amanhã. Timestamps de registro continuam em UTC. No front-end, `hojeIso` usa a data local do navegador, que para o produtor no Brasil é o mesmo dia.
- Estornos preservam o histórico: custos (`estornado_em`), vendas e baixas (`estornada_em`) recebem a data do estorno em vez de serem apagados, e o estorno de venda ou de baixa devolve os animais ao saldo (RN34).

## Segurança e armazenamento

Senhas devem usar hash forte; tokens e autorização ficam no módulo core. As fotos das notas passam pela interface `PhotoStorage` (infrastructure/storage/fotos.py), com a implementação `LocalPhotoStorage` gravando em `UPLOAD_DIR`, que no Docker é o volume `fotos-notas`. O tipo da imagem é conferido pelo conteúdo (JPEG, PNG ou WebP), o nome do arquivo é gerado pelo servidor e a foto só sai pelo endpoint autenticado da propriedade. O front-end reduz a foto para no máximo 1600 px em JPEG antes do envio (RNF07). O banco guarda a chave da imagem, não uma URL pública. O adaptador em infrastructure/storage envia e lê fotos somente após a API autenticada autorizar o usuário e a propriedade. Nesta entrega a implementação é um diretório local privado, fora da pasta pública. Essa fronteira permite trocar por um provedor em nuvem (por exemplo, Vercel Blob privado) sem alterar os casos de uso (RNF14).

OCR e cotação automática continuam fora do MVP. Quando existirem, serão adaptadores chamados pela aplicação, nunca dependências diretas de páginas ou regras de domínio.

## Sequência para novas funcionalidades

1. Definir o contrato de entrada e saída.
2. Implementar regra no domínio e caso de uso em application.
3. Criar migration, repositório e endpoint.
4. Criar adaptador da feature no front-end.
5. Substituir o dado de demonstração depois que o endpoint estiver validado.
6. Testar regra e endpoint.

## Testes

- Domínio: pytest puro, sem banco, com os exemplos numéricos do documento de requisitos.
- API: pytest com TestClient. Todo endpoint tem um teste de acesso negado a outra propriedade.
- Front-end: Vitest e Testing Library para componentes com lógica de tela (RNF15).
- O CI roda todas as suítes em cada push e pull request.
