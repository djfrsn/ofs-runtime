/** The heading of the queue: whether it is paused, and what is done with the whole of it. */
import { Fragment, type ReactNode } from "react";
import { Button } from "../kit/button.tsx";
import { Icon } from "../kit/icon.tsx";
import { Tooltip } from "../kit/tooltip.tsx";
import { taskAddress } from "../shell/address.ts";
import { NEW_LANE } from "./lane-head.tsx";
import { PauseLine } from "./plan-parts.tsx";
import type { QueueActs } from "./queue-acts.ts";
import type { QueuedTask } from "./queue-reads.ts";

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

/** That it paused by itself, and the tasks that failed. */
function Stopped(props: {
  readonly factory: string;
  readonly by: readonly QueuedTask[];
}) {
  const { factory, by } = props;
  return (
    <p className="ofs-queue-stopped">
      Stopped by itself:{" "}
      {by.length === 0
        ? "the last tasks"
        : by.map(({ key, title, taskId }, at) => (
            <Fragment key={key}>
              {at > 0 && (at === by.length - 1 ? " and " : ", ")}
              <a href={taskAddress(factory, taskId ?? key)}>{title}</a>
            </Fragment>
          ))}{" "}
      failed or could not go on
    </p>
  );
}

export function BoardHead(props: {
  readonly factory: string;
  /** The tasks that made it pause by itself; nothing where it did not. */
  readonly stoppedBy: readonly QueuedTask[] | undefined;
  readonly paused: boolean;
  readonly runnerStopped: boolean;
  readonly may: QueueActs["may"];
  readonly onPause: (pause: boolean) => void;
  readonly onNew: () => void;
}) {
  const { factory, paused, stoppedBy, runnerStopped } = props;
  const { may, onPause, onNew } = props;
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
      {stoppedBy !== undefined && <Stopped factory={factory} by={stoppedBy} />}
    </div>
  );
}
