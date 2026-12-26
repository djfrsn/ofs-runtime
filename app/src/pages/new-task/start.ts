/**
 * Starting the task from the page: whether the session may (asked of the server, never guessed),
 * the sending, and what the server said. The server queues the task and a runner runs it; the page
 * goes to the task it was told of.
 */
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useRef } from "react";
import {
  ActRefused,
  mayStart,
  sendStart,
  sessionQuery,
  type StartBody,
} from "../../data/acts.ts";
import { useToast } from "../../kit/toast.tsx";
import { taskAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import { START_COMMAND } from "../task/commands.ts";
import { clearDrafts } from "./drafts.ts";
import { branchesKey } from "./reads.ts";

export interface Starting {
  /** Undefined until the server has said; else whether this session may start a task, or why not. */
  readonly may: true | string | undefined;
  /** True from the click until the page has gone to the task. */
  readonly sending: boolean;
  /** What the server said of the last request, when it did not take it. */
  readonly refused: ActRefused | undefined;
  readonly start: (task: StartBody) => void;
}

/** What is said for a server that answers who acts and not whether a task may be started. */
const CANNOT = "This control room's server cannot start a task.";

/** For the form of `factory`: one start at a time, also when the page was left and opened again. */
export function useStart(factory: string): Starting {
  const { ask, send, addresses } = useServices();
  const client = useQueryClient();
  const toast = useToast();
  const session = useQuery(sessionQuery(ask));
  // Held from the click itself: two clicks before the page is drawn again start one task.
  const held = useRef(false);
  const mutationKey = ["start-task", factory];
  const underWay = useIsMutating({ mutationKey }) > 0;
  const starting = useMutation({
    mutationKey,
    mutationFn: (body: StartBody) => sendStart({ ask, send, client }, body),
    onSuccess: ({ task, runnerAlive }) => {
      clearDrafts(factory);
      if (!runnerAlive)
        toast({
          state: "warn",
          word: "Queued",
          title: "No runner is alive",
          description: `The task starts when one does: ${START_COMMAND}.`,
          id: `started-${task.id}`,
        });
      addresses.go(taskAddress(task.factory, task.id));
      return client.invalidateQueries({ queryKey: ["overview"] });
    },
    onError: () => {
      held.current = false;
      // The branch may be what it was refused for.
      void client.invalidateQueries({ queryKey: branchesKey(factory) });
    },
  });
  return {
    may: mayStart(session.data, CANNOT),
    sending: underWay || starting.isSuccess,
    refused:
      starting.error === null
        ? undefined
        : starting.error instanceof ActRefused
          ? starting.error
          : new ActRefused("The request could not be sent."),
    start: (task) => {
      if (held.current || client.isMutating({ mutationKey }) > 0) return;
      held.current = true;
      starting.mutate(task);
    },
  };
}
