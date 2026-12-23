/**
 * An act the server refuses, as every acting route says it: the reason in the runtime's own
 * sentence, and the command that does the same from a terminal. A sentence of the runtime may
 * name a folder of this machine; no answer does, so the runtime's home is named as `$OFS_HOME`.
 */
import type { Refused } from "../../act.js";
import { HttpError } from "../../../ui/server/http.js";

export class ActRefused extends HttpError {
  readonly command: string;
  constructor(status: number, message: string, command: string) {
    super(status, message);
    this.command = command;
  }
}

/** A command as a POSIX shell reads it back: each word in single quotes unless it is plain. */
export const shell = (words: readonly string[]) =>
  words
    .map((word) =>
      /^[A-Za-z0-9_./:@=+-]+$/.test(word)
        ? word
        : `'${word.replaceAll("'", "'\\''")}'`,
    )
    .join(" ");

/** The sentence without the folders of this machine it may name. */
export const pathless = (message: string, home: string) =>
  message.replaceAll(home, "$OFS_HOME");

/** The answer of a route to an act it refused. */
export function refusal(error: ActRefused): Response {
  const refused: Refused = { error: error.message, command: error.command };
  return new Response(JSON.stringify(refused), {
    status: error.status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
