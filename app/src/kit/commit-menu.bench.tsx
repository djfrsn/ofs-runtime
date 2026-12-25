import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  CommitMenu,
  CommitRows,
  LocalCommit,
  PushedCommit,
} from "./commit-menu.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const nothing = () => undefined;
const FORGE = "https://github.com/example-org/storefront/commit/";

const closed = () => (
  <CommitMenu count={3} open={false} onOpen={nothing} foot="" />
);

const LOCAL = {
  id: "e81f3b6",
  whole: "e81f3b60c7d2a94518e6f7a0b3c2d1e4f5968778",
  title: "Keep the old index until the new one answers",
  facts: ["Implement", "6m ago"],
  made: "Implement, visit 2",
  files: "4 files",
  paths: ["src/search/night.ts", "src/search/index.ts"],
  more: 2,
};

const STATES: readonly BenchState[] = [
  { name: "closed", draw: closed },
  { name: "closed, hover", force: "hover", draw: closed },
  { name: "closed, focus", force: "focus", draw: closed },
  {
    name: "how many is not known yet",
    draw: () => <CommitMenu open={false} onOpen={nothing} foot="" />,
  },
  {
    name: "rows: a local one, its details, one of no known size, one pushed",
    draw: () => (
      <CommitRows>
        <LocalCommit {...LOCAL} lines={{ added: 61, removed: 9 }} />
        <LocalCommit {...LOCAL} lines={{ added: 61, removed: 9 }} open />
        <LocalCommit {...LOCAL} title="Commit without a title" open />
        <PushedCommit
          id="4a1c07b"
          title="Build the search index at night"
          facts={["Implement", "41m ago"]}
          url={`${FORGE}4a1c07b`}
        />
      </CommitRows>
    ),
  },
  {
    name: "long text",
    draw: () => (
      <CommitRows>
        <LocalCommit
          {...LOCAL}
          title={LONG}
          facts={[UNBROKEN]}
          made={UNBROKEN}
          files="104,566 files"
          lines={{ added: 104_566, removed: 98_211 }}
          open
        />
        <PushedCommit
          id="4a1c07b"
          title={UNBROKEN}
          facts={[LONG]}
          url={FORGE}
        />
      </CommitRows>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "commit-menu", title: "Commits", states: STATES },
];
