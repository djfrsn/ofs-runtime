/**
 * Overview (`#/`): whether a runtime process is running, what needs a person (open gates, oldest
 * first, and failed tasks), and one card per factory with what runs and what it cost. Follows
 * the event feed: a new event reloads it.
 */
import type {
  FactoryProblemView,
  OverviewResponse,
} from "../../../../src/ui/server/api-types.ts";
import { overviewSchema } from "../../data/schemas.ts";
import { useResource } from "../../data/services.tsx";
import { ErrorBox } from "../../kit/alert.tsx";
import { CountBadge } from "../../kit/badge.tsx";
import { EmptyState } from "../../kit/empty-state.tsx";
import { SectionTitle, ViewTitle } from "../../kit/text.tsx";
import { GATE_REFRESH } from "../shared/gate-card.tsx";
import { FactoryCard } from "./factory-card.tsx";
import { NeedsYou } from "./needs-you.tsx";
import { RuntimeLine, StalledCallout } from "./runtime-line.tsx";

function Problems(props: { readonly problems: readonly FactoryProblemView[] }) {
  return (
    <section aria-labelledby="problems-title" data-slot="problems">
      <SectionTitle id="problems-title">Not shown</SectionTitle>
      <ul className="m-0 pl-lg">
        {props.problems.map((problem) => (
          <li key={problem.id} className="my-2xs">
            <strong>{problem.name}</strong>{" "}
            <span className="text-muted">{problem.message}</span>
            {problem.kind === "missing" ? (
              <>
                {" — start a task: "}
                <code>{`ofs run --factory ${problem.name} "<request>"`}</code>
              </>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function NoFactory() {
  return (
    <>
      <ViewTitle>Overview</ViewTitle>
      <EmptyState
        title="No factory is registered on this machine"
        text="Register a factory folder, then hand it a task. The control room shows every registered factory of this $OFS_HOME."
        commands={[
          "ofs register <path-to-factory>",
          'ofs run "<what you want done>"',
        ]}
      />
    </>
  );
}

export function Overview(props: { readonly data: OverviewResponse }) {
  const { data } = props;
  if (data.registered === 0) return <NoFactory />;
  const running = data.factories.reduce((sum, f) => sum + f.counts.running, 0);
  const stalled =
    !data.machine.runtimeAlive && (data.queued > 0 || running > 0);
  return (
    <>
      <div
        data-slot="view-head"
        className="mb-md flex flex-wrap items-baseline gap-x-lg gap-y-xs"
      >
        <ViewTitle>Overview</ViewTitle>
        <RuntimeLine machine={data.machine} />
      </div>
      {stalled ? (
        <StalledCallout queued={data.queued} running={running} />
      ) : null}
      <NeedsYou gates={data.gates} failed={data.failed} now={data.now} />
      <section aria-labelledby="factories-title">
        <SectionTitle id="factories-title">
          Factories
          <CountBadge count={data.factories.length} what="factories" />
        </SectionTitle>
        {data.factories.length > 0 ? (
          <div
            data-slot="factory-grid"
            className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,27rem),1fr))] gap-md"
          >
            {data.factories.map((factory) => (
              <FactoryCard key={factory.id} factory={factory} />
            ))}
          </div>
        ) : null}
      </section>
      {data.problems.length > 0 ? <Problems problems={data.problems} /> : null}
    </>
  );
}

export function OverviewView() {
  const overview = useResource("/api/overview", overviewSchema, GATE_REFRESH);
  switch (overview.kind) {
    case "loading":
      return (
        <>
          <ViewTitle>Overview</ViewTitle>
          <p className="text-muted">Loading the overview…</p>
        </>
      );
    case "failed":
      return (
        <>
          <ViewTitle>Overview</ViewTitle>
          <ErrorBox
            title="The overview could not be loaded"
            message={overview.message}
          />
        </>
      );
    case "ready":
      return <Overview data={overview.data} />;
  }
}
