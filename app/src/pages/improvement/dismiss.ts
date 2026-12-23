/**
 * Dismissing a proposal from the page: who the page acts as, the sending, and what the server said
 * of it. After a dismissal the server took, the page reads the proposal and the list again; the
 * proposal is shown as dismissed by that read and by nothing here.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type DismissBody,
  DISMISS_PATH,
  Dismissed,
} from "../../../../src/app/act-improve.ts";
import { ActRefused, sendAct, sessionQuery } from "../../data/acts.ts";
import { useToast } from "../../kit/toast.tsx";
import { useServices } from "../../shell/services.ts";
import { shellWord } from "./words.ts";

export interface Dismissal {
  /** False until the server has said who the page acts as. */
  readonly ready: boolean;
  /** Why whoever is at the page cannot dismiss; undefined for a person, who can. */
  readonly locked: string | undefined;
  /** True from the click until the proposal, read again, is no longer open. */
  readonly sending: boolean;
  readonly refused: ActRefused | undefined;
  readonly send: (reason: string) => void;
}

/** The command that does the same from a terminal, in any folder. */
export function dismissCommand(asked: {
  readonly factory: string;
  readonly proposal: string;
  readonly reason: string;
}): string {
  const words = ["ofs", "improve", "dismiss", shellWord(asked.proposal)];
  const reason = asked.reason.trim();
  if (reason !== "") words.push("--reason", shellWord(reason));
  words.push("--factory", shellWord(asked.factory));
  return words.join(" ");
}

export function useDismissal(factory: string, proposal: string): Dismissal {
  const { ask, send } = useServices();
  const client = useQueryClient();
  const toast = useToast();
  const session = useQuery(sessionQuery(ask));
  const again = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["improvement", factory] }),
      client.invalidateQueries({ queryKey: ["overview"] }),
    ]);
  const dismissal = useMutation({
    mutationFn: (body: DismissBody) =>
      sendAct(
        { ask, send, client },
        { path: DISMISS_PATH, body, said: Dismissed },
      ),
    // No event says that a proposal was dismissed: the page reads again itself.
    onSuccess: again,
    onError: (refused) => {
      // Somebody else dismissed it, or its record is gone: the form goes when it is read again,
      // so the reason is said where it stays.
      if (refused instanceof ActRefused && refused.gone)
        toast({
          state: "fail",
          word: "Not recorded",
          title: "The proposal was not dismissed",
          description: refused.message,
          id: `refused-${proposal}`,
        });
      return again();
    },
  });
  const acts = session.data?.acts;
  const locked =
    acts === undefined || acts.kind === "person"
      ? undefined
      : acts.kind === "delegate"
        ? `${acts.name} is a delegate, and only a person dismisses a proposal.`
        : acts.reason;
  return {
    ready: acts !== undefined,
    locked,
    sending: dismissal.isPending || dismissal.isSuccess,
    refused:
      dismissal.error === null
        ? undefined
        : dismissal.error instanceof ActRefused
          ? dismissal.error
          : new ActRefused("The dismissal could not be sent."),
    send: (reason) =>
      dismissal.mutate({
        factory,
        proposal,
        ...(reason.trim() !== "" && { reason: reason.trim() }),
      }),
  };
}
