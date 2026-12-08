# RFP — seção 7: matriz de aceitação
Fonte: https://github.com/MeZiul/MS-14-Reserva_Assentos-websocket/blob/dev/docs/RFP.md (seção 7 consultada). Não é reprodução integral.

| Requisito | Base entregue | Validação necessária |
|---|---|---|
| Handshake autenticado | BetterAuth e consulta de usuário | cookie válido/inválido/expirado; revogação |
| Sessão e setor | snapshot e delta por polling | dois clientes mesma sessão; isolamento de setor |
| Bloqueio privado | compradorId comparado ao usuário | dono aceito, terceiro recusado; contagem e aviso curto |
| Promotor | papel PROMOTOR e Local.donoId | próprio local, local alheio, comprador; totais e receita |
| Troca e saída | troca automática do canal de mapa; unsubscribe | verificar ausência de eventos antigos |
| Versão e recuperação | Sessao.versao, snapshot em salto | testar perda de eventos e reconexão; versão repetida em ticks documentada |
| Privacidade | seleção explícita de campos | verificar payload completo e delta |
| Expiração automática | só observa expiração persistida | implementar/verificar worker no serviço autoritativo, sem depender de novo pedido |
| Eventos instantâneos | polling aproximado | substituir por feed transacional para não perder estados intermediários |
| Demonstração independente | CLI de integração | banco próprio, migrations, seed irregular, Docker Compose e mecanismo de simulação segura |

## Cenário de rajada
Em ambiente de teste, use o script de concorrência existente do MS-A (`npm run script:concorrencia`, após ler src/scripts/README.md). Abra duas conexões MS-C para a mesma sessão antes de iniciar. Confirme que uma única disputa vence, o mapa reflete o estado persistido e nenhuma identidade aparece. Repita para bloqueio adjacente, liberação, prorrogação, confirmação, cancelamento, expiração. Teste reconexão durante a disputa. Este roteiro não foi executado.

## Pendências de entrega
Docker Compose reproduzível; seed irregular; OpenAPI para HTTP auxiliar e Swagger; protocolo WS documentado; lockfile gerado por npm install; cobertura de integração; histórico Git real; documentação final da estratégia de concorrência; auditoria de todos os caminhos de incremento de versão e autorização. Não fabricar commits retroativos.
