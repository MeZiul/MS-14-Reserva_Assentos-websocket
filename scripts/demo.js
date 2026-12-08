import WebSocket from 'ws';

const [canal] = process.argv.slice(2);

if (!canal || !process.env.WS_COOKIE) throw Error('Informe canal e WS_COOKIE');

const ws = new WebSocket(process.env.WS_URL || 'ws://localhost:5000/ws', { headers: { Cookie: process.env.WS_COOKIE } });

ws.on('open', () => ws.send(JSON.stringify({ acao: 'inscrever', canal })));

ws.on('message', x => console.log(x.toString()));

ws.on('error', e => console.error(e.message));
