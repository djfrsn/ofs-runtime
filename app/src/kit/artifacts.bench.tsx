import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  ArtifactList,
  ArtifactShots,
  ArtifactsHead,
  ArtifactWay,
  ArtifactWays,
  DocumentEntry,
  LeftOutEntry,
  PullEntry,
  ShotEntry,
} from "./artifacts.tsx";
import { CommitMenu } from "./commit-menu.tsx";
import type { CheckLook, ShownPull } from "./pull-mark.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const check = (name: string, look: CheckLook) => ({
  id: name,
  name,
  look,
  word: look === "ok" ? "Passed" : "Running",
  time: "18s",
});

const PULL: ShownPull = {
  number: 132,
  state: "running",
  url: "https://github.com/example-org/storefront/pull/132",
  title: "Build the search index at night",
  checks: {
    list: [check("lint", "ok"), check("build", "ok"), check("test", "run")],
  },
};
const TASK = "/storefront/tasks/t-made01?view=documents&doc=";
const CHANGED = "/storefront/tasks/t-made01?view=";

const commits = (count: number) => (
  <CommitMenu count={count} open={false} onOpen={() => undefined} foot="" />
);

const WAYS = (
  <ArtifactWays>
    {commits(6)}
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
      <ArtifactList foot={WAYS}>
        <ArtifactsHead text="Pull request" count={1} />
        <PullEntry pull={PULL} note="read 5m ago" />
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
            {commits(2)}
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
    name: "the pages the runtime writes, and the pictures: one open, some switched off",
    draw: () => (
      <ArtifactList
        note="Not built yet: a picture by itself. The evidence sheet holds each one."
        foot={WAYS}
      >
        <ArtifactsHead text="Documents" count={3} />
        <DocumentEntry
          title="notes.md"
          text="Markdown · attached by sam at start"
          look="text"
          to={`${TASK}notes.md`}
        />
        <DocumentEntry
          title="Review"
          text="HTML · from review · approved, 2 notes"
          look="review"
          to={`${CHANGED}review`}
        />
        <DocumentEntry
          title="Evidence sheet"
          text="HTML · 4 proofs passed · 3 screenshots"
          look="sheet"
          open
          to={`${CHANGED}sheet`}
        />
        <ArtifactsHead text="Screenshots" count={5} />
        <ArtifactShots>
          <ShotEntry
            label="Phone"
            about="AC4/search-390x844.png, 390×844"
            open
            to={`${CHANGED}sheet`}
          />
          <ShotEntry
            label="Tablet"
            about="AC4/search-820x1180.png, 820×1180"
            to={`${CHANGED}sheet`}
          />
          <ShotEntry
            label="Desktop"
            about="AC4/search-1440x900.png, 1440×900"
            to={`${CHANGED}sheet`}
          />
          <ShotEntry label="Desktop" about="AC5/cart-1440x900.png, 1440×900" />
          <ShotEntry label={`${UNBROKEN}.png`} about={`AC5/${UNBROKEN}.png`} />
        </ArtifactShots>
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
        <PullEntry
          pull={{ ...PULL, number: 1_320_456, title: LONG }}
          note={LONG}
        />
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
