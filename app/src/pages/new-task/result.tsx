/**
 * What stands under the fields of New task: what the server said of a request it did not take, and
 * why this page starts no task, where it does not. Nothing where the page starts it.
 */
import { ActRefused } from "../../kit/gate-card.tsx";
import { Stack } from "../../kit/layout.tsx";
import { Text } from "../../kit/text.tsx";
import { sentence } from "../task/words.ts";
import type { Starting } from "./start.ts";

/** A reason of the server without the way to a terminal it ends with: the page shows no command. */
const reasonOf = (may: Starting["may"]) =>
  may === undefined || may === true
    ? undefined
    : sentence(may.replace(/\. Run the command in a terminal.*$/s, "."));

/** What the server said of missing criteria ends with how a terminal gives them: here they have a field. */
const refusalOf = ({ message }: NonNullable<Starting["refused"]>) =>
  message.replace(/: give them with `ofs run .*$/s, ".");

export function Result(props: {
  readonly may: Starting["may"];
  readonly refused: Starting["refused"];
}) {
  const { may, refused } = props;
  const barred = reasonOf(may);
  if (refused === undefined && barred === undefined) return null;
  return (
    <Stack gap="small">
      {refused !== undefined && (
        <ActRefused
          label="The task was not started"
          title="The task was not started"
          reason={refusalOf(refused)}
        />
      )}
      {barred !== undefined && <Text look="note" text={barred} />}
    </Stack>
  );
}
