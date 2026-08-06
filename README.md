# WS-14 · MS-C — WebSocket

Microserviço **MS-C** do projeto **WS-14 — API de Reserva de Assentos**.
Web Services · 4º semestre · CST em Análise e Desenvolvimento de Sistemas · IFRO Campus Vilhena · 2026/2.

| | |
|---|---|
| **RFP de referência** | [WS-14 — API de Reserva de Assentos](docs/RFP.md) |
| **Microserviço** | MS-C — WebSocket |
| **Tecnologias** | WebSocket (`ws` ou Socket.IO) · autorização por canal |
| **Eixo do projeto** | Concorrência |
| **Repositórios do projeto** | [`ms-a-rest`](../ms-a-rest) · [`ms-b-graphql`](../ms-b-graphql) · `ms-c-websocket` (este) |

> **Documento de referência**
>
> O RFP completo está versionado neste repositório em [`docs/RFP.md`](docs/RFP.md).
> Ele descreve **o que** o serviço deve fazer, não **como** implementar — as decisões de projeto
> são responsabilidade de quem desenvolve e fazem parte da avaliação.

---

## Responsabilidade deste repositório

Mapa de assentos ao vivo: todo bloqueio, venda ou liberação aparece instantaneamente para quem está olhando a mesma sessão.

---

## MS-C — WebSocket

Serviço de tempo real e a parte mais visível do produto. Quem está olhando o mapa de uma sessão vê as poltronas mudarem de cor conforme outras pessoas bloqueiam, desistem e compram — sem recarregar a página e sem descobrir só no clique que o lugar já era.

### 7.1 Canais e mensagens

| Canal | Conteúdo transmitido |
|---|---|
| `sessao:{id}` | Mudanças de estado de qualquer assento da sessão: bloqueio, liberação, expiração e venda |
| `sessao:{id}:setor:{setorId}` | Mesmo fluxo, restrito a um setor — para mapas grandes que carregam por partes |
| `bloqueio:{id}` | Cronômetro regressivo do próprio bloqueio, avisos de prazo curto e o instante da expiração |
| `promotor:{localId}` | Contadores agregados de ocupação e receita ao vivo — restrito ao papel `promotor` |

```
// exemplo de mensagem no canal sessao:{id}
{
  "evento": "assento.estado_alterado",
  "sessaoId": "clx9a1m...",
  "alteracoes": [
    { "assentoId": "F12", "de": "livre",     "para": "bloqueado" },
    { "assentoId": "F13", "de": "livre",     "para": "bloqueado" },
    { "assentoId": "C04", "de": "bloqueado", "para": "livre", "motivo": "expiracao" }
  ],
  "livresRestantes": 87,
  "versaoSessao": 1432,
  "em": "2026-10-02T20:14:33.108Z"
}

// exemplo de mensagem no canal bloqueio:{id}
{
  "evento": "bloqueio.contagem",
  "bloqueioId": "blk_7f3...",
  "segundosRestantes": 45,
  "expiraEm": "2026-10-02T20:15:18.000Z"
}
```

### 7.2 Requisitos

- Autenticação no momento do handshake — conexão sem sessão válida é recusada.
- Autorização por canal: o canal `bloqueio:{id}` só aceita o dono do bloqueio; `promotor:{localId}` só aceita quem administra aquele local.
- Salas ou canais, com inscrição e cancelamento de inscrição — trocar de sessão não pode deixar a inscrição anterior viva.
- Cada mensagem carrega um número de versão crescente da sessão, para o cliente detectar mensagem perdida ou fora de ordem.
- Reconexão com recuperação do estado atual: ao reconectar, o cliente recebe o mapa completo da sessão, não apenas os eventos posteriores.
- Nenhuma mensagem revela a identidade de quem bloqueou o assento.
- **Demonstrável sem interface própria:** a conexão, a inscrição em canal e o recebimento de eventos devem ser verificáveis por ferramenta de linha de comando (por exemplo `wscat`) ou por cliente de teste que suporte WebSocket. Não é exigida página HTML nem qualquer front-end.

---

## Contexto do produto

Cinemas, teatros, casas de show, companhias aéreas e empresas de ônibus vendem o mesmo tipo de coisa: um lugar específico, numerado, que só pode pertencer a uma pessoa. Quando um espetáculo popular abre vendas, milhares de compradores entram no mapa de assentos ao mesmo tempo e muitos deles clicam *exatamente na mesma poltrona* no mesmo segundo. O sistema precisa escolher um vencedor e informar aos demais, imediatamente, que aquele lugar já não está disponível.

A dificuldade não está em gravar a reserva — está no intervalo entre a escolha e o pagamento. O comprador seleciona os assentos, digita os dados do cartão, confere o valor, erra o CVV, tenta de novo. Durante esses minutos o lugar não pode ser vendido a outra pessoa, mas também não pode ficar preso para sempre: se o comprador fechar o navegador, o assento tem que voltar ao mercado sozinho, sem que ninguém precise intervir. Esse **bloqueio temporário que expira por conta própria** é o coração do produto.

Some-se a isso a irregularidade do mundo real. Salas não são grades perfeitas: existem corredores, fileiras com quantidades diferentes de poltronas, lugares para cadeirantes e acompanhantes, cabines, camarotes e assentos com visão obstruída que valem menos. E há a regra que mais causa insatisfação quando falha: um grupo de quatro pessoas quer sentar junto, e o serviço precisa conseguir bloquear quatro poltronas adjacentes **de forma atômica** — ou todas, ou nenhuma. Reservar três e falhar na quarta é pior do que recusar o pedido inteiro.

Construir uma **API de reserva de assentos** consumida por bilheterias, sites de venda e aplicativos parceiros (B2B). O serviço é a autoridade sobre o que está livre, o que está bloqueado e o que está vendido em cada sessão, e garante que dois pedidos concorrentes jamais resultem na mesma poltrona vendida duas vezes.

### Operações mínimas obrigatórias

| Operação | Descrição | Efeito no assento |
|---|---|---|
| `mapa` | Devolve a planta da sessão com o estado atual de cada lugar | nenhum (leitura) |
| `bloquear` | Cria um bloqueio temporário sobre um conjunto de assentos, com prazo de expiração | `livre` → `bloqueado` |
| `bloquear adjacentes` | Solicita N lugares contíguos na mesma fileira, deixando o serviço escolher quais | `livre` → `bloqueado` (tudo ou nada) |
| `prorrogar` | Estende o prazo de um bloqueio ativo, dentro de um limite máximo | mantém `bloqueado` |
| `confirmar` | Converte o bloqueio em reserva definitiva após o pagamento | `bloqueado` → `vendido` |
| `liberar` | Cancela o bloqueio por desistência explícita do comprador | `bloqueado` → `livre` |
| `expirar` | Liberação automática quando o prazo do bloqueio termina | `bloqueado` → `livre` |
| `cancelar reserva` | Desfaz uma venda já confirmada, devolvendo o lugar ao mercado | `vendido` → `livre` |

> **Escopo do pagamento**
>
> Este serviço **não processa pagamentos**. O cliente informa um comprovante ou referência externa no momento de confirmar. O que está sendo avaliado é o controle do estado do assento sob concorrência — não a integração com adquirentes.

---

## Marcos de entrega que envolvem este repositório

| Aula | Marco | O que deve estar funcionando |
|---|---|---|
| **32** | MS-C — WebSocket | Mapa ao vivo com autorização por canal, cronômetro de bloqueio e cliente de demonstração |
| **35** | Integração | Os três serviços operando juntos, teste de rajada simultânea e documentação final |
| **40** | Apresentação | Demonstração funcional ponta a ponta, incluindo disputa real pelo mesmo assento |

Os marcos completos do projeto estão na seção 11 do [RFP](docs/RFP.md).

---

## Stack obrigatória

Definida pela ementa da disciplina. Desvios precisam de autorização prévia do professor.

| Camada | Tecnologia |
|---|---|
| Runtime | Node.js |
| API REST | Express |
| Persistência | Prisma ORM sobre PostgreSQL |
| Autenticação | BetterAuth com adapter Prisma |
| Validação | Zod |
| Documentação | Open-API 3.x + Swagger UI |
| GraphQL | Servidor GraphQL à escolha, com resolvers sobre Prisma |
| WebSocket | `ws` ou Socket.IO |
| Ambiente | Docker Compose subindo a aplicação e o PostgreSQL |
| Versionamento | Git — repositório com commits ao longo do semestre, não um envio único |

---

## Como executar

> Preencher durante o desenvolvimento. O RFP exige que o serviço suba **com um comando,
> a partir deste README, em máquina limpa**.

```bash
cp .env.example .env      # variáveis de ambiente
docker compose up -d      # aplicação + PostgreSQL
npx prisma migrate deploy # migrations
npm run seed              # massa de teste
```

| Item | Onde |
|---|---|
| Endpoint WebSocket | `ws://localhost:PORTA` |
| Cliente de demonstração | a documentar |

---

## Entregáveis e regras

1. **Repositório Git** com os três microserviços e histórico de commits.
2. **Especificação Open-API** versionada no repositório e servida via Swagger UI.
3. **Docker Compose** que sobe aplicação e banco.
4. **README** com instruções de instalação, variáveis de ambiente, comandos de migration e seed, e a justificativa da estratégia de controle de concorrência adotada.
5. **Massa de teste** (seed) com pelo menos um mapa irregular — corredores, fileiras de tamanhos diferentes e lugares para cadeirante — suficiente para demonstrar todas as funcionalidades.
6. **Script de rajada simultânea** que dispara pedidos concorrentes sobre o mesmo assento e imprime o resultado de cada um.
7. **Apresentação** com demonstração funcional ponta a ponta.

> **Independência entre projetos**
>
> Cada serviço é avaliado **isoladamente**. Toda entrada externa precisa ser demonstrável pelo Swagger, por `curl` ou por massa de teste própria. Integração com o projeto de colega, se houver, é **bônus opcional** e jamais pode ser pré-requisito da apresentação.

- Trabalho **individual**. Discussão entre colegas é bem-vinda; código compartilhado, não.
- Repositório Git com histórico distribuído ao longo do semestre. Commit único na véspera é penalizado.
- Uso de assistentes de IA é permitido, mas o aluno precisa **explicar qualquer trecho** do próprio código quando questionado na apresentação.
- Bibliotecas de terceiros são livres para a tarefa-fim (gerar comprovante, desenhar o mapa no cliente de demonstração). O que não pode é terceirizar a arquitetura do serviço nem o controle de concorrência.
- O serviço deve subir com um comando, a partir do README, em máquina limpa.

---

RFP WS-14 · API de Reserva de Assentos · Web Services (WS) — 4º semestre · CST em Análise e Desenvolvimento de Sistemas · IFRO Campus Vilhena · período letivo 2026/2
