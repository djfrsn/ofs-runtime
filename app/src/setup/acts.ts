/**
 * The acts of the first-run pages: registering a factory and mapping a repository to its folder,
 * each a person's alone (docs/first-run.md). After one, everything these pages read is read
 * again, and the frame's list of factories with it.
 */
import {
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  CHECKOUT_PATH,
  CheckedOut,
  type CheckoutBody,
  REGISTER_PATH,
  type RegisterBody,
  Registered,
} from "../../../src/app/setup.ts";
import { ActRefused, sendAct, sessionQuery } from "../data/acts.ts";
import { useServices } from "../shell/services.ts";
import { SETUP_KEY } from "./reads.ts";

/**
 * Reads again what these acts change: what these pages read, the overview, and the frame's list of
 * factories with whether each can run.
 */
export const readAgain = (client: QueryClient) =>
  Promise.all(
    [SETUP_KEY, "overview", "factory-states"].map((key) =>
      client.invalidateQueries({ queryKey: [key] }),
    ),
  );

const NOT_SENT = new ActRefused("The request could not be sent.");

const refusalOf = (error: Error | null) =>
  error === null ? undefined : error instanceof ActRefused ? error : NOT_SENT;

/** Whether this control room may do a person's acts: true, the reason why not, or not known yet. */
export function usePerson(): true | string | undefined {
  const { ask } = useServices();
  const { data } = useQuery(sessionQuery(ask));
  if (data === undefined) return undefined;
  const { acts } = data;
  if (acts.kind === "person") return true;
  return acts.kind === "none"
    ? acts.reason
    : `This control room acts as the delegate ${acts.name}, and setting a machine up is a person's.`;
}

function useAct<Body, Said>(
  path: string,
  said: { parse(json: unknown): Said },
  onDone: (said: Said) => void,
) {
  const { ask, send } = useServices();
  const client = useQueryClient();
  const act = useMutation({
    mutationFn: (body: Body) =>
      sendAct({ ask, send, client }, { path, body, said }),
    onSuccess: async (answer) => {
      await readAgain(client);
      onDone(answer);
    },
  });
  return {
    sending: act.isPending,
    refused: refusalOf(act.error),
    send: (body: Body) => {
      if (!act.isPending) act.mutate(body);
    },
  };
}

export const useRegister = (onDone: (said: Registered) => void) =>
  useAct<RegisterBody, Registered>(REGISTER_PATH, Registered, onDone);

export const useCheckout = (onDone: (said: CheckedOut) => void) =>
  useAct<CheckoutBody, CheckedOut>(CHECKOUT_PATH, CheckedOut, onDone);

/** A command as a POSIX shell reads it back: each word in single quotes unless it is plain. */
export const shell = (words: readonly string[]) =>
  words
    .map((word) =>
      /^[A-Za-z0-9_./:@=+~-]+$/.test(word)
        ? word
        : `'${word.replaceAll("'", "'\\''")}'`,
    )
    .join(" ");
