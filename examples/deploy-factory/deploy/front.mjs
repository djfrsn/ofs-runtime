// What people reach in the way with two copies: it passes each request on to the copy that LIVE names at
// that moment, so a request under way ends on the copy it began on. A proxy you have does the same.
import { createServer, request } from "node:http";
import { readFileSync } from "node:fs";

createServer((asked, reply) => {
  const { port } = JSON.parse(readFileSync(process.env.LIVE, "utf8"));
  const { method, url: path, headers } = asked;
  const passed = request({ host: "127.0.0.1", port, method, path, headers }, (answer) => {
    reply.writeHead(answer.statusCode, answer.headers);
    answer.pipe(reply);
  });
  passed.on("error", () => {
    if (!reply.headersSent) reply.writeHead(502);
    reply.end();
  });
  asked.pipe(passed);
}).listen(Number(process.env.PORT), "127.0.0.1");
