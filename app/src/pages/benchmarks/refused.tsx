import type { ActRefused } from "../../data/acts.ts";
import { Command } from "../../kit/command.tsx";
import { Stack } from "../../kit/layout.tsx";
import { Text } from "../../kit/text.tsx";

/** At a button: why the server did not take what it sent, and the command that does the same. */
export const Refused = (props: {
  /** What did not happen: `Not queued`. */
  readonly what: string;
  readonly refused: ActRefused | undefined;
}) =>
  props.refused !== undefined && (
    <div role="alert">
      <Stack gap="small">
        <Text text={`${props.what}: ${props.refused.message}`} />
        {props.refused.command !== undefined && (
          <Command command={props.refused.command} />
        )}
      </Stack>
    </div>
  );
