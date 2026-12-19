/**
 * The turn in flight, at the foot of the timeline: "Turn running since <time>" with what it is
 * about, the attempt, and the worker, adapter and model. When no runtime process is alive it says
 * the turn was started and nothing runs it now, never that it is running (docs/ui.md).
 */
import type { TurnInProgressView } from "../../../../src/ui/server/api-types.ts";
import { cx } from "../../kit/cx.ts";
import { age, stamp } from "../../format.ts";
import { Icon } from "../../kit/icons.tsx";

function about(turn: TurnInProgressView): string {
  if (turn.kind === "gate") return "a gate decision";
  if (turn.kind === "edge") return "an edge choice";
  if (turn.kind === "judge") return "a judgement";
  return `stage ${turn.stage ?? "?"}`;
}

/**
 * The ` · ` before what the turn is about, kept at the end of the text before it (joined to it by
 * a space that does not break): when the line wraps, the next line starts with words, never
 * with the separator.
 */
function Separator() {
  return <span className="text-sm text-muted">{"\u00a0·"}</span>;
}

export function RunningTurn(props: {
  readonly turn: TurnInProgressView;
  readonly now: string;
}) {
  const { turn } = props;
  const on =
    turn.adapter !== undefined && turn.model !== undefined
      ? `${turn.adapter} / ${turn.model}`
      : (turn.model ?? turn.adapter);
  const who = [turn.worker, on]
    .filter((part) => part !== undefined)
    .join(" · ");
  const when = `${stamp(turn.startedAt)} (${age(turn.startedAt, props.now)} ago)`;
  return (
    <p
      role="status"
      data-slot="running-turn"
      data-alive={turn.runtimeAlive ? "true" : "false"}
      className={cx(
        "m-0 mt-md flex flex-wrap items-center gap-xs rounded-card frame px-md py-xs",
        turn.runtimeAlive
          ? "border-accent-line bg-accent-tint"
          : "border-line-strong bg-surface-alt",
      )}
    >
      <Icon name="turn" size={13} />
      {turn.runtimeAlive ? (
        <span>
          <strong>Turn running</strong> since {when}
          <Separator />
        </span>
      ) : (
        <span>
          <strong>Turn started</strong> {when}; no runtime process is running it
          now
          <Separator />
        </span>
      )}
      <span className="text-sm text-muted">
        {about(turn)} · attempt {turn.attempt} · {who}
      </span>
    </p>
  );
}
