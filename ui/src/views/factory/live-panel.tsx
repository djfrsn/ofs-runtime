/**
 * **Where the tasks are**: every unfinished task of the factory with the stage it sits at and how
 * long it has been in its status, each a link to the task. Its count says what it counts on a line
 * of its own under the heading (decision 194), so a narrow column never breaks it off at random.
 * It follows this factory's events.
 */
import type { FactoryLiveResponse } from "../../../../src/ui/server/api-types.ts";
import { age, plural } from "../../format.ts";
import type { Resource } from "../../data/services.tsx";
import { CountBadge } from "../../kit/badge.tsx";
import { SidePanel, TaskList, TaskRow } from "./parts.tsx";

const WHAT = "unfinished tasks of this factory";

function Body(props: { readonly live: Resource<FactoryLiveResponse> }) {
  const { live } = props;
  if (live.kind === "loading")
    return <p className="m-0 text-muted">Loading…</p>;
  if (live.kind === "failed")
    return (
      <p className="m-0 text-muted">
        Where the tasks are could not be loaded: {live.message}
      </p>
    );
  const { positions, now } = live.data;
  if (positions.length === 0)
    return (
      <p className="m-0 text-muted">
        No task of this factory is in the blueprint right now.
      </p>
    );
  return (
    <TaskList>
      {positions.map((p) => (
        <TaskRow key={p.id} id={p.id} title={p.title} status={p.status}>
          <span className="font-mono text-sm whitespace-nowrap">{p.stage}</span>
          <span className="text-sm whitespace-nowrap text-muted">
            {p.since === undefined ? "" : `${age(p.since, now)} in status`}
          </span>
        </TaskRow>
      ))}
    </TaskList>
  );
}

export function LivePanel(props: {
  readonly live: Resource<FactoryLiveResponse>;
}) {
  // A count not known yet, or that failed to load, is not shown: never shown as zero.
  const n =
    props.live.kind === "ready" ? props.live.data.positions.length : null;
  return (
    <SidePanel
      id="map-live-title"
      title={
        <>
          Where the tasks are
          {n === null ? null : (
            <>
              <CountBadge count={n} what={WHAT} />
              <span
                data-slot="count-what"
                className="basis-full text-sm font-normal text-muted"
              >
                {`${plural(n, "unfinished task")} of this factory`}
              </span>
            </>
          )}
        </>
      }
    >
      <Body live={props.live} />
    </SidePanel>
  );
}
