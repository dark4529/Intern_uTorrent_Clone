// Starts the tracker and several independent clients on this computer.
//   npm start             tracker + 2 clients
//   npm start -- 3        tracker + 3 clients
import { fork } from 'node:child_process';
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../server/dist/src/', import.meta.url));
if (!existsSync(dist)) { console.error('Run "npm run setup" first.'); process.exit(1); }

const count = Number(process.argv[2] ?? 2);
if (!Number.isInteger(count) || count < 1 || count > 10) { console.error('The number of clients must be from 1 to 10.'); process.exit(1); }

const children = new Set();
let stopping = false;

function launch(script, env = {}) {
  const child = fork(dist + script, { env: { ...process.env, ...env } });
  children.add(child);
  child.on('exit', (code) => {
    children.delete(child);
    if (!stopping) { console.error(`${env.NODE_NAME ?? 'tracker'} stopped unexpectedly (code ${code}).`); stop(1); }
  });
}

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) if (c.connected) c.send('shutdown');
  setInterval(() => { if (children.size === 0) process.exit(code); }, 100);
  setTimeout(() => { for (const c of children) c.kill(); process.exit(code); }, 15_000);
}
/** In the container the databases start at the same time as this program. */
async function portOpen(port) {
  for (let i = 0; i < 120; i++) {
    const ok = await new Promise((done) => {
      const s = connect(port, '127.0.0.1', () => { s.destroy(); done(true); });
      s.on('error', () => done(false));
    });
    if (ok) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  console.error(`Nothing answers on port ${port}.`);
  stop(1);
}

process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());

if (process.env.GATEWAY === 'true') {
  launch('gateway-main.js', { CLIENT_PORTS: Array.from({ length: count }, (_, i) => 3001 + i).join(',') });
  await Promise.all([portOpen(Number(process.env.MYSQL_PORT)), portOpen(27017)]);
}
launch('tracker-main.js');
for (let i = 1; i <= count; i++) {
  launch('main.js', { NODE_NAME: `peer${i}`, API_PORT: String(3000 + i), PEER_PORT: String(6880 + i) });
}
