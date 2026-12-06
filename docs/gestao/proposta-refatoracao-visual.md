# Proposta de refatoração visual — Mo$chos Pecuária como produto

| Item | Valor |
| --- | --- |
| Versão | 0.1 — 06/12/2026 (proposta, ainda não aprovada para execução) |
| Situação | Fora do escopo da v1.0. Entra numa expansão do projeto voltada a transformar o sistema em produto de mercado |
| Base | Auditoria de interface de 05/12/2026 (resumo na seção 3), Documento-Requisitos-Moschos-Pecuaria.md, escopo.md, plano-ampliacao.md e os tokens de `frontend/src/index.css` |
| Como usar | Um pacote por vez, na ordem da seção 5. Cada pacote vira uma branch `feature/`, segue a DoD do escopo.md (seção 7) e os critérios da seção 6 deste documento. Ao fim de cada pacote, atualizar a seção 5 e o 00-status-atual.md |

## 1. Objetivo

Hoje, o sistema atende quem já conhece os termos e o fluxo. Para virar produto, precisa ser entendido por produtores e gestores de perfis variados, inclusive os com pouca intimidade com tecnologia, que usam o celular no campo, muitas vezes no sol e com pouco tempo.

A meta é que, ao abrir o app, a pessoa saiba em poucos segundos:

1. **o que precisa fazer hoje** (contas vencendo, cotação desatualizada, lote com prejuízo);
2. **se está ganhando ou perdendo** em cada lote;
3. **o que cada número significa**, sem precisar conhecer o termo técnico.

## 2. O que não muda

- **Identidade visual:** paleta (verde, areia, marinho, creme), fontes (Barlow Semi Condensed nos títulos e Inter no corpo), formato de folha nos cantos e a marca.
- **Regras de negócio e cálculos:** RN17 a RN25, custo alocado, margens e ponto de equilíbrio.
- **API, rotas e modelo de dados.** A refatoração é só de front-end.
- **Funções existentes:** nenhuma tela perde ação.

## 3. Diagnóstico

A auditoria de 05/12/2026 corrigiu problemas de dimensionamento, alinhamento e responsividade: texto com menos de 11 px, alvos de toque pequenos e rolagem horizontal. Também criou tokens de raio e cor. O que ficou é de **hierarquia e linguagem**, e pede redesenho, não ajuste:

| Problema | Exemplo no sistema atual | Efeito para o usuário |
| --- | --- | --- |
| Texto pequeno e uniforme | A maior parte do conteúdo tem 12 px; rótulo, valor e nota têm pesos parecidos | O olho não sabe por onde começar; leitura cansativa no celular |
| Informação crítica em texto de apoio | "Vender agora dá prejuízo" aparece em vermelho de 12 px, no fim da linha do Custo por lote | Decisão importante passa despercebida |
| Jargão sem explicação | "@", "ponto de equilíbrio", "margem líquida sobre custos diretos", "parcial", "rendimento de carcaça" | Quem não é do ramo financeiro não entende os números |
| Tela inicial sem prioridade | O Resumo abre com indicadores; contas vencendo e avisos de cotação ficam espalhados | O usuário não sabe o que fazer primeiro |
| Tabelas densas | Vendas e Custos no desktop têm 8 colunas | Difícil comparar e achar o que importa |
| Cor como única pista em alguns pontos | Segmentos de status e valores positivos e negativos | Prejudica daltônicos e a leitura no sol |

## 4. Princípios de design

1. **Uma pergunta por bloco.** Cada cartão responde a uma pergunta em linguagem simples ("Quanto gastei este mês?"), com o número em destaque e uma frase de contexto.
2. **O mais importante maior e primeiro.** Valor > rótulo > nota. O tamanho segue a importância, não a ordem do código.
3. **Ação ao lado do aviso.** Todo alerta traz o botão que o resolve ("Marcar como pago", "Registrar cotação").
4. **Cor nunca sozinha.** Situações boas e ruins usam cor, ícone e palavra ao mesmo tempo.
5. **Termo técnico sempre com tradução.** O termo dos requisitos continua, para não romper com o domínio, mas acompanhado de uma explicação curta e acessível.
6. **Celular primeiro.** Projetar em 390 px e ampliar. Alvos de 48 px, corpo de 16 px e contraste AA (4,5:1) também em fundos escuros.
7. **Menos escolhas por tela.** Uma ação principal por tela; as secundárias, discretas.

## 5. Pacotes

Estimativas iniciais, a revisar depois do primeiro pacote, como no cronograma.md (seção 8).

| Ordem | Pacote | Entrega | Estimativa | Branch sugerida | Situação |
| --- | --- | --- | --- | --- | --- |
| 1 | V1 Escala tipográfica e hierarquia | Tokens de texto e aplicação nos componentes base | 6 h | feature/escala-tipografica | Proposta |
| 2 | V2 Resumo "Hoje na fazenda" | Bloco de prioridades no topo do Resumo | 5 h | feature/resumo-prioridades | Proposta |
| 3 | V3 Situação do lote | Faixa de situação (semáforo) no Rebanho, no detalhe do lote e no Resumo | 5 h | feature/situacao-do-lote | Proposta |
| 4 | V4 Linguagem e ajuda contextual | Glossário, botão "O que é isso?" e revisão de textos | 6 h | feature/ajuda-contextual | Proposta |
| 5 | V5 Listas em cartões e formulários guiados | Vendas e Custos em cartões legíveis; formulários com exemplos e passos | 8 h | feature/listas-e-formularios | Proposta |
| 6 | V6 Validação com usuários | Teste de usabilidade com 5 usuários de perfis diferentes e ajustes | 6 h | feature/ajustes-usabilidade | Proposta |
| | **Total** | | **36 h** | | |

### 5.1 V1 — Escala tipográfica e hierarquia

- Criar tokens de texto em `:root`, ao lado dos de raio e cor:

  | Token | Celular | Desktop | Uso |
  | --- | --- | --- | --- |
  | `--text-xs` | 12 px | 12 px | Selos e metadados |
  | `--text-sm` | 14 px | 13 px | Rótulos e notas |
  | `--text-md` | 16 px | 15 px | Corpo e itens de lista |
  | `--text-lg` | 20 px | 20 px | Título de cartão |
  | `--text-xl` | 28 px | 32 px | Valor principal do cartão |
  | `--text-display` | 40 px | 56 px | Título da página |

- Trocar os tamanhos fixos (`font-size: 12px` e semelhantes) pelos tokens, por componente: cartões de indicador, listas, tabelas, formulários e navegação.
- Padronizar o cartão de indicador: rótulo (`--text-sm`, cor `--muted`), valor (`--text-xl`, peso 700) e nota (`--text-sm`).
- Reduzir o peso visual de rótulos em caixa alta (`.eyebrow`) e usá-los só para agrupar seções.
- Garantir contraste AA no herói marinho do detalhe do lote: hoje há notas com transparência de 0,48.

### 5.2 V2 — Resumo "Hoje na fazenda"

- Novo bloco no topo do Resumo com até 3 prioridades, por ordem de urgência:
  1. contas vencidas ou que vencem nos dias de aviso (RN13);
  2. lotes cuja cotação de referência está abaixo do ponto de equilíbrio do saldo (RN28);
  3. cotação de referência desatualizada (RN27) ou ausente;
  4. custos previstos que chegaram à data (RN11).
- Cada item tem ícone, frase curta e botão de ação. Exemplo: "Proteinado vence em 10/12 · R$ 200,00 · [Marcar como pago]".
- Sem pendências, uma mensagem positiva: "Tudo em dia hoje."
- Os indicadores descem para logo abaixo, sem mudança de cálculo.
- Fonte dos dados: os mesmos endpoints que o Resumo já usa. A ordenação é só de apresentação.

### 5.3 V3 — Situação do lote

- Faixa de situação em cada lote com saldo, calculada com os números que a API já devolve (custo por arroba, ponto de equilíbrio do saldo e cotação de referência):

  | Situação | Cor e ícone | Frase |
  | --- | --- | --- |
  | Cotação acima do equilíbrio | Verde, seta para cima | "Vender hoje: lucro estimado de R$ X por arroba" |
  | Cotação perto do equilíbrio (faixa a definir, por exemplo ±2%) | Areia, traço | "Vender hoje: empate, sem lucro nem prejuízo" |
  | Cotação abaixo do equilíbrio | Vermelho, seta para baixo | "Vender hoje: prejuízo estimado de R$ X por arroba" |
  | Sem cotação ou sem peso | Cinza, interrogação | "Registre a cotação (ou o peso) para ver a situação" |

- Mostrar a faixa no cartão do Rebanho, no topo do detalhe do lote e no Custo por lote do Resumo.
- Botão "Simular venda" ao lado da faixa, quando o simulador estiver ligado.
- Decisão a tomar antes do pacote: o tamanho da faixa de empate entra como parâmetro da propriedade ou como valor fixo.

### 5.4 V4 — Linguagem e ajuda contextual

- Componente `<Termo>`: o termo do requisito sublinhado e um botão "O que é isso?", que abre uma explicação de uma ou duas frases com um exemplo em números.
- Glossário inicial (a revisar com o Documento de Requisitos):

  | Termo | Explicação proposta |
  | --- | --- |
  | Arroba (@) | 15 kg de carcaça. É a unidade usada para vender o boi. |
  | Ponto de equilíbrio | O preço mínimo por arroba para a venda não dar prejuízo. |
  | Custo por arroba | Quanto cada arroba do lote custou até agora. |
  | Margem líquida | O que sobrou da venda depois de tirar o custo do lote e as despesas da venda. |
  | Sobre custos diretos | Considera só os custos lançados no lote, não os gerais da fazenda. |
  | Parcial | O lote ainda tem animais; o resultado final muda com as próximas vendas. |
  | Rendimento de carcaça | A parte do peso vivo que vira carne. Com 50%, um boi de 500 kg rende 250 kg. |

- Revisar textos de botões e estados vazios: verbo no infinitivo, sem siglas e com o próximo passo ("Nenhum lote ainda. Cadastre o primeiro para acompanhar o custo.").
- Reaproveitar a seção "Como calculamos" de Configurações como glossário completo.

### 5.5 V5 — Listas em cartões e formulários guiados

- Vendas e Custos: no desktop, manter a tabela só para quem quiser ("Ver como tabela"). O padrão passa a ser cartões com o valor principal em destaque e no máximo 4 dados visíveis; o resto fica no detalhe.
- Valores com algarismos de largura fixa (`tabular-nums`) e alinhados à direita.
- Formulários (Registrar compra, Registrar venda, Cadastrar no rebanho):
  - rótulo sempre visível, exemplo de preenchimento e unidade no campo;
  - erro ao lado do campo, dizendo como corrigir;
  - passos numerados nos fluxos longos, com revisão antes de salvar (Registrar compra já segue esse modelo).
- Campos numéricos com teclado numérico no celular (`inputmode="decimal"`).

### 5.6 V6 — Validação com usuários

- Teste com 5 pessoas de perfis diferentes: produtor com pouca familiaridade com tecnologia, gestor, funcionário de campo, contador e um usuário sem relação com pecuária.
- Tarefas do roteiro:
  1. descobrir o que precisa ser feito hoje;
  2. dizer se vale vender um lote agora;
  3. registrar uma compra com nota;
  4. explicar o que é o ponto de equilíbrio.
- Medir a taxa de sucesso, o tempo por tarefa e os pontos de dúvida. Os ajustes saem dessas observações.

## 6. Critérios de aceitação

Valem para todos os pacotes, além da DoD do escopo.md:

- Nenhum cálculo, regra ou chamada de API alterados. Testes de domínio e de integração inalterados e passando.
- Testes de tela atualizados só onde o texto mudou, com o motivo no commit.
- Em 390, 768, 1024 e 1280 px: sem rolagem horizontal, corpo de pelo menos 14 px no celular, alvos de pelo menos 44 px e contraste AA.
- Nenhuma informação transmitida só por cor.
- Termos dos requisitos mantidos, com a explicação ao lado (V4).
- Conferência visual antes e depois, registrada no pacote.

## 7. Indicadores de produto

Para acompanhar depois da publicação:

| Indicador | Como medir | Meta inicial |
| --- | --- | --- |
| Sucesso nas tarefas do roteiro (V6) | Teste de usabilidade | 4 de 5 usuários em cada tarefa |
| Tempo até a primeira compra registrada | Do cadastro ao primeiro custo | Menos de 10 minutos |
| Uso da ajuda contextual | Aberturas de "O que é isso?" por sessão | Cair com o tempo, sinal de aprendizado |
| Retorno semanal | Usuários que voltam na semana seguinte | A definir na publicação |

## 8. Riscos

| Risco | Efeito | Resposta |
| --- | --- | --- |
| Textos novos divergirem dos requisitos | Inconsistência com a documentação e a avaliação acadêmica | Manter o termo do requisito e só acrescentar a explicação; revisar o glossário com o Documento de Requisitos |
| Escala de texto maior quebrar layouts densos | Regressões em tabelas e cartões | Aplicar por componente, com a varredura automática da auditoria (fonte, alvo e overflow) a cada pacote |
| Faixa de empate (V3) mal calibrada | Situação "empate" pouco útil ou enganosa | Começar como parâmetro configurável e validar no V6 |
| Testes de tela dependentes de texto | Retrabalho em cada pacote | Preferir consultas por papel e rótulo acessível ao atualizar os testes |
| Esforço maior que o estimado | Atraso da expansão | Medir o V1 e reestimar o restante, como no cronograma.md |

## 9. Dependências e decisões em aberto

- Aprovar a expansão e a ordem dos pacotes.
- Definir a faixa de empate do V3 (parâmetro ou valor fixo).
- Revisar o glossário do V4 com quem conhece o domínio.
- Recrutar os participantes do V6.
- Decidir se a tabela continua disponível no desktop (V5) ou sai de vez.
