/** The heading of the queue: whether it is paused, and what is done with the whole of it. */
import type { ReactNode } from "react";
import { Button } from "../kit/button.tsx";
import { Icon } from "../kit/icon.tsx";
import { Tooltip } from "../kit/tooltip.tsx";
import { NEW_LANE } from "./lane-head.tsx";
import { PauseLine } from "./plan-parts.tsx";
import type { QueueActs } from "./queue-acts.ts";

/** Off, with the reason, for who may not change the queue. */
function HeadButton(props: {
  readonly may: QueueActs["may"];
  readonly look?: "primary";
  readonly grip?: string;
  readonly onPress: () => void;
  readonly children: ReactNode;
}) {
  const { may, look, grip, onPress, children } = props;
  const button = (
    <Button
      size="small"
      {...(look !== undefined && { look })}
      data-grip={grip}
      aria-disabled={may !== true}
      onClick={() => {
        if (may === true) onPress();
      }}
    >
      {children}
    </Button>
  );
  return may === true ? button : <Tooltip text={may ?? ""}>{button}</Tooltip>;
}

export function BoardHead(props: {
  readonly paused: boolean;
  readonly runnerStopped: boolean;
  readonly may: QueueActs["may"];
  readonly onPause: (pause: boolean) => void;
  readonly onNew: () => void;
}) {
  const { paused, runnerStopped, may, onPause, onNew } = props;
  return (
    <div className="ofs-queue-head">
      <h2>Queue</h2>
      {paused && (
        <span className="ofs-queue-paused">
          <PauseLine />
          Paused
        </span>
      )}
      {runnerStopped && (
        <span className="ofs-plans-stopped">
          <PauseLine />
          Runner stopped
        </span>
      )}
      <span className="ofs-queue-acts">
        <HeadButton
          may={may}
          {...(paused && { look: "primary" })}
          onPress={() => onPause(!paused)}
        >
          <Icon name={paused ? "play" : "pause"} size="small" />
          {paused ? "Resume queue" : "Pause queue"}
        </HeadButton>
        <HeadButton may={may} grip={NEW_LANE} onPress={onNew}>
          <Icon name="add" size="small" />
          New lane
        </HeadButton>
      </span>
    </div>
  );
}
