/** What the Scorers and the Benchmarks pages both draw. */
import type { ReactNode } from "react";
import { Button } from "../../kit/button.tsx";
import { Facts } from "../../kit/facts.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Row, Stack } from "../../kit/layout.tsx";
import { Text } from "../../kit/text.tsx";
import { Tooltip } from "../../kit/tooltip.tsx";

/**
 * A control the design has and the control room cannot work yet: drawn where it stands there, off,
 * and it says so to who points at it or reaches it by keyboard.
 */
export const Off = (props: {
  readonly text: string;
  /** What it is about, read to who does not see where it stands. */
  readonly about: string;
  readonly look?: "primary" | "secondary" | "ghost";
  readonly size?: "small" | "large";
  /** Before the text. */
  readonly icon?: "add" | "outside" | "clock" | "pencil";
  /** After the text: it would open a list. */
  readonly after?: "open";
}) => (
  <Tooltip text="Not built yet">
    <Button
      look={props.look ?? "secondary"}
      size={props.size ?? "small"}
      aria-disabled
    >
      {props.icon !== undefined && <Icon name={props.icon} />}
      {props.text}
      {props.after !== undefined && <Icon name={props.after} />}
      <span className="kit-spoken">: {props.about}</span>
    </Button>
  </Tooltip>
);

/** An icon, words that take the room there is, and a control at the end, on one line. */
export const Split = (props: { readonly children: ReactNode }) => (
  <Row apart gap="snug">
    {props.children}
  </Row>
);

/** A small name over what is so: one of several in a grid. A dash where nothing is known. */
export const Figure = (props: {
  readonly label: string;
  readonly value: string | undefined;
  /** Why there is a dash, as its title. */
  readonly why?: string;
}): ReactNode => (
  <Stack gap="none">
    <Facts look="note">{props.label}</Facts>
    {props.value === undefined ? (
      <span title={props.why ?? "Not recorded"}>
        <Text text="–" />
      </span>
    ) : (
      <Text text={props.value} />
    )}
  </Stack>
);

/** A share as a whole number of percent. */
export const percentOf = (share: number) => Math.round(share * 100);
