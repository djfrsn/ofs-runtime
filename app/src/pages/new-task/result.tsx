/**
 * What stands under the fields of New task: what the server said of a request it did not take,
 * whether the page starts the task or only a terminal does, and the command that starts it.
 */
import { Command } from "../../kit/command.tsx";
import { ActRefused } from "../../kit/gate-card.tsx";
import { Stack } from "../../kit/layout.tsx";
import { Text } from "../../kit/text.tsx";
import type { Starting } from "./start.ts";

/** The sentence over the command. */
function lead(props: {
  readonly may: Starting["may"];
  readonly attached: number;
}): string {
  if (props.may === undefined) return "The same from your terminal:";
  if (props.may !== true) return `${props.may} Run this in your terminal:`;
  if (props.attached > 0)
    return "A file is read where the command runs, so a task with attached files starts from your terminal:";
  return "Start task queues it for the runner. The same from your terminal:";
}

export function Result(props: {
  readonly request: string;
  /** Undefined while there is no request, or a field would be refused. */
  readonly command: string | undefined;
  readonly may: Starting["may"];
  readonly refused: Starting["refused"];
  readonly attached: number;
  /** Whether criteria were typed: the command names a file for them. */
  readonly criteria: boolean;
}) {
  const { command, refused } = props;
  const notice = refused !== undefined && (
    <ActRefused
      label="The task was not started"
      title="The task was not started"
      reason={refused.message}
    />
  );
  if (command === undefined)
    return (
      <Stack gap="small">
        {notice}
        <Text
          look="note"
          text={
            props.request.trim() === ""
              ? "Write a request, and the command that starts the task stands here."
              : "Put right what is marked above, and the command that starts the task stands here."
          }
        />
      </Stack>
    );
  return (
    <Stack gap="small">
      {notice}
      <Text look="note" text={lead(props)} />
      <Command command={command} />
      {props.criteria && (
        <Text
          look="note"
          text="The command reads criteria from a file: save them to one, and name it in the command."
        />
      )}
    </Stack>
  );
}
