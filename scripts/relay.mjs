/**
 * Ретранслятор онлайн-партии на http-сервере собранной игры: WebSocket /relay?role=host|guest&room=…
 * (packages/web/src/online/relayHub.ts). Общий для `npm run online` и постоянного сервера (serve.mjs).
 */
import { randomUUID } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { createRelayHub } from '../packages/web/src/online/relayHub.ts';

/** Предел сообщения: снимок партии — около 5 КБ. */
const MAX_PAYLOAD = 1 << 20;

export function attachRelay(httpServer) {
  const hub = createRelayHub(() => randomUUID());
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });
  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/relay') return; // остальное (горячая перезагрузка и т. п.) не наше
    const role = url.searchParams.get('role');
    const room = url.searchParams.get('room') ?? '';
    if (role !== 'host' && role !== 'guest') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const peer = hub.connect({ send: (d) => ws.send(d), close: () => ws.close() }, role, room);
      ws.on('message', (data) => peer.message(data.toString()));
      ws.on('close', () => peer.closed());
      ws.on('error', () => ws.close());
    });
  });
}
