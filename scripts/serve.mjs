/**
 * Постоянный сервер онлайн-партии (Render, render.yaml): `npm run serve`.
 *
 * Раздаёт уже собранную игру (packages/web/dist; собрать с VITE_ONLINE_NET=relay — иначе связь пойдёт через WebRTC) и держит
 * ретранслятор на том же адресе. Порт — из PORT (его задаёт хостинг), иначе 4173.
 */
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { attachRelay } from './relay.mjs';

const root = fileURLToPath(new URL('../packages/web/', import.meta.url));
const port = Number(process.env.PORT ?? 4173);
// Разрешённые адреса (*.onrender.com) — в packages/web/vite.config.ts.
const server = await preview({
  root,
  logLevel: 'info',
  preview: { port, strictPort: true, host: true, open: false },
});
attachRelay(server.httpServer);
console.log(`Игра и ретранслятор слушают порт ${port}`);
