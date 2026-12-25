/**
 * **Run now**, and **Poll now** for a poll: the request to run an automation once, on or off in
 * its file. The server keeps it and the runner takes it at its next look; what became of it is
 * said in a toast, and until it is taken the page shows that it waits (`waitingWords`).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AUTOMATION_RUN_PATH,
  AutomationAsked,
} from "../../../../src/app/act-automation.ts";
import {
  ActRefused,
  mayStart,
  sendAct,
  sessionQuery,
} from "../../data/acts.ts";
import { Button } from "../../kit/button.tsx";
import { Icon } from "../../kit/icon.tsx";
import { type ToastMessage, useToast } from "../../kit/toast.tsx";
import { Tooltip } from "../../kit/tooltip.tsx";
import { useServices } from "../../shell/services.ts";
import { START_COMMAND } from "../task/commands.ts";

const CANNOT = "This control room's server cannot run an automation.";

/** What is said of a request the server kept. */
function keptWords(title: string, asked: AutomationAsked): ToastMessage {
  const twice = asked.kept ? "" : " It was asked for already, and runs once.";
  return asked.runnerAlive
    ? {
        state: "ok",
        word: "Asked for",
        title: `${title} runs soon`,
        description: `The runner ${asked.does === "poll" ? "polls" : "starts its task"} at its next look.${twice}`,
      }
    : {
        state: "warn",
        word: "Waiting",
        title: "No runner is on",
        description: `Nothing starts until one is: ${START_COMMAND}.${twice}`,
      };
}

function useRunNow(factory: string, name: string, title: string) {
  const { ask, send } = useServices();
  const client = useQueryClient();
  const toast = useToast();
  const session = useQuery(sessionQuery(ask));
  const running = useMutation({
    mutationFn: () =>
      sendAct(
        { ask, send, client },
        {
          path: AUTOMATION_RUN_PATH,
          body: { factory, automation: name },
          said: AutomationAsked,
        },
      ),
    onSuccess: (asked) => {
      toast({ ...keptWords(title, asked), id: `run-${name}` });
      // No event says that a request waits: the page reads again itself.
      return client.invalidateQueries({ queryKey: ["automations", factory] });
    },
    onError: (refused) =>
      toast({
        state: "fail",
        word: "Not asked for",
        title: `${title} does not run`,
        description:
          refused instanceof ActRefused
            ? `${refused.message}${refused.command === undefined ? "" : ` (${refused.command})`}`
            : "The request could not be sent.",
        id: `run-${name}`,
      }),
  });
  return {
    may: mayStart(session.data, CANNOT),
    sending: running.isPending,
    run: () => running.mutate(),
  };
}

export function RunNow(props: {
  readonly factory: string;
  readonly name: string;
  /** What the page calls it. */
  readonly title: string;
  readonly text: "Run now" | "Poll now";
  /** `ghost` at the end of a card, `row` in a row of a list; in a page's head without it. */
  readonly look?: "ghost" | "row";
}) {
  const { factory, name, title, text, look } = props;
  const { may, sending, run } = useRunNow(factory, name, title);
  const locked = may === true ? undefined : (may ?? "");
  const button = (
    <Button
      look={look === "ghost" ? "ghost" : "secondary"}
      {...(look !== undefined && { size: "small" as const })}
      loading={sending}
      loadingLabel="Asking"
      aria-disabled={locked !== undefined || undefined}
      onClick={locked === undefined ? run : undefined}
    >
      {look !== "row" && <Icon name={look === undefined ? "clock" : "play"} />}
      {text}
      <span className="kit-spoken">
        : {text === "Poll now" ? "polls" : "runs"} {title} once
      </span>
    </Button>
  );
  // Words for a hand that cannot press it: why, and the command that does the same.
  return locked === undefined || locked === "" ? (
    button
  ) : (
    <Tooltip text={`${locked} (ofs triggers run ${name})`} stays>
      {button}
    </Tooltip>
  );
}
