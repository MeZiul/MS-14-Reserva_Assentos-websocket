# Contexto verificado no GitHub — 08/12/2026
## Fontes e escopo
- MS-A: https://github.com/MeZiul/MS-14-Reserva_Assentos/tree/develop — árvore c120c03f1f558ee470a77ae44e6725496bfa920d.
- MS-B: https://github.com/MeZiul/MS-14-Reserva_Assentos-graphql/tree/dev — árvore 2bdffebb4bfddbcd8860b8f78f67642fd5e28084.
- MS-C: https://github.com/MeZiul/MS-14-Reserva_Assentos-websocket/tree/dev — árvore 9bb2c678eea1a59d55f8a5e0bc490840c643d6fc; README.md e docs/RFP.md.
Consulta das árvores e arquivos selecionados via GitHub; não é auditoria integral nem clone. Os hashes são de árvores, não de commits.

## MS-A
Arquivos examinados: prisma/schema.prisma, package.json, src/config/auth.js, src/lib/prisma.js, src/middlewares/auth.middleware.js, src/server.js e trechos de src/services/bloqueios.service.js e src/repositories/bloqueios.repository.js. REST porta 3000, Swagger /docs e /docs/chaves. Prisma 7.10, adapter-pg, BetterAuth 1.7.10, Express 5, Zod 4. API Key e sessão BetterAuth são modos distintos; middleware híbrido não faz fallback de Bearer inválido para cookie. A autenticação por sessão usa auth.api.getSession e consulta Usuario novamente.

Modelos relevantes (nomes Prisma reais):
- Usuario: id UUID, papel COMPRADOR/PROMOTOR; tabela usuarios.
- Sessao_Autenticacao: token, usuarioId, expiraEm; tabela sessoes_autenticacao.
- Local: donoId; Mapa: localId; Setor: mapaId; Assento: setorId, fileira, numero, x, y, atributo, ordemNaFileira, grupoContiguo.
- Sessao: mapaId, versao Int default 0, prazoBloqueioSegundos default 600, maxProrrogacoes default 2, situacao.
- AssentoSessao: sessaoId, assentoId, estado LIVRE/BLOQUEADO/VENDIDO, versao, bloqueioAtualId, reservaAtualId. Unique(sessaoId, assentoId).
- Bloqueio: compradorId, sessaoId, expiraEm, situacao ATIVO/CONFIRMADO/EXPIRADO/LIBERADO, prorrogacoes.
- Reserva: bloqueioOrigemId, compradorId, valorTotal Decimal, canceladaEm, referenciaPagamento.
- EventoOutbox: tipo, sessaoId, localId, payload, chaveDedupe unique, situacao, tentativas, proximaTentativaEm, travadoAte, processadoEm. Migration 20261207193316_adicionar_eventos_outbox consta da árvore. Enum EventoTipo: BLOQUEIO_EXPIRADO, RESERVA_CONFIRMADA, RESERVA_CANCELADA, SESSAO_ESGOTADA, SESSAO_DISPONIVEL_NOVAMENTE, SESSAO_CANCELADA. Não inclui criação/liberação/prorrogação de bloqueio; não presumir produtor/consumidor operacional apenas pelo schema.
- O serviço de bloqueios chama incrementarVersaoSessao; repository tem liberarExpirados, atualizarProrrogacao e incrementos. Não foi demonstrado worker de expiração autônoma: server.js apenas inicia Express. Verificar todos os caminhos de mutação e expiração antes de depender da versão.

## MS-B
Arquivos examinados: prisma/schema.prisma (trecho final), src/graphql/schema.js, src/lib/autenticacao.js, src/server.js, src/webhooks/EntregaService.js. GraphQL Yoga /graphql porta 4000. API Key Bearer ws14_ + 64 hex, SHA-256, ChaveApi ativa e não revogada. Não confundir com sessão BetterAuth requerida no handshake de MS-C. Schema também possui EventoOutbox e mesmos modelos de bloqueio/reserva. Queries sessao, sessoes, disponibilidade, ocupacaoPorSetor, bloqueiosAtivos, vendas; mutations registrarWebhook, removerWebhook, reenviarEntrega. EntregaService registra tentativas e envia payload com eventoId, evento, emitidoEm, até três tentativas. Não há prova de que todos os eventos de assento estejam sendo encaminhados ao MS-C.

## MS-C: decisões propostas
- ws em vez de Socket.IO para interoperabilidade com wscat.
- Leitura compartilhada via Prisma, transação RepeatableRead para snapshot coerente. Polling 500 ms como protótipo, não solução definitiva de tempo real; pode perder estados intermediários e custa consultas por cliente. Não consumir/remarcar outbox do MS-B.
- Evolução recomendada: evento de mudança gravado atomicamente com alteração e versão da sessão no MS-A, feed durável com cursor independente para MS-C (ou tabela própria), notificação após commit e recuperação por snapshot. Verificar monotonicidade e unicidade por sessão, deduplicação e ordem; NOTIFY sozinho não é durável. Não adicionar enum/evento unilateralmente sem migration coordenada.
- Canal de setor usa versão global da sessão, inclusive delta vazio quando outra área muda. Snapshot se salto de versão. Mensagens de cronômetro repetem versão quando não há mudança; contador de transporte separado pode ser acrescentado. Canal promotor usa versão por sessão, não uma versão global fictícia. Mensagens de controle/erro não têm versão de sessão.
- Nenhum dado pessoal, ID de comprador, token, referência de pagamento ou segredo é publicado. UUID real do assento substitui identificador ilustrativo F12 do RFP; fileira/numero permanecem no snapshot.
- Autorização reavaliada durante polling; sessão invalidada fecha conexão. Origem permitida baseada em BETTER_AUTH_URL (ajustar para front-end real). Snapshot após reinscrição, sem reconexão automática implementada no cliente CLI.
- Para avaliação isolada, preparar banco próprio de demonstração, migrations/seed e mecanismo de mudança de estado controlado com transações, sem depender do MS-A em execução; esta parte não foi implementada.
