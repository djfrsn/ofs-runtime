import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  ArtifactList,
  ArtifactsHead,
  DocumentEntry,
  LeftOutEntry,
  PullEntry,
} from "./artifacts.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const URL = "https://github.com/example-org/storefront/pull/132";
const TASK = "/storefront/tasks/t-made01?view=documents&doc=";

const STATES: readonly BenchState[] = [
  {
    name: "a pull request and documents, one of them open",
    draw: () => (
      <ArtifactList note="Not built yet: the changed files.">
        <ArtifactsHead text="Pull request" count={1} />
        <PullEntry
          number={132}
          title="Build the search index at night"
          text="Open · 2 of 3 checks passed, 1 running"
          url={URL}
        />
        <ArtifactsHead text="Documents" count={2} />
        <DocumentEntry
          title="Design: the nightly index"
          text="HTML · from plan · v2"
          look="page"
          open
          to={`${TASK}design.html`}
        />
        <DocumentEntry
          title="notes.md"
          text="Markdown · attached by sam at start"
          look="text"
          to={`${TASK}notes.md`}
        />
        <LeftOutEntry
          path="report.html"
          stage="measure"
          reason="no such file was there when the command ended"
        />
      </ArtifactList>
    ),
  },
  {
    name: "nothing yet",
    draw: () => <ArtifactList note="Nothing yet." />,
  },
  {
    name: "long text",
    draw: () => (
      <ArtifactList note={LONG}>
        <PullEntry number={1320456} title={LONG} text={LONG} url={URL} />
        <DocumentEntry
          title={`${UNBROKEN}.html`}
          text={LONG}
          look="page"
          to={`${TASK}a.html`}
        />
        <LeftOutEntry path={`${UNBROKEN}.md`} stage={UNBROKEN} reason={LONG} />
      </ArtifactList>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "artifacts", title: "Artifacts", order: 402, states: STATES },
];
