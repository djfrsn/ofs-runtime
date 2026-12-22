/**
 * **Triggers**: each poll trigger of the factory with its schedule, the result of its last poll
 * and when it is next due, and a link to each task that poll started (`ofs triggers`,
 * docs/cli.md). When no `ofs start` process runs, it says the triggers are not polled instead of
 * a due time. It follows the polls the live stream announces, which come whether or not a poll
 * started a task, and this factory's events.
 */
import type {
  FactoryTriggersResponse,
  PollView,
  TriggerView,
} from "../../../../src/ui/server/api-types.ts";
import { plural, stamp } from "../../format.ts";
import type { Resource } from "../../data/services.tsx";
import { Badge } from "../../kit/badge.tsx";
import { SidePanel } from "./parts.tsx";
import { taskAddress } from "./words.ts";

/** The counts of a poll, as `ofs triggers` names them. */
function counts(poll: PollView): string {
  return `${plural(poll.items, "item")}, ${poll.new} new, ${poll.started.length} started, ${poll.held.length} held, ${poll.refused.length} refused`;
}

/** How many polls in a row the trigger failed, in the words of `ofs triggers`. */
function failedText(trigger: TriggerView): string {
  const atLeast = trigger.failedInRowAtLeast ? "at least " : "";
  return `failed ${atLeast}${plural(trigger.failedInRow, "poll")} in a row`;
}

function LastPoll(props: { readonly trigger: TriggerView }) {
  const { trigger } = props;
  const poll = trigger.lastPoll;
  if (poll === undefined)
    return <p className="m-0 text-sm text-muted">Never polled.</p>;
  return (
    <div data-slot="trigger-last-poll" className="text-sm">
      <p className="m-0 flex flex-wrap items-baseline gap-2xs">
        <span className="text-muted">Last poll {stamp(poll.at)}</span>
        {poll.result === "ok" ? (
          <Badge>ok</Badge>
        ) : (
          <Badge tone="accent" icon="error">
            failed
          </Badge>
        )}
        <span>{counts(poll)}</span>
      </p>
      {poll.reason === undefined ? null : (
        <p className="m-0 mt-3xs">{poll.reason}</p>
      )}
      {trigger.failedInRow === 0 ? null : (
        <p data-slot="trigger-failed-in-row" className="m-0 mt-3xs">
          {failedText(trigger)}
        </p>
      )}
      {poll.started.length === 0 ? null : (
        <p className="m-0 mt-3xs flex flex-wrap gap-x-xs">
          <span className="text-muted">started</span>
          {poll.started.map((s) => (
            <a
              key={s.taskId}
              href={taskAddress(s.taskId)}
              data-verbatim="true"
              className="verbatim font-mono"
            >
              {`${s.taskId} (${s.key})`}
            </a>
          ))}
        </p>
      )}
    </div>
  );
}

function Trigger(props: {
  readonly trigger: TriggerView;
  readonly polling: boolean;
}) {
  const t = props.trigger;
  const due = !props.polling
    ? "Not polled: no ofs start process is running."
    : t.nextDue === undefined
      ? "Never due: no time of its schedule comes."
      : `Next due ${stamp(t.nextDue)}`;
  return (
    <li
      data-slot="map-trigger"
      className="frame-t border-line py-xs first:border-t-0"
    >
      <p className="m-0 flex flex-wrap items-baseline gap-xs">
        <span className="font-mono font-semibold">{t.automation}</span>
        <code className="font-mono text-sm">{t.schedule.join(", ")}</code>
      </p>
      <LastPoll trigger={t} />
      <p data-slot="trigger-due" className="m-0 mt-3xs text-sm text-muted">
        {due}
      </p>
    </li>
  );
}

function Body(props: { readonly triggers: Resource<FactoryTriggersResponse> }) {
  const { triggers } = props;
  if (triggers.kind === "loading")
    return <p className="m-0 text-muted">Loading…</p>;
  if (triggers.kind === "failed")
    return (
      <p className="m-0 text-muted">
        The triggers could not be loaded: {triggers.message}
      </p>
    );
  const data = triggers.data;
  if (data.problem !== undefined)
    return (
      <p className="m-0 text-muted">
        The triggers could not be read: {data.problem}
      </p>
    );
  if (data.triggers.length === 0)
    return <p className="m-0 text-muted">This factory has no poll triggers.</p>;
  return (
    <>
      {data.polling ? null : (
        <p data-slot="triggers-not-polled" className="m-0 text-accent-ink">
          The triggers are not being polled: no ofs start process is running.
        </p>
      )}
      <ul data-slot="map-triggers" className="m-0 list-none p-0">
        {data.triggers.map((t) => (
          <Trigger key={t.automation} trigger={t} polling={data.polling} />
        ))}
      </ul>
    </>
  );
}

export function TriggersPanel(props: {
  readonly triggers: Resource<FactoryTriggersResponse>;
}) {
  return (
    <SidePanel id="map-triggers-title" title="Triggers">
      <Body triggers={props.triggers} />
    </SidePanel>
  );
}
