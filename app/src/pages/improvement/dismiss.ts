/**
 * Dismissing a proposal from the page: who the page acts as, the sending, and what the server said
 * of it. After a dismissal the server took, the page reads the proposal and the list again; the
 * proposal is shown as dismissed by that read and by nothing here.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Refused } from "../../../../src/app/act.ts";
import {
  type DismissBody,
  DISMISS_PATH,
  Dismissed,
} from "../../../../src/app/act-improve.ts";
import { ActRefused, sessionQuery } from "../../data/acts.ts";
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

async function refusalOf(reply: Response): Promise<ActRefused> {
  const said = Refused.safeParse(await reply.json().catch(() => null));
  const gone = reply.status === 404 || reply.status === 409;
  return said.success
    ? new ActRefused(said.data.error, said.data.command, gone)
    : new ActRefused(`The server answered ${reply.status}.`);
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
    mutationFn: async (body: DismissBody) => {
      const post = (token: string) =>
        send(DISMISS_PATH, token, body).catch(() => {
          throw new ActRefused("The control room's server does not answer.");
        });
      const { token = "" } = await client.ensureQueryData(sessionQuery(ask));
      let reply = await post(token);
      // A server that was started again has another token: asked again, and sent once more.
      if (reply.status === 403) {
        const fresh = await client.fetchQuery({
          ...sessionQuery(ask),
          staleTime: 0,
        });
        if (fresh.token !== undefined && fresh.token !== token)
          reply = await post(fresh.token);
      }
      if (!reply.ok) throw await refusalOf(reply);
      return Dismissed.parse(await reply.json());
    },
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
