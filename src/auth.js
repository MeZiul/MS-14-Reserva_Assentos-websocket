import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { fromNodeHeaders } from 'better-auth/node';
import { prisma } from './db.js';

export const auth = betterAuth({
    baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET,

    database: prismaAdapter(prisma, { provider: 'postgresql' }),
    emailAndPassword: {
        enabled: true,
        minPasswordLength: 8
    },
    user: {
        modelName: 'Usuario',
        fields: {
            name: 'nome',
            emailVerified: 'emailVerificado',
            image: 'imagem',
            createdAt: 'criadoEm',
            updatedAt: 'atualizadoEm'
        },
        additionalFields: {
            papel: {
                type: 'string',
                required: false,
                defaultValue: 'COMPRADOR',
                input: false,
                returned: true
            }
        }
    },
    session: {
        modelName: 'Sessao_Autenticacao',
        fields: {
            userId: 'usuarioId',
            expiresAt: 'expiraEm',
            ipAddress: 'enderecoIp',
            createdAt: 'criadoEm',
            updatedAt: 'atualizadoEm'
        },
        cookieCache: { enabled: false },
        expiresIn: 604800, updateAge: 86400
    },
    account: {
        modelName: 'Conta',
        fields: {
            userId: 'usuarioId',
            accountId: 'idNaConta',
            providerId: 'provedorId',
            accessToken: 'tokenAcesso',
            refreshToken: 'tokenAtualizacao',
            accessTokenExpiresAt: 'tokenAcessoExpiraEm',
            refreshTokenExpiresAt: 'tokenAtualizacaoExpiraEm',
            scope: 'escopo',
            idToken: 'tokenIdentidade',
            password: 'senha',
            createdAt: 'criadoEm',
            updatedAt: 'atualizadoEm'
        }
    },
    verification: {
        modelName: 'Verificacao',
        fields: {
            identifier: 'identificador',
            value: 'valor',
            expiresAt: 'expiraEm',
            createdAt: 'criadoEm',
            updatedAt: 'atualizadoEm'
        }
    },
    advanced: {
        database: { generateId: 'uuid' }
    },
    trustedOrigins: [process.env.BETTER_AUTH_URL]
});

export async function identificar(headers) {
    const sessao = await auth.api.getSession({
        headers: fromNodeHeaders(headers)
    });

    console.log('[AUTH] Sessão encontrada:', Boolean(sessao));
    console.log('[AUTH] Usuário encontrado:', Boolean(sessao?.user?.id));

    if (!sessao?.user?.id) {
        return null;
    }

    const usuario = await prisma.usuario.findUnique({
        where: {
            id: sessao.user.id
        },
        select: {
            id: true,
            papel: true
        }
    });

    console.log('[AUTH] Usuário no banco:', Boolean(usuario));

    return usuario;
}