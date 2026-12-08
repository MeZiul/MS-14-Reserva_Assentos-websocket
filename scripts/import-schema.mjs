import { copyFileSync } from 'node:fs';

const source = process.argv[2];

if (!source) throw new Error('Informe o caminho do schema.prisma do MS-A');

copyFileSync(source, new URL('../prisma/schema.prisma', import.meta.url));
