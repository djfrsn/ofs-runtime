import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  ChangeCard,
  CommitRow,
  FileRow,
  LineCounts,
  RestRow,
} from "./commits.tsx";
import { Link } from "./link.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const TASK = "/storefront/tasks/t-made01?stage=";
const FORGE = "https://github.com/example-org/storefront/commit/";

const made = (text: string, stage: number) => (
  <Link small text={text} to={{ kind: "inside", path: `${TASK}${stage}` }} />
);

const outside = (id: string) => (
  <Link
    small
    text="On the forge"
    to={{ kind: "outside", url: `${FORGE}${id}` }}
  />
);

const STATES: readonly BenchState[] = [
  {
    name: "files, closed",
    draw: () => (
      <ChangeCard
        title="Files changed"
        note={
          <>
            5 files · <LineCounts added={142} removed={18} />
          </>
        }
      >
        <FileRow path="src/search/index.ts" lines={{ added: 9, removed: 1 }} />
      </ChangeCard>
    ),
  },
  {
    name: "files, with their lines",
    draw: () => (
      <ChangeCard
        open
        title="Files changed"
        note={
          <>
            5 files · <LineCounts added={142} removed={18} />
          </>
        }
        said={["As the pull request has them on its forge."]}
      >
        <FileRow path="src/search/index.ts" lines={{ added: 9, removed: 1 }} />
        <FileRow path="src/search/swap.ts" lines={{ added: 58, removed: 0 }} />
        <FileRow
          path="test/search/swap.test.ts"
          lines={{ added: 40, removed: 0 }}
        />
        <RestRow text="and 2 more" />
      </ChangeCard>
    ),
  },
  {
    name: "files, without lines",
    draw: () => (
      <ChangeCard
        open
        title="Files changed"
        note="2+ files"
        said={["Not recorded: the lines of a change."]}
      >
        <FileRow path="src/search/index.ts" />
        <FileRow path="docs/search.md" />
        <RestRow text="and more that the commits do not list" />
      </ChangeCard>
    ),
  },
  {
    name: "commits, one of them open",
    draw: () => (
      <ChangeCard open title="Commits" note="3 commits">
        <CommitRow
          id="4a1c07b"
          made={made("implement", 1)}
          facts="3 files · 33m ago"
          outside={outside("4a1c07b")}
          paths={["src/search/index.ts", "src/search/swap.ts"]}
          more={1}
          open
        />
        <CommitRow
          id="7c2e9a1"
          made={made("implement · visit 2", 4)}
          facts="63 files · 12m ago"
          outside={outside("7c2e9a1")}
          paths={["docs/search.md"]}
          more={62}
        />
        <CommitRow id="9be27d1" facts="1 file" paths={["a.ts"]} more={0} />
      </ChangeCard>
    ),
  },
  {
    name: "nothing in it",
    draw: () => (
      <ChangeCard title="Commits" said={["This task has no commit."]} />
    ),
  },
  {
    name: "long text",
    draw: () => (
      <ChangeCard open title={LONG} note={LONG} said={[LONG]}>
        <FileRow
          path={`src/${UNBROKEN}/${UNBROKEN}.ts`}
          lines={{ added: 104_566, removed: 98_211 }}
        />
        <CommitRow
          id={UNBROKEN.slice(0, 7)}
          made={made(`${UNBROKEN} · visit 12`, 3)}
          facts={LONG}
          outside={outside(UNBROKEN)}
          paths={[`src/${UNBROKEN}/${UNBROKEN}.ts`]}
          more={104_566}
          open
        />
        <RestRow text={LONG} />
      </ChangeCard>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "commits", title: "Commits and files", order: 403, states: STATES },
];
