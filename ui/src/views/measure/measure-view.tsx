/**
 * Measure (`#/measure`, and `#/measure?run=<run-id>` for one benchmark run): how well each
 * factory's work scores, and what its benchmark runs compared. Read-only, from each factory's own
 * records through `/api/measure`; the page computes no number of its own. It follows the event
 * feed: a new event reloads it, and what the reader had open stays where it was.
 */
import type { MeasureResponse } from "../../../../src/ui/server/api-types.ts";
import { type Resource, useResource } from "../../data/services.tsx";
import { ErrorBox } from "../../kit/alert.tsx";
import { CountBadge } from "../../kit/badge.tsx";
import { EmptyState } from "../../kit/empty-state.tsx";
import { SectionTitle, ViewTitle } from "../../kit/text.tsx";
import type { Route } from "../../shell/routes.ts";
import { useState } from "react";
import { RunDetail } from "./run-detail.tsx";
import { RunList } from "./run-list.tsx";
import { measureSchema } from "./schema.ts";
import { Scorers } from "./scorers.tsx";

function Head() {
  return (
    <div
      data-slot="view-head"
      className="mb-md flex flex-wrap items-baseline gap-x-lg gap-y-xs"
    >
      <ViewTitle>Measure</ViewTitle>
      <p className="m-0 text-sm text-muted">
        What each factory’s own records say about its work: the verdicts of its
        scorers and the benchmark runs that compared its configurations.
      </p>
    </div>
  );
}

function Benchmarks(props: { readonly data: MeasureResponse }) {
  const { data } = props;
  return (
    <section
      aria-labelledby="measure-benchmarks"
      data-slot="measure-benchmarks"
    >
      <SectionTitle id="measure-benchmarks">
        Benchmarks
        <CountBadge count={data.runs.length} what="benchmark runs" />
      </SectionTitle>
      <p
        data-slot="measure-note"
        className="m-0 mb-sm max-w-180 text-sm text-muted"
      >
        Every run under each factory’s own folder, newest first. Choose one to
        see its configurations, its trials and its cost.
      </p>
      {data.runs.length === 0 ? (
        <EmptyState
          title="No benchmark has run here yet"
          text="A suite runs every configuration against the same tasks in a clean worktree, and the task’s own checks decide each outcome."
          commands={["ofs bench <suite>"]}
        />
      ) : (
        <RunList runs={data.runs} shownId={data.run?.runId ?? null} />
      )}
      {data.runProblem === undefined ? null : (
        <ErrorBox
          title={`Run ${data.runProblem.runId}`}
          message={data.runProblem.message}
        />
      )}
      {data.run === undefined ? null : <RunDetail run={data.run} />}
    </section>
  );
}

export function Measure(props: { readonly data: MeasureResponse }) {
  const { data } = props;
  if (data.scorers.length === 0 && data.runs.length === 0) {
    return (
      <>
        <Head />
        <EmptyState
          title="Nothing has been measured yet"
          text="A scorer judges a finished task against a rubric, and a benchmark suite compares configurations on the same tasks. Score a task or run a suite, and what they found appears here."
          commands={["ofs score <task>", "ofs bench <suite>"]}
        />
      </>
    );
  }
  return (
    <>
      <Head />
      <Scorers scorers={data.scorers} />
      <Benchmarks data={data} />
    </>
  );
}

/** The address of the answer: `/api/measure`, with the run the address asks for. */
function measurePath(route: Route): string {
  const asked = route.query.get("run") ?? "";
  return asked === ""
    ? "/api/measure"
    : `/api/measure?run=${encodeURIComponent(asked)}`;
}

/**
 * While another run loads, the last answer stays on screen, so the link just followed keeps the
 * focus and the list does not jump; the new answer replaces it when it comes.
 */
function useKeptWhileLoading(
  resource: Resource<MeasureResponse>,
): Resource<MeasureResponse> {
  const [last, setLast] = useState<MeasureResponse | null>(null);
  if (resource.kind === "ready" && resource.data !== last) {
    setLast(resource.data);
  }
  if (resource.kind === "loading" && last !== null) {
    return { kind: "ready", data: last };
  }
  return resource;
}

export function MeasureView(props: { readonly route: Route }) {
  const measure = useKeptWhileLoading(
    useResource(measurePath(props.route), measureSchema),
  );
  switch (measure.kind) {
    case "loading":
      return (
        <>
          <Head />
          <p className="text-muted">Loading the measurements…</p>
        </>
      );
    case "failed":
      return (
        <>
          <Head />
          <ErrorBox
            title="The measurements could not be loaded"
            message={measure.message}
          />
        </>
      );
    case "ready":
      return <Measure data={measure.data} />;
  }
}
