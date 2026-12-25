/**
 * How the control room writes an automation's file: whether this session may, sending it, and why
 * it was refused. Only a person writes one; for a delegate and a server that only reads, `useWhyOff`
 * is why. The server decides again, whatever the page says.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ActRefused, sendAct, sessionQuery } from "../../data/acts.ts";
import { useServices } from "../../shell/services.ts";

const ended = (sentence: string) => `${sentence.replace(/\.$/, "")}.`;

/** Why this session may not; `only` is what only a person does: `makes a loop`. */
export function useWhyOff(only: string): string | undefined {
  const { ask } = useServices();
  const acts = useQuery(sessionQuery(ask)).data?.acts;
  if (acts === undefined) return "Asking who this control room acts as.";
  if (acts.kind === "person") return undefined;
  if (acts.kind === "none") return ended(acts.reason);
  return `This control room acts as the delegate ${acts.name}, and only a person ${only}.`;
}

/** Why the server did not take it, with the command that does the same. */
export const refusedWords = (refused: Error): string =>
  refused instanceof ActRefused
    ? `${ended(refused.message)}${refused.command === undefined ? "" : ` In your terminal: ${refused.command}`}`
    : "The request could not be sent.";

/** Sends an act that writes a file; the automations are read again after it, made or refused. */
export function useFileAct<Body, Said>(
  factory: string,
  path: string,
  said: { parse(json: unknown): Said },
) {
  const { ask, send } = useServices();
  const client = useQueryClient();
  return useMutation({
    mutationKey: ["automation-file", factory, path],
    mutationFn: (body: Body) =>
      sendAct({ ask, send, client }, { path, body, said }),
    // No event says that a file changed.
    onSettled: () =>
      client.invalidateQueries({ queryKey: ["automations", factory] }),
  });
}
