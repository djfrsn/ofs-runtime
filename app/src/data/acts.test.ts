/** What the page does with the session's token, and with what the server says of an act. */
import { QueryClient } from "@tanstack/react-query";
import { expect, test } from "vitest";
import { ActRefused, type Send, sendAnswer } from "./acts.ts";
import type { Ask } from "./reads.ts";

const said = (body: string, status = 200) => new Response(body, { status });
const TAKEN = JSON.stringify({
  gate: { id: "g-1", taskId: "t-1" },
  runnerAlive: true,
});
const NOT_THIS = JSON.stringify({
  error: "forbidden: the token is not this server's",
});
const down: Send = async () => {
  throw new TypeError("fetch failed");
};
const plain: Send = async () => said("no", 500);

/** A server whose token is `now`, and that takes an answer sent with it. */
function server(tokens: readonly string[], now: string) {
  const left = [...tokens];
  const tried: string[] = [];
  const ask: Ask = async () =>
    said(
      JSON.stringify({
        acts: { kind: "person", name: "sam" },
        token: left.shift() ?? now,
      }),
    );
  const send: Send = async (_path, token) => {
    tried.push(token);
    return token === now ? said(TAKEN) : said(NOT_THIS, 403);
  };
  return { acting: { ask, send, client: new QueryClient() }, tried };
}

test("an answer is sent with the token the session gave", async () => {
  const { acting, tried } = server([], "one");
  const taken = await sendAnswer(acting, { gate: "g-1", choice: "approve" });
  expect(taken.runnerAlive).toBe(true);
  expect(tried).toEqual(["one"]);
});

test("a server that was started again has another token: the session is asked again, and the answer sent once more", async () => {
  const { acting, tried } = server(["old"], "new");
  await sendAnswer(acting, { gate: "g-1", choice: "approve" });
  expect(tried).toEqual(["old", "new"]);
});

test("a refusal with the same token is not sent again, and carries the server's reason", async () => {
  const { acting, tried } = server(["old", "old"], "new");
  const refused = await sendAnswer(acting, { gate: "g-1" }).catch(
    (error: unknown) => error,
  );
  expect(refused).toBeInstanceOf(ActRefused);
  expect(refused).toHaveProperty(
    "message",
    "forbidden: the token is not this server's",
  );
  expect(tried).toEqual(["old"]);
});

test("a server that cannot be reached, and one that answers no reason, are refusals with words of the page", async () => {
  const { acting } = server([], "one");
  await expect(
    sendAnswer({ ...acting, send: down }, { gate: "g-1" }),
  ).rejects.toThrow("The control room's server does not answer.");
  await expect(
    sendAnswer({ ...acting, send: plain }, { gate: "g-1" }),
  ).rejects.toThrow("The server answered 500.");
});
