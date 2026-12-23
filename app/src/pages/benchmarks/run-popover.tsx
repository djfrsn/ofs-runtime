import { Button } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { Icon } from "../../kit/icon.tsx";
import { Popover } from "../../kit/overlay.tsx";
import { Text } from "../../kit/text.tsx";

/** The button that starts a run opens the command: the page starts none. */
export const RunPopover = (props: {
  readonly word: string;
  readonly suite: string;
}) => (
  <Popover
    title={props.word === "Run" ? "Run this suite" : "Run the suite again"}
    trigger={
      <Button look="primary" size="large">
        <Icon name="play" />
        {props.word}
      </Button>
    }
  >
    <Text text="In your terminal. The run is listed here when it has ended." />
    <Command command={`ofs bench ${props.suite}`} />
  </Popover>
);
