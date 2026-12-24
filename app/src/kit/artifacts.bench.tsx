import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  ArtifactList,
  ArtifactsHead,
  ArtifactWay,
  ArtifactWays,
  DocumentEntry,
  LeftOutEntry,
  PullEntry,
} from "./artifacts.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const URL = "https://github.com/example-org/storefront/pull/132";
const TASK = "/storefront/tasks/t-made01?view=documents&doc=";
const CHANGED = "/storefront/tasks/t-made01?view=";

const WAYS = (
  <ArtifactWays>
    <ArtifactWay text="Commits" count="6" to={`${CHANGED}commits`} />
    <ArtifactWay
      text="Files changed"
      count="5"
      lines={{ added: 142, removed: 18 }}
      to={`${CHANGED}files`}
    />
  </ArtifactWays>
);

const STATES: readonly BenchState[] = [
  {
    name: "a pull request and documents, one of them open",
    draw: () => (
      <ArtifactList note="Not built yet: the screenshots." foot={WAYS}>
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
    name: "the ways to what it changed, one of them open, one not counted",
    draw: () => (
      <ArtifactList
        foot={
          <ArtifactWays>
            <ArtifactWay text="Commits" count="2" to={`${CHANGED}commits`} />
            <ArtifactWay
              text="Files changed"
              count="5"
              lines={{ added: 142, removed: 18 }}
              open
              to={`${CHANGED}files`}
            />
            <ArtifactWay text="Files changed" to={`${CHANGED}files`} />
            <ArtifactWay
              text="Files changed"
              count="50+"
              to={`${CHANGED}files`}
            />
          </ArtifactWays>
        }
      />
    ),
  },
  {
    name: "nothing yet",
    draw: () => <ArtifactList note="Nothing yet." />,
  },
  {
    name: "long text",
    draw: () => (
      <ArtifactList
        note={LONG}
        foot={
          <ArtifactWays>
            <ArtifactWay
              text={LONG}
              count="1320456+"
              lines={{ added: 104_566, removed: 98_211 }}
              to={`${CHANGED}files`}
            />
          </ArtifactWays>
        }
      >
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
