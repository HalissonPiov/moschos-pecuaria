# Resultados — Mo$chos Pecuária

## 1. Empresa escolhida

Propriedade rural familiar de pecuária de corte em Piedade de Ponte Nova (MG), com cerca de 70 hectares e aproximadamente 150 cabeças de gado. O ciclo produtivo completo dura, em média, 3 anos. A gestão é feita pelo produtor e por familiares (4 pessoas), com baixa afinidade com tecnologia e uso provável a partir do celular.

## 2. Problema identificado

- O controle de custos depende da memória do produtor, de notas fiscais em papel e de boletos acompanhados pelo DDA.
- O controle é reativo: o custo só é percebido quando o boleto já existe, e não há planejamento de gastos futuros.
- Não há rastreabilidade: a nota em papel se perde e o boleto pode não identificar o que foi comprado.
- Não se sabe o custo real de cada lote nem o custo por arroba produzida.
- A decisão de venda se apoia na observação visual do animal e no acompanhamento informal da cotação do boi gordo, sem comparação com o custo acumulado.

## 3. Solução desenvolvida

O **Mo$chos Pecuária** é um sistema web responsivo de gestão de estoque e finanças da pecuária de corte. Ele substitui o controle informal por um registro estruturado de lotes, custos e vendas, e responde a quatro perguntas: o que eu tenho, quanto gastei, quanto custa cada arroba e quando vender.

- **Rebanho:** cadastro de lotes ou animais individuais, com um animal por cabeça, saldo, status, pesagens, entradas e baixas.
- **Custos:** lançamento por categoria no momento da compra, com foto da nota em papel; custos recorrentes, previstos e a pagar, com alertas de vencimento.
- **Vendas:** venda total ou parcial, com margem bruta e líquida, custo por arroba e ponto de equilíbrio.
- **Mercado:** histórico da cotação do boi gordo, comparação com o ponto de equilíbrio de cada lote e simulador de venda.
- **Resumo e relatórios:** painel com estoque, custos do mês, margem e próximos vencimentos; relatórios em CSV e PDF.
- **Acesso:** várias propriedades por usuário, com papéis de proprietário ou gestor, e dados isolados por propriedade.

Tecnologias: React e TypeScript no front-end; FastAPI e PostgreSQL no back-end; Docker; publicação na Render.

## 4. Apresentação e utilização da aplicação

- Vídeo de demonstração: <https://www.youtube.com/watch?v=ct5vnl3f1w4> 
- Sistema publicado: <https://moschos-pecuaria.onrender.com>

## 5. Requisitos implementados

Detalhes da implementação dos requisitos em [Relatório de Conformidade](gestao/relatorio-conformidade-requisitos.md).
- Requisitos Funcionais: 28 foram cumpridos 28 e 1 foi ajustado
- Requisitos Não Funcionais: todos cumpridos

## 6. Resultados da avaliação de UX

### 6.1 Perfil dos participantes

Pessoas com domínio mínimo de tecnologia, que trabalham na pecuária ou convivem com o meio pecuário.

### 6.2 Tarefas realizadas

Os participantes executaram as atividades básicas do sistema:

- Cadastro de animais;
- Acompanhamento dos dados do rebanho;
- Registro de notas e custos;
- Simulação de vendas.

### 6.3 Dificuldades encontradas

- Entender o fluxo inicial de uso do sistema, depois de entrar e acessar a propriedade.
- Encontrar funcionalidades que ficam dentro de um menu.
- Ler algumas informações, por causa do tamanho da fonte.
- Entender o significado de alguns valores da parte de finanças.

### 6.4 Sugestões de melhoria

- Navegação mais fácil.
- Fontes mais legíveis.
- Anexar o documento GTA (Guia de Trânsito Animal) no cadastro de animais.
- Registrar a compra pelo valor por arroba, e não apenas pelo valor total do animal.

### 6.5 Ajustes implementados após os testes

| Dificuldade ou sugestão | Ajuste feito |
| --- | --- |
| Fluxo inicial e funcionalidades escondidas em menu | Atalhos centralizados na aba Resumo |
| Leitura das informações | Fontes maiores e layouts com mais destaque |
| Significado dos valores de finanças | Explicações em forma de narrativa (*storytelling*) sobre alguns números e como são calculados |
| Documento GTA no cadastro de animais | Etapa Documentação para anexar a GTA (imagem, PDF ou XML) no cadastro do lote e na venda |

## 7. Principais desafios encontrados

- **Principal:** integração com uma API pública para retorno da cotação atualizada do boi gordo (requisito que não estava no escopo inicial do projeto, mas era muito desejável essa funcionalidade).
- APIs públicas que retornassem dados sobre a cotação do arroba em regiões do país para serem integradas ao sistema
- Esforço para um entendimento mais amplo do negócio com o cliente, expandindo e atendendo a demandas específicas

## 8. Melhorias futuras

- **Insights com IA:** usar inteligência artificial para analisar os dados da propriedade, gerar insights e sugerir decisões.
- **Mapa de cotações:** mostrar um mapa com a cotação atualizada da arroba nas regiões de Minas Gerais e do Brasil.
- **Chatbot:** permitir a interação com o sistema por mensagens.
- **Bot no WhatsApp:** receber mensagens de áudio, transcrevê-las para texto e, a partir delas, registrar dados ou responder perguntas de forma prática.
- **Identificação eletrônica dos animais:** integrar o sistema às tags de identificação dos animais, para um controle mais eficiente e inteligente do rebanho.
