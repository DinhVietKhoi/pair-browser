import { chmodSync, existsSync, unlinkSync } from 'node:fs';
import { createServer } from 'node:net';

export function startBridge(path, handlers, onGone, redact, onCall) {
  const isFile = process.platform !== 'win32';
  if (isFile && existsSync(path)) unlinkSync(path);
  let count = 0;
  const server = createServer((socket) => {
    const client = { id: `claude-${++count}` };
    let buffer = '';
    const send = (m) => !socket.destroyed && socket.write(JSON.stringify(m) + '\n');
    const handle = async (line) => {
      let message;
      try {
        message = JSON.parse(line);
        const fn = Object.hasOwn(handlers, message.method) ? handlers[message.method] : null;
        if (!fn) throw new Error(`unknown command ${message.method}`);
        onCall(client, message.method);
        send({ id: message.id, result: redact(await fn(client, message.params ?? {})) });
      } catch (e) {
        send({ id: message?.id, error: redact(String(e?.message ?? e)) });
      }
    };
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
      buffer += chunk;
      let i;
      while ((i = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 1);
        if (line) handle(line);
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => onGone(client));
  });
  const mask = process.umask(0o177);
  server.listen(path, () => isFile && chmodSync(path, 0o600));
  process.umask(mask);
  return server;
}
