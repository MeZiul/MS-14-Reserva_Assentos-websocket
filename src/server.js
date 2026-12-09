import 'dotenv/config';
import express from 'express';
import { createServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';

import { identificar } from './auth.js';
import { prisma } from './db.js';
import { comando, interpretar, diferencas } from './protocol.js';
import { ler } from './read-model.js';

const PORT = Number(process.env.PORT) || 5000;
const POLL_MS = Math.max(250, Number(process.env.POLL_MS) || 500);
const HEARTBEAT_MS = 30_000;
const MAX_BUFFERED_BYTES = 1024 * 1024;
const MAX_CANAIS = 16;

const CODIGOS_COMANDO_INVALIDO = new Set([
    'ACESSO_NEGADO',
    'CANAL_INEXISTENTE',
    'CANAL_INVALIDO',
    'LIMITE_CANAIS',
]);

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 4096,
});

app.get('/health', (_, response) => {
    response.json({ status: 'ok' });
});

function enviar(ws, mensagem) {
    if (ws.readyState !== WebSocket.OPEN) {
        return;
    }

    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
        ws.close(1013, 'Cliente lento');
        return;
    }

    ws.send(JSON.stringify({
        ...mensagem,
        em: new Date().toISOString(),
    }));
}

function eventoInicial(canal, atual) {
    if (canal.tipo === 'sessao') {
        return 'sessao.mapa';
    }

    return eventoBloqueioOuPromotor(canal, atual);
}

function eventoBloqueioOuPromotor(canal, atual) {
    if (canal.tipo === 'promotor') {
        return 'promotor.ocupacao';
    }

    if (atual.situacao === 'EXPIRADO') {
        return 'bloqueio.expirado';
    }

    if (atual.situacao !== 'ATIVO') {
        return 'bloqueio.encerrado';
    }

    if (atual.segundosRestantes <= 60) {
        return 'bloqueio.prazo_curto';
    }

    return 'bloqueio.contagem';
}

function removerInscricoesDeSessoes(inscricoes) {
    for (const [canal, inscricao] of inscricoes) {
        if (inscricao.canalInterpretado.tipo === 'sessao') {
            inscricoes.delete(canal);
        }
    }
}

server.on('upgrade', async (request, socket, head) => {
    socket.on('error', () => { });

    try {
        if (request.url !== '/ws') {
            throw new Error('CANAL_INVALIDO');
        }

        if (request.headers.origin) {
            const origemPermitida = new URL(process.env.BETTER_AUTH_URL).origin;

            if (origemPermitida !== request.headers.origin) {
                throw new Error('ACESSO_NEGADO');
            }
        }

        const usuario = await identificar(request.headers);

        if (!usuario) {
            throw new Error('ACESSO_NEGADO');
        }

        wss.handleUpgrade(request, socket, head, ws => {
            wss.emit('connection', ws, request);
        });
    } catch {
        socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    }
});

wss.on('connection', (ws, request) => {
    const inscricoes = new Map();

    let fila = Promise.resolve();
    let pesquisando = false;
    let recebeuPong = true;

    ws.on('pong', () => {
        recebeuPong = true;
    });

    ws.on('error', () => { });

    const executarNaFila = operacao => {
        fila = fila
            .then(operacao)
            .catch(() => {
                enviar(ws, {
                    evento: 'erro',
                    codigo: 'FALHA_INTERNA',
                });
            });
    };

    ws.on('message', raw => {
        executarNaFila(async () => {
            try {
                const comandoRecebido = comando.parse(JSON.parse(raw.toString()));

                if (comandoRecebido.acao === 'cancelar_inscricao') {
                    inscricoes.delete(comandoRecebido.canal);
                    enviar(ws, {
                        evento: 'inscricao.cancelada',
                        canal: comandoRecebido.canal,
                    });
                    return;
                }

                const canalInterpretado = interpretar(comandoRecebido.canal);
                const usuario = await identificar(request.headers);

                if (!usuario) {
                    ws.close(1008, 'Sessão inválida');
                    return;
                }

                const atual = await ler(canalInterpretado, usuario);

                if (canalInterpretado.tipo === 'sessao') {
                    removerInscricoesDeSessoes(inscricoes);
                }

                const canalJaInscrito = inscricoes.has(comandoRecebido.canal);

                if (inscricoes.size >= MAX_CANAIS && !canalJaInscrito) {
                    throw new Error('LIMITE_CANAIS');
                }

                const evento = eventoInicial(canalInterpretado, atual);

                inscricoes.set(comandoRecebido.canal, {
                    canalInterpretado,
                    atual,
                });

                enviar(ws, {
                    evento,
                    canal: comandoRecebido.canal,
                    ...atual,
                });
            } catch (erro) {
                console.error('[WS] Erro ao processar comando:', erro);
                const codigo = CODIGOS_COMANDO_INVALIDO.has(erro.message)
                    ? erro.message
                    : 'COMANDO_INVALIDO';

                enviar(ws, {
                    evento: 'erro',
                    codigo,
                });
            }
        });
    });

    const timer = setInterval(() => {
        if (pesquisando || inscricoes.size === 0) {
            return;
        }

        pesquisando = true;

        executarNaFila(async () => {
            try {
                const usuario = await identificar(request.headers);

                if (!usuario) {
                    ws.close(1008, 'Sessão inválida');
                    return;
                }

                for (const [canal, inscricao] of inscricoes) {
                    let atual;

                    try {
                        atual = await ler(inscricao.canalInterpretado, usuario);
                    } catch (erro) {
                        if (['ACESSO_NEGADO', 'CANAL_INEXISTENTE'].includes(erro.message)) {
                            inscricoes.delete(canal);
                            enviar(ws, {
                                evento: 'erro',
                                canal,
                                codigo: erro.message,
                            });
                            continue;
                        }

                        throw erro;
                    }

                    const anterior = inscricao.atual;

                    if (inscricao.canalInterpretado.tipo === 'sessao') {
                        const alteracoes = diferencas(
                            anterior.assentos,
                            atual.assentos,
                        );

                        const sessaoMudou = atual.versaoSessao !== anterior.versaoSessao;

                        if (sessaoMudou || alteracoes.length > 0) {
                            const mudouUmaVersaoComMesmoMapa =
                                atual.versaoSessao === anterior.versaoSessao + 1
                                && anterior.assentos.length === atual.assentos.length;

                            if (mudouUmaVersaoComMesmoMapa) {
                                enviar(ws, {
                                    evento: 'assento.estado_alterado',
                                    canal,
                                    sessaoId: atual.sessaoId,
                                    versaoSessao: atual.versaoSessao,
                                    livresRestantes: atual.livresRestantes,
                                    alteracoes,
                                });
                            } else {
                                enviar(ws, {
                                    evento: 'sessao.mapa',
                                    canal,
                                    ...atual,
                                });
                            }
                        }
                    } else if (inscricao.canalInterpretado.tipo === 'bloqueio') {
                        const situacaoMudou = anterior.situacao !== atual.situacao;

                        const contagemMudou = anterior.segundosRestantes !== atual.segundosRestantes;

                        const prazoMudou = anterior.expiraEm !== atual.expiraEm;

                        if (situacaoMudou || (atual.situacao === 'ATIVO' && (contagemMudou || prazoMudou))) {
                            enviar(ws, {
                                evento: eventoBloqueioOuPromotor(inscricao.canalInterpretado, atual), canal, ...atual
                            });
                        }
                    } else if (JSON.stringify(anterior) !== JSON.stringify(atual)) {
                        enviar(ws, {
                            evento: 'promotor.ocupacao',
                            canal,
                            ...atual
                        });
                    }

                    inscricao.atual = atual;
                }
            } finally {
                pesquisando = false;
            }
        });
    }, POLL_MS);

    const heartbeat = setInterval(() => {
        if (!recebeuPong) {
            ws.terminate();
            return;
        }

        recebeuPong = false;
        ws.ping();
    }, HEARTBEAT_MS);

    ws.on('close', () => {
        clearInterval(timer);
        clearInterval(heartbeat);
        inscricoes.clear();
    });
});

server.listen(PORT);

process.on('SIGTERM', () => {
    for (const ws of wss.clients) {
        ws.terminate();
    }

    server.close(() => {
        prisma.$disconnect();
    });
});

process.on('uncaughtExceptionMonitor', (error) => {
    console.error('[ERRO NÃO TRATADO]', error);
});