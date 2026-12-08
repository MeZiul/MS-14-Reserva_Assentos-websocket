import { prisma } from './db.js';

async function lerMapaDaSessao(transaction, canal) {
    const sessao = await transaction.sessao.findUnique({
        where: { id: canal.id },
        select: {
            id: true,
            versao: true,
            mapaId: true,
            assentos: {
                where: canal.setorId
                    ? { assento: { setorId: canal.setorId } }
                    : {},
                select: {
                    assentoId: true,
                    estado: true,
                    assento: {
                        select: {
                            setorId: true,
                            fileira: true,
                            numero: true,
                            x: true,
                            y: true,
                            atributo: true
                        }
                    }
                }
            }
        }
    });

    if (!sessao) {
        throw new Error('CANAL_INEXISTENTE');
    }

    if (canal.setorId) {
        const setorPertenceAoMapa = await transaction.setor.findFirst({
            where: {
                id: canal.setorId,
                mapaId: sessao.mapaId
            },
            select: { id: true }
        });

        if (!setorPertenceAoMapa) {
            throw new Error('CANAL_INEXISTENTE');
        }
    }

    const assentos = sessao.assentos.map(estadoAssento => ({
        assentoId: estadoAssento.assentoId,
        estado: estadoAssento.estado.toLowerCase(),
        ...estadoAssento.assento
    }));

    return {
        sessaoId: sessao.id,
        versaoSessao: sessao.versao,
        assentos,
        livresRestantes: assentos.filter(assento => assento.estado === 'livre').length
    };
}

async function lerContagemDoBloqueio(transaction, canal, usuario) {
    const bloqueio = await transaction.bloqueio.findUnique({
        where: { id: canal.id },
        select: {
            id: true,
            compradorId: true,
            situacao: true,
            expiraEm: true,
            sessao: {
                select: {
                    id: true,
                    versao: true
                }
            }
        }
    });

    if (!bloqueio || bloqueio.compradorId !== usuario.id) {
        throw new Error('ACESSO_NEGADO');
    }

    const segundosRestantes = bloqueio.situacao === 'ATIVO'
        ? Math.max(0, Math.ceil((bloqueio.expiraEm - Date.now()) / 1000))
        : 0;

    return {
        bloqueioId: bloqueio.id,
        sessaoId: bloqueio.sessao.id,
        versaoSessao: bloqueio.sessao.versao,
        situacao: bloqueio.situacao,
        expiraEm: bloqueio.expiraEm.toISOString(),
        segundosRestantes
    };
}

async function lerOcupacaoDoPromotor(transaction, canal, usuario) {
    const local = await transaction.local.findFirst({
        where: {
            id: canal.id,
            donoId: usuario.id,
        },
        select: { id: true }
    });

    if (!local || usuario.papel !== 'PROMOTOR') {
        throw new Error('ACESSO_NEGADO');
    }

    const sessoes = await transaction.sessao.findMany({
        where: {
            mapa: {
                localId: local.id
            }
        },
        select: {
            id: true,
            versao: true,
            assentos: {
                select: { estado: true }
            }
        }
    });

    const sessoesComOcupacao = [];

    for (const sessao of sessoes) {
        const reservas = await transaction.reserva.aggregate({
            where: {
                bloqueioOrigem: {
                    sessaoId: sessao.id
                },
                canceladaEm: null
            },
            _sum: { valorTotal: true }
        });

        sessoesComOcupacao.push({
            sessaoId: sessao.id,
            versaoSessao: sessao.versao,
            capacidade: sessao.assentos.length,
            livres: sessao.assentos.filter(assento => assento.estado === 'LIVRE').length,
            bloqueados: sessao.assentos.filter(assento => assento.estado === 'BLOQUEADO').length,
            vendidos: sessao.assentos.filter(assento => assento.estado === 'VENDIDO').length,
            receita: reservas._sum.valorTotal?.toString() ?? '0'
        });
    }

    return {
        localId: local.id,
        sessoes: sessoesComOcupacao
    };
}

export async function ler(canal, usuario) {
    return prisma.$transaction(async transaction => {
        if (canal.tipo === 'sessao') {
            return lerMapaDaSessao(transaction, canal);
        }

        if (canal.tipo === 'bloqueio') {
            return lerContagemDoBloqueio(transaction, canal, usuario);
        }

        return lerOcupacaoDoPromotor(transaction, canal, usuario);
    }, {
        isolationLevel: 'RepeatableRead'
    });
}
