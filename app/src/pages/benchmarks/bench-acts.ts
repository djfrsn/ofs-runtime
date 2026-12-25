/**
 * A person starts, hurries and cancels a benchmark run from its page (`src/app/act-bench.ts`): who
 * the page acts as, the sending, and what the server said of it. Whether an act may be done is the
 * server's word; the page only draws no button for who it would refuse.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import {
  BENCH_CANCEL_PATH,
  BENCH_NOW_PATH,
  BENCH_START_PATH,
  BenchActed,
  type BenchStartBody,
} from "../../../../src/app/act-bench.ts";
import { ActRefused, sendAct, sessionQuery } from "../../data/acts.ts";
import { useServices } from "../../shell/services.ts";

/** Whether the reader starts, hurries and cancels runs; `why` they may not. */
interface May {
  readonly allowed: boolean;
  readonly why?: string;
}

/** Undefined until the server has said who acts. */
export function useMayBench(): May | undefined {
  const { ask } = useServices();
  const acts = useQuery(sessionQuery(ask)).data?.acts;
  if (acts === undefined) return undefined;
  if (acts.kind === "person") return { allowed: true };
  const why =
    acts.kind === "delegate"
      ? `${acts.name} is a delegate, and only a person starts, hurries or cancels a benchmark run.`
      : `Only a person starts, hurries or cancels a benchmark run. ${acts.reason}`;
  return { allowed: false, why };
}

const refusalOf = (error: Error | null): ActRefused | undefined =>
  error === null
    ? undefined
    : error instanceof ActRefused
      ? error
      : new ActRefused("The request could not be sent.");

/** Queues a run, and says which one it is. */
export function useStartBench(onQueued: (run: string) => void) {
  const { ask, send } = useServices();
  const client = useQueryClient();
  // Held from the click itself: two clicks before the page is drawn again queue one run.
  const held = useRef(false);
  const starting = useMutation({
    mutationFn: (body: BenchStartBody) =>
      sendAct(
        { ask, send, client },
        { path: BENCH_START_PATH, body, said: BenchActed },
      ),
    onSuccess: ({ run }) => {
      // The list has it when the page of the run asks who it is.
      void client.invalidateQueries({ queryKey: ["measure"] });
      onQueued(run.id);
    },
    onError: () => {
      held.current = false;
    },
  });
  return {
    sending: starting.isPending || starting.isSuccess,
    refused: refusalOf(starting.error),
    start: (body: BenchStartBody) => {
      if (held.current) return;
      held.current = true;
      starting.mutate(body);
    },
  };
}

/** Puts a run ahead of the tasks that wait, or cancels it. */
export function useRunAct(act: "now" | "cancel", run: string) {
  const { ask, send } = useServices();
  const client = useQueryClient();
  const acting = useMutation({
    mutationFn: () =>
      sendAct(
        { ask, send, client },
        {
          path: act === "now" ? BENCH_NOW_PATH : BENCH_CANCEL_PATH,
          body: { run },
          said: BenchActed,
        },
      ),
    // Refused, it may have ended meanwhile: the page reads how it stands either way.
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["bench-run", run] }),
        client.invalidateQueries({ queryKey: ["measure"] }),
      ]),
  });
  return {
    sending: acting.isPending,
    refused: refusalOf(acting.error),
    send: () => acting.mutate(),
  };
}
