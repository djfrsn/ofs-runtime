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
import { useState } from "react";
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

/** Whether this control room may do a person's acts, with the reason when it may not. */
export type Person =
  | { readonly may: true }
  | { readonly may: false; readonly reason: string };

/** Whether this control room may do a person's acts; undefined while that is not known. */
export function usePerson(): Person | undefined {
  const { ask } = useServices();
  const { data } = useQuery(sessionQuery(ask));
  if (data === undefined) return undefined;
  const { acts } = data;
  if (acts.kind === "person") return { may: true };
  return {
    may: false,
    reason:
      acts.kind === "none"
        ? acts.reason
        : `This control room acts as the delegate ${acts.name}, and setting a machine up is a person's.`,
  };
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

const useCheckout = (onDone: (said: CheckedOut) => void) =>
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

/** Why a repository has no checkout, in the runtime's two words for it; else the words it gave. */
export function whyNoCheckout(
  reason: string,
  words: { readonly unmapped: string; readonly gone: string },
): string {
  if (reason === "unmapped") return words.unmapped;
  return reason === "gone" ? words.gone : reason;
}

/**
 * The field that gives a repository the folder of its clone: what is typed, whether it may be
 * sent, and what the server said of it.
 */
export function useFolderOf(
  repository: string,
  onDone: (said: CheckedOut) => void,
) {
  const person = usePerson();
  const [path, setPath] = useState("");
  const typed = path.trim();
  const { sending, refused, send } = useCheckout(onDone);
  const may = person?.may === true && typed !== "" && !sending;
  const submit = () => {
    if (may) send({ repository, path: typed });
  };
  const cannot = person?.may === false ? person.reason : undefined;
  return {
    path,
    setPath,
    may,
    sending,
    refused,
    submit,
    onKeyDown: (event: { readonly key: string }) => {
      if (event.key === "Enter") submit();
    },
    /** Why this control room sends nothing; undefined when it may. */
    cannot,
    /** The command that does the same, where the page did not: undefined when it has no need of it. */
    command:
      cannot === undefined && refused === undefined
        ? undefined
        : (refused?.command ??
          shell([
            "ofs",
            "checkout",
            repository,
            typed === "" ? "<folder>" : typed,
          ])),
  };
}
