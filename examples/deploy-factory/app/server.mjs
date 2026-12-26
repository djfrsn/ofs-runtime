// A small web application: a page, and a health page that says which release it is and in which process.
import { createServer } from "node:http";

const { RELEASE, PORT } = process.env;

createServer((asked, reply) => {
  if (asked.url === "/health") {
    reply.writeHead(200, { "content-type": "application/json" });
    reply.end(JSON.stringify({ release: RELEASE, pid: process.pid }));
    return;
  }
  reply.end(`This is ${RELEASE}\n`);
}).listen(Number(PORT), "127.0.0.1");
