import { z } from 'zod';

const id = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';

export const comando = z.object({
    acao: z.enum(['inscrever', 'cancelar_inscricao']),
    canal: z.string().max(100)
}).strict();

export function interpretar(canal) {
    let m = canal.match(new RegExp(`^sessao:(${id})(?::setor:(${id}))?$`));

    if (m) return {
        tipo: 'sessao',
        id: m[1],
        setorId: m[2]
    };

    m = canal.match(new RegExp(`^(bloqueio|promotor):(${id})$`));

    if (m) return { tipo: m[1], id: m[2] };

    throw Error('CANAL_INVALIDO');
}
export function diferencas(anterior, atual) {
    const index = new Map(anterior.map(a => [a.assentoId, a.estado]));

    return atual.filter(a =>
        index.has(a.assentoId) && index.get(a.assentoId) !== a.estado).map(a => ({
            assentoId: a.assentoId,
            de: index.get(a.assentoId),
            para: a.estado
        }));
}
