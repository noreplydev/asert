import express from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';

const app = express();
const PORT = 12345;
const WEB = 'http://localhost:12346';
const BACKEND = 'http://localhost:12347';

// No `ws: true`: with it, whichever middleware serves the first request takes every upgrade on the
// server, path-blind, and Vite's HMR socket ends up at the backend. Upgrades are routed by hand below.
const backend = createProxyMiddleware({ target: BACKEND, changeOrigin: true });
const web = createProxyMiddleware({ target: WEB, changeOrigin: true });

// express strips the mount path, so the backend sees /edit, not /api/edit.
app.use('/api', backend);
app.use(web);

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`asert proxy on :${PORT}`);
  console.log(`- /api -> ${BACKEND}`);
  console.log(`- /    -> ${WEB}`);
});

server.on('upgrade', (req, socket, head) => {
  if (req.url.startsWith('/api')) {
    req.url = req.url.replace(/^\/api/, '') || '/';
    return backend.upgrade(req, socket, head);
  }
  web.upgrade(req, socket, head);
});
