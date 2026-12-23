/** A control that is drawn and cannot be worked yet, as the Scorers and the Benchmarks pages have several. */
import { Button } from "./button.tsx";
import { Icon } from "./icon.tsx";
import { Tooltip } from "./tooltip.tsx";

/**
 * A control the design has and the control room cannot work yet: drawn where it stands there, off,
 * and it says so to who points at it or reaches it by keyboard.
 */
export const Off = (props: {
  readonly text: string;
  /** What it is about, read to who does not see where it stands. */
  readonly about: string;
  readonly look?: "primary" | "secondary" | "ghost" | "link";
  /** `full` is a button of a page's head, `setting` one at the end of a setting's row. */
  readonly size?: "small" | "full" | "setting";
  /** Before the text. */
  readonly icon?: "add" | "outside" | "clock" | "pencil" | "play" | "code";
  /** After the text: it would open a list. */
  readonly after?: "open";
}) => (
  <Tooltip text="Not built yet">
    <Button
      look={props.look ?? "secondary"}
      {...(props.size !== "full" && { size: props.size ?? "small" })}
      aria-disabled
    >
      {props.icon !== undefined && <Icon name={props.icon} />}
      {props.text}
      {props.after !== undefined && <Icon name={props.after} />}
      <span className="kit-spoken">: {props.about}</span>
    </Button>
  </Tooltip>
);
