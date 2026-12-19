/**
 * Whether anything is running the tasks, as plain as the heading beside it: it decides whether
 * what the page shows is moving at all. Beside it, the run slots in use; when no process is alive
 * and tasks are queued or running, a callout says they will not move until `ofs start` runs.
 */
import type { MachineView } from "../../../../src/ui/server/api-types.ts";
import { plural } from "../../format.ts";
import { Callout } from "../../kit/alert.tsx";
import { CommandBox } from "../../kit/command.tsx";
import { cx } from "../../kit/cx.ts";
import { StatusIcon } from "../../kit/icons.tsx";

export function RuntimeLine(props: { readonly machine: MachineView }) {
  const { machine } = props;
  const alive = machine.runtimeAlive;
  return (
    <>
      <p
        role="status"
        data-slot="runtime-state"
        data-alive={alive ? "true" : "false"}
        className={cx(
          "m-0 flex items-center gap-xs text-md",
          alive ? "text-ink-2" : "text-accent-ink",
        )}
      >
        <StatusIcon status={alive ? "running" : "queued"} />
        <strong className="font-semibold">
          {alive
            ? "runtime process running"
            : "no runtime process: queued and running tasks will not move"}
        </strong>
      </p>
      <p data-slot="run-slots" className="m-0 text-muted">
        <strong className="text-ink">
          {machine.slotsUsed} of {machine.limit}
        </strong>{" "}
        run slots in use
      </p>
    </>
  );
}

export function StalledCallout(props: {
  readonly queued: number;
  readonly running: number;
}) {
  const stalled = [
    props.queued > 0 ? plural(props.queued, "queued task") : "",
    props.running > 0 ? plural(props.running, "running task") : "",
  ]
    .filter((part) => part !== "")
    .join(" and ");
  return (
    <Callout>
      <p className="m-0">
        <strong>{stalled} will not move</strong> until a runtime process runs
        them. Start one in a terminal:
      </p>
      <div className="max-w-105">
        <CommandBox command="ofs start" />
      </div>
    </Callout>
  );
}
