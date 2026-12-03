import express from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';

const app = express();
const PORT = 12345;
const WEB = 'http://localhost:12346';

// No `ws: true`: with it, whichever middleware serves the first request takes every upgrade on the
// server, path-blind. Upgrades are routed by hand below instead.
const web = createProxyMiddleware({ target: WEB, changeOrigin: true });

// /api stays on web until backend serves it.
app.use(web);

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`asert proxy on :${PORT}`);
  console.log(`- / -> ${WEB} (/api included, for now)`);
});

server.on('upgrade', (req, socket, head) => web.upgrade(req, socket, head));
