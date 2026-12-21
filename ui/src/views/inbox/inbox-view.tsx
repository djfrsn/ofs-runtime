/**
 * Inbox (`#/inbox`): everything a person has to decide, in one place. First every open gate of
 * every factory, oldest first, with what a person needs to answer it and the exact `ofs answer`
 * commands; then the failed tasks with their `ofs retry` command; then the answered gates, most
 * recent first. Nothing here answers a gate or retries a task: the page is read-only and says so.
 * Follows the event feed: a new event reloads it, and the reader's place stays; the failed tasks
 * are read again only on a task's own events.
 */
import type {
  FailedTaskView,
  InboxResponse,
} from "../../../../src/ui/server/api-types.ts";
import { overviewSchema } from "../../data/schemas.ts";
import { type ResourceOptions, useResource } from "../../data/services.tsx";
import { ErrorBox } from "../../kit/alert.tsx";
import type { Route } from "../../shell/routes.ts";
import { CountBadge } from "../../kit/badge.tsx";
import { Panel } from "../../kit/card.tsx";
import { EmptyState } from "../../kit/empty-state.tsx";
import { SectionTitle, ViewTitle } from "../../kit/text.tsx";
import { AnsweredGates, inboxPath } from "./answered.tsx";
import { FailedTasks } from "./failed-tasks.tsx";
import { GATE_REFRESH } from "../shared/gate-card.tsx";
import { OpenGate } from "./open-gate.tsx";
import { inboxSchema } from "./schema.ts";

function Head() {
  return (
    <div
      data-slot="view-head"
      className="mb-md flex flex-wrap items-baseline gap-x-lg gap-y-xs"
    >
      <ViewTitle>Inbox</ViewTitle>
      <p className="m-0 text-sm text-muted">
        Every gate waiting for a person, oldest first. The control room never
        answers one: run the command in your terminal.
      </p>
    </div>
  );
}

function OpenGates(props: { readonly data: InboxResponse }) {
  const { open, now } = props.data;
  return (
    <Panel
      labelledBy="inbox-open-title"
      tone={open.length > 0 ? "attention" : "plain"}
    >
      <SectionTitle id="inbox-open-title">
        {open.length > 0 ? (
          <span
            aria-hidden="true"
            data-slot="needs-mark"
            className="inline-block size-2.5 rotate-45 bg-accent"
          />
        ) : null}
        Open gates
        <CountBadge count={open.length} what="open gates" />
      </SectionTitle>
      {open.length === 0 ? (
        <p className="m-0 text-muted">No gate is waiting for you.</p>
      ) : (
        <div data-slot="gate-list" className="grid gap-lg">
          {open.map((gate) => (
            <OpenGate key={gate.id} gate={gate} now={now} />
          ))}
        </div>
      )}
    </Panel>
  );
}

function Inbox(props: {
  readonly data: InboxResponse;
  /** The failed tasks; null while they are loading or when they could not be. */
  readonly failed: readonly FailedTaskView[] | null;
  readonly failedError: string | null;
}) {
  const { data, failed } = props;
  const nothing =
    data.open.length === 0 &&
    data.answeredTotal === 0 &&
    (failed === null || failed.length === 0) &&
    props.failedError === null;
  if (nothing) {
    return (
      <>
        <ViewTitle>Inbox</ViewTitle>
        <EmptyState
          title="No gate has ever opened on this machine"
          text="A gate opens when a blueprint asks a person to decide. Hand a factory some work; its gates appear here."
          commands={['ofs run "<what you want done>"']}
        />
      </>
    );
  }
  return (
    <>
      <Head />
      <OpenGates data={data} />
      <FailedTasks failed={failed} error={props.failedError} now={data.now} />
      <AnsweredGates data={data} />
    </>
  );
}

/**
 * The overview is read here for its failed tasks only, so it is read again only on a task's own
 * events (`task.*`): `task.failed` (a task fails, with its reason; the runtime's one way to fail a
 * task appends it), `task.retried` and `task.cancelled` (it stops being failed), and
 * `task.override` (a person's change to a task). The other `task.*` events are few, one or two
 * per task, so naming the types one by one would save little and risk missing a new one.
 */
const FAILED_ONLY = { filter: { types: ["task."] } } satisfies ResourceOptions;

/** The inbox has no address parameters; `route` is what every view is given. */
export function InboxView(_props: { readonly route: Route }) {
  const inbox = useResource(inboxPath(0), inboxSchema, GATE_REFRESH);
  const overview = useResource("/api/overview", overviewSchema, FAILED_ONLY);
  switch (inbox.kind) {
    case "loading":
      return (
        <>
          <Head />
          <p className="text-muted">Loading the inbox…</p>
        </>
      );
    case "failed":
      return (
        <>
          <Head />
          <ErrorBox
            title="The inbox could not be loaded"
            message={inbox.message}
          />
        </>
      );
    case "ready":
      return (
        <Inbox
          data={inbox.data}
          failed={overview.kind === "ready" ? overview.data.failed : null}
          failedError={overview.kind === "failed" ? overview.message : null}
        />
      );
  }
}
