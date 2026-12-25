/**
 * The answer of a gate, sent from the page: whether the session may answer it and with which
 * answers (asked of the server, never guessed), the sending, and what the server said of it. After
 * an answer the server took, the page reads the task again; the gate is shown as answered by that
 * read and by nothing here.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ActRefused,
  type AnswerBody,
  type GateRights,
  gateRightsQuery,
  sendAnswer,
  sessionQuery,
} from "../../data/acts.ts";
import { clearDraft } from "../../kit/draft.ts";
import { useToast } from "../../kit/toast.tsx";
import { useServices } from "../../shell/services.ts";
import type { OpenGateData, TaskData } from "./reads.ts";
import { START_COMMAND } from "./commands.ts";
import { gateDraft } from "./drafts.ts";

export interface GateAnswer {
  /** Undefined until the server has said what the session may do here. */
  readonly rights: GateRights | undefined;
  /** The delegate the page answers as; undefined for a person, and for a session that cannot act. */
  readonly delegate: string | undefined;
  /** True from the click until the task, read again, has no such gate. */
  readonly sending: boolean;
  /** What the server said of the last answer, when it did not take it. */
  readonly refused: ActRefused | undefined;
  readonly send: (answer: Omit<AnswerBody, "gate">) => void;
}

export function useGateAnswer(
  gate: Pick<OpenGateData, "id">,
  task: Pick<TaskData, "id"> & {
    readonly factory: Pick<TaskData["factory"], "id">;
  },
): GateAnswer {
  const { ask, send } = useServices();
  const client = useQueryClient();
  const toast = useToast();
  const factory = task.factory.id;
  const rights = useQuery(gateRightsQuery(ask, factory, task.id, gate.id));
  const session = useQuery(sessionQuery(ask));
  const answer = useMutation({
    mutationFn: (body: AnswerBody) => sendAnswer({ ask, send, client }, body),
    onSuccess: ({ runnerAlive }) => {
      clearDraft(gateDraft(factory, gate.id));
      if (!runnerAlive)
        toast({
          state: "warn",
          word: "Answered",
          title: "No runner is alive",
          description: `The task goes on when one starts: ${START_COMMAND}.`,
          id: `answered-${gate.id}`,
        });
      // The stream says so too; where it is down, this is what shows the answer.
      return Promise.all([
        client.invalidateQueries({ queryKey: ["task", task.id] }),
        client.invalidateQueries({ queryKey: ["improvement", factory] }),
        client.invalidateQueries({ queryKey: ["overview"] }),
      ]);
    },
    onError: (refused) => {
      // The gate was answered by somebody else, or its task ended: the form goes when the task
      // is read again, so the reason is said where it stays.
      if (refused instanceof ActRefused && refused.gone)
        toast({
          state: "fail",
          word: "Not recorded",
          title: "The answer was not recorded",
          description: refused.message,
          id: `refused-${gate.id}`,
        });
      // What the session may do, and what the task is, can have changed with what was refused.
      return Promise.all([
        client.invalidateQueries({ queryKey: ["gate-rights", gate.id] }),
        client.invalidateQueries({ queryKey: ["task", task.id] }),
        client.invalidateQueries({ queryKey: ["improvement", factory] }),
      ]);
    },
  });
  const acts = session.data?.acts;
  return {
    rights: rights.data,
    delegate: acts?.kind === "delegate" ? acts.name : undefined,
    sending: answer.isPending || answer.isSuccess,
    refused:
      answer.error === null
        ? undefined
        : answer.error instanceof ActRefused
          ? answer.error
          : new ActRefused("The answer could not be sent."),
    send: (body) => answer.mutate({ ...body, gate: gate.id }),
  };
}
