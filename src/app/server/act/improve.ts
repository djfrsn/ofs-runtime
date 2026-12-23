/**
 * Dismisses a proposal of the improve loop for the page: the body of
 * `POST /api/act/improve/dismiss` becomes what `ofs improve dismiss` would record, written through
 * the function that command calls (`dismissImprovement`), which makes the human-only check again.
 * Only a person dismisses a proposal: the command has no delegate (docs/cli.md), so a delegate's
 * session is refused here as it is at a terminal. The record says who the request's identity is.
 *
 * Nothing else of the loop is an act of the page: taking a proposal's change is a merge with git,
 * which the runtime never does, and starting one runs an agent session.
 */
import type { Acts } from "../../act.js";
import type { DismissBody, Dismissed } from "../../act-improve.js";
import { ImproveError } from "../../../improve/record-write.js";
import { readConfig } from "../../../registry/config.js";
import { dismissImprovement, HumanOnlyError } from "../../../runtime/human.js";
import { openRuntime } from "../../../runtime/runtime.js";
import { ActRefused } from "./answer.js";

const word = (text: string) =>
  /^[A-Za-z0-9_./:@=+-]+$/.test(text)
    ? text
    : `'${text.replaceAll("'", "'\\''")}'`;

/** `ofs improve dismiss` for this proposal, with the reason when there is one. */
const dismissCommand = ({ factory, proposal, reason }: DismissBody) =>
  [
    "ofs",
    "improve",
    "dismiss",
    proposal,
    ...(reason === undefined || reason.trim() === ""
      ? []
      : ["--reason", reason.trim()]),
    "--factory",
    factory,
  ]
    .map(word)
    .join(" ");

/** The refusal the page is told, in the runtime's own sentence; anything else names no cause. */
function refusalOf(error: unknown, command: string): ActRefused {
  if (error instanceof ActRefused) return error;
  if (error instanceof HumanOnlyError)
    return new ActRefused(403, error.message, command);
  // The loop's own refusals: a proposal that is not there, or one that is not open any more.
  if (error instanceof ImproveError)
    return new ActRefused(
      /\bnot open\b/.test(error.message) ? 409 : 404,
      error.message,
      command,
    );
  return new ActRefused(
    500,
    "the proposal could not be dismissed; the command says why in a terminal",
    command,
  );
}

/** Marks the proposal of `body` dismissed as `acts`, on the machine whose environment is `env`. */
export async function dismissFor(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  body: DismissBody,
): Promise<Dismissed> {
  const command = dismissCommand(body);
  if (acts.kind === "none") throw new ActRefused(403, acts.reason, command);
  if (acts.kind === "delegate")
    throw new ActRefused(
      403,
      `${acts.name} is a delegate, and only a person dismisses a proposal: ofs improve dismiss has no delegate`,
      command,
    );
  // The factory is named by its id and by nothing else: a name can be two factories', and a path
  // is no part of what the page says.
  if (!readConfig(env).factories.some(({ id }) => id === body.factory))
    throw new ActRefused(404, "no such factory", command);
  const runtime = openRuntime({ env, onNotice: () => {} });
  try {
    const reason = body.reason?.trim();
    const record = await dismissImprovement(
      runtime,
      body.proposal,
      {
        factory: body.factory,
        ...(reason !== undefined && reason !== "" && { reason }),
      },
      { by: acts.name },
    );
    return { proposal: { id: record.id, state: record.state } };
  } catch (error) {
    throw refusalOf(error, command);
  } finally {
    await runtime.close();
  }
}
