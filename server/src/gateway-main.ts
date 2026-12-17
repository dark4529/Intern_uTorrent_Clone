import { createGateway } from './gateway.js';

const port = Number(process.env['PORT'] ?? 80);
const clients = (process.env['CLIENT_PORTS'] ?? '3001,3002').split(',').map(Number);
const server = createGateway({ user: process.env['ACCESS_USER'] ?? 'admin', password: process.env['ACCESS_PASSWORD'] ?? '', clients });
server.listen(port, '0.0.0.0', () => console.log(`Gateway        port ${port} -> ${clients.join(', ')}`));

const stop = (): void => process.exit(0);
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
process.on('message', (m) => { if (m === 'shutdown') stop(); });
process.on('disconnect', stop);
