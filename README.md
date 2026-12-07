<p align="center">
  <img src="docs/marketing/img/01-capa.png" alt="Quanto custa cada boi do seu pasto? Registre o rebanho e cada gasto e saiba o lucro antes de fechar negócio." width="100%">
</p>

# Saiba quanto custa cada boi e venda na hora certa

Controle o rebanho, registre cada gasto e compare o seu custo com a cotação do boi gordo. Pare de decidir no olho: decida com números.

<p align="center">
  <a href="https://moschos-pecuaria.onrender.com"><img src="https://img.shields.io/badge/ACESSAR%20O%20SISTEMA-moschos--pecuaria.onrender.com-1f6b3a?style=for-the-badge" alt="Acessar o sistema Mo$chos Pecuária"></a>
</p>

## Acesse agora

O Mo$chos Pecuária está no ar: **[moschos-pecuaria.onrender.com](https://moschos-pecuaria.onrender.com)**. Abra no celular ou no computador, crie a sua conta, cadastre a propriedade e comece a registrar o rebanho e os gastos.

> A hospedagem é gratuita: se o sistema ficou um tempo sem uso, o primeiro acesso pode levar cerca de 1 minuto para carregar. Depois disso, ele responde normalmente.

<p align="center">
  <img src="docs/marketing/img/02-problema.png" alt="O problema: o boleto chega antes do controle, a nota de papel some, ninguém sabe o custo por arroba e a venda sai no olho." width="100%">
</p>

## Cada gasto conta na conta do boi

Um lote leva de 2 a 3 anos do pasto ao frigorífico. Nesse tempo, o dinheiro sai aos poucos, em gastos que ninguém soma: o saco de ração, a dose de vacina, o aluguel do pasto. Registre cada um deles no lote ou no animal e veja o investimento real de cada cabeça.

| Lance cada gasto | Exemplos |
| --- | --- |
| Compra dos animais | aquisição de bezerros e garrotes |
| Ração e suplementos | sal mineral, ração, silagem |
| Medicamentos e vacinas | vermífugo, aftosa, carrapaticida |
| Locação de pasto | aluguel da área onde o gado fica |
| Outros | frete, manutenção, mão de obra e as categorias que você criar |

Com os gastos somados, o sistema mostra quanto custou cada animal e cada lote, quanto custa cada arroba produzida e quanto voltou na venda. Assim você vê o lucro de verdade e descobre qual gasto pesa mais.

<p align="center">
  <img src="docs/marketing/img/03-investimento.png" alt="Investimento e retorno: o custo por animal dividido entre compra, ração, pasto, medicamentos e outros, comparado ao valor recebido na venda e ao lucro por animal." width="100%">
</p>

## O que você ganha

- **Saiba o que tem no pasto.** Cadastre o gado por lote ou por cabeça e veja o saldo de cada lote.
- **Saiba quanto gastou.** Fotografe a nota no celular e lance cada gasto (ração, remédio, pasto) no lote ou no animal certo, na hora da compra.
- **Saiba quanto investiu.** Veja o custo acumulado de cada animal e lote, separado por categoria.
- **Saiba quanto voltou.** Compare o investimento com o valor da venda e veja o custo por arroba, o ponto de equilíbrio e a margem bruta e líquida de cada venda.
- **Saiba quando vender.** Compare a cotação com o seu custo e simule preço, peso e data antes de fechar.
- **Planeje o mês.** Programe os gastos que se repetem e receba o alerta antes do boleto vencer.

## As telas que mais importam

<p align="center">
  <img src="docs/marketing/img/04-painel.png" alt="Tela de resumo: cabeças em estoque, custos do mês, margem estimada, custo acumulado por lote e próximos vencimentos." width="100%">
  <img src="docs/marketing/img/05-custos.png" alt="Tela de custos: foto da nota de papel e lançamento com fornecedor, categoria sugerida, lote, valor e recorrência." width="100%">
  <img src="docs/marketing/img/06-mercado.png" alt="Tela de mercado: cotação do boi gordo em MG comparada ao ponto de equilíbrio do lote, com simulação de venda e lucro estimado." width="100%">
  <img src="docs/marketing/img/07-passos.png" alt="Três passos: registre, acompanhe e decida." width="100%">
</p>

> As telas acima são ilustrações com dados de exemplo

<p align="center">
  <a href="https://moschos-pecuaria.onrender.com"><img src="https://img.shields.io/badge/Experimente%20agora-moschos--pecuaria.onrender.com-1f6b3a?style=for-the-badge" alt="Experimente o Mo$chos Pecuária"></a>
</p>

## Sobre o projeto

| | |
| --- | --- |
| Para quem | Produtor de pecuária de corte familiar e quem gere a propriedade com ele. Pensado para quem tem pouca afinidade com tecnologia e usa o celular no campo. |
| Caso real | Propriedade de cerca de 70 ha e 150 cabeças em Piedade de Ponte Nova (MG), com ciclo de produção de 2 a 3 anos. |
| O que a v1.0 entrega | Acesso e propriedades com papéis e convites, rebanho por lote ou por cabeça, notas fiscais por foto e custos com categorias, recorrência e vencimentos, vendas com margens, cotação do boi gordo com simulação e painel de resumo. |
| O que fica para depois | Cotação automática, leitura da nota por OCR, integração com NF-e, DDA e Open Finance, rateio de custos gerais e modo offline. |
| Tecnologia | React, TypeScript e Vite no front-end; FastAPI, SQLAlchemy, Alembic e PostgreSQL no back-end; Docker e GitHub Actions. |
| Situação | Versão 1.0 concluída e publicada em [moschos-pecuaria.onrender.com](https://moschos-pecuaria.onrender.com) |
| Contexto | Trabalho da disciplina CSI606 Sistemas WEB I, de Hálisson Piovezana |

<br>

## Para quem desenvolve

Para usar o sistema, basta acessar o endereço publicado acima. As seções a seguir são para quem quer rodar ou evoluir o código. Leia docs/arquitetura.md para entender a estrutura e as decisões adotadas. Os requisitos de negócio estão no arquivo Documento-Requisitos-Moschos-Pecuaria.md, que é a fonte oficial do escopo. Decisões de arquitetura ficam registradas em docs/adr. O modelo relacional está em db/, com a validação em docs/db/modelo-de-dados.md. O escopo da entrega v1.0 e o cronograma estão em docs/gestao.

## Execução local

Pré-requisitos: Node.js 22+, pnpm (ou `corepack enable`), Python 3.12+ e Docker.

~~~
cp .env.example .env
docker compose up -d db

cd backend
cp .env.example .env
python -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
alembic upgrade head
uvicorn app.main:app --reload
~~~

As credenciais de desenvolvimento em .env.example (raiz) e backend/.env.example são as mesmas. Se alterar uma, altere a outra.

Em outro terminal:

~~~
cd frontend
cp .env.example .env
pnpm install
pnpm dev
~~~

O front-end abre em http://localhost:5173. O Vite encaminha as rotas da API (`/auth`, `/properties` e `/health`, sem prefixo) para http://localhost:8000 (proxy, ADR 0001), então a API precisa estar no ar para entrar no app; para outra porta, ajuste `API_PROXY_TARGET` em frontend/.env. A API responde em http://localhost:8000/health, a conexão com o banco é verificada em http://localhost:8000/health/db e a documentação interativa fica em http://localhost:8000/docs.

## Docker

~~~
cp .env.example .env
docker compose up --build
~~~

Use sempre `--build` depois de mudar o código ou trocar de branch: sem ele, o compose reaproveita as imagens antigas da API e do app, e as rotas novas respondem 404. Se a porta 8000 já estiver em uso por outro projeto, a API não sobe direito (o container fica sem rede e não acha o host `db`). Nesse caso, defina `API_PORT=8001` no .env da raiz e `API_PROXY_TARGET=http://localhost:8001` em frontend/.env. O compose sobe os três serviços: PostgreSQL, API (que aplica as migrations na subida) e o app, em http://localhost:3000. As fotos das notas ficam no volume privado `fotos-notas` e só saem pela API autenticada (ADR 0006); fora do Docker, ficam em `backend/uploads` (`UPLOAD_DIR`). No app, o Nginx serve as telas e encaminha `/auth`, `/properties` e `/health` à API, na mesma origem (ADR 0001). Se a porta 3000 estiver em uso, defina `WEB_PORT` no .env da raiz. Para mexer no front-end com hot reload, rode o `pnpm dev` local, como na seção anterior. No Linux, se aparecer "permission denied" no socket do Docker, adicione seu usuário ao grupo docker (`sudo usermod -aG docker $USER`) e abra uma nova sessão.

## Verificações

As mesmas verificações rodam no GitHub Actions a cada push em main e develop e em pull requests.

Os testes marcados com `db` usam um PostgreSQL real: o banco `moschos_test` é criado no Postgres do docker compose, com o servidor e as credenciais do `DATABASE_URL` de `backend/.env`, e recriado pela migration a cada execução (outro endereço pode ser informado em `TEST_DATABASE_URL`). Só são pulados localmente quando o banco está fora do ar; com credenciais erradas eles falham. No CI eles sempre rodam.

~~~
cd backend && ruff check . && ruff format --check . && pytest
cd frontend && pnpm test && pnpm build
~~~

## Fluxo de trabalho

O repositório segue Gitflow: main recebe apenas versões entregues, develop integra as novas alterações e cada funcionalidade nasce em feature/nome-curto a partir de develop. As mensagens de commit seguem Conventional Commits (feat, fix, docs, chore, ci, refactor, test).
