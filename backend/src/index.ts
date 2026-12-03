import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 12347);

createServer((_req, res) => {
  res.statusCode = 404;
  res.end();
}).listen(port, () => console.log(`backend on http://localhost:${port}`));
