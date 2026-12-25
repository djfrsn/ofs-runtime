import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  ChangeCard,
  type FileKind,
  FileRow,
  LineCounts,
  type Lines,
  RestRow,
} from "./commits.tsx";
import { FileSaid } from "./file-change.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

/** A row that a page would open and close. */
const Row = (props: {
  readonly path: string;
  readonly kind?: FileKind;
  readonly lines?: Lines;
  readonly binary?: boolean;
  readonly under?: ReturnType<BenchState["draw"]>;
}) => {
  const { under, ...rest } = props;
  return (
    <FileRow {...rest} open={under !== undefined} onTurn={() => undefined}>
      {under}
    </FileRow>
  );
};

const files = () => (
  <ChangeCard
    open
    title="Files changed"
    note={
      <>
        7 files · <LineCounts added={142} removed={18} />
      </>
    }
    said={["As the pull request has them on its forge."]}
  >
    <Row
      path="src/search/index.ts"
      kind="changed"
      lines={{ added: 9, removed: 1 }}
    />
    <Row
      path="src/search/swap.ts"
      kind="added"
      lines={{ added: 133, removed: 0 }}
    />
    <Row
      path="src/search/old.ts"
      kind="removed"
      lines={{ added: 0, removed: 17 }}
      under={<FileSaid>File removed · 17 lines</FileSaid>}
    />
    <Row
      path="src/search/night.ts"
      kind="renamed"
      lines={{ added: 0, removed: 0 }}
    />
    <Row path="docs/search.png" kind="changed" binary />
    <RestRow text="and 2 more" />
  </ChangeCard>
);

const STATES: readonly BenchState[] = [
  {
    name: "files, closed",
    draw: () => (
      <ChangeCard title="Files changed" note="2 files">
        <Row path="src/search/index.ts" />
        <Row path="README.md" />
      </ChangeCard>
    ),
  },
  { name: "files, with their lines, one of them open", draw: files },
  { name: "files, hover", force: "hover", draw: files },
  { name: "files, focus", force: "focus", draw: files },
  {
    name: "files, without lines",
    draw: () => (
      <ChangeCard
        open
        title="Files changed"
        note="2+ files"
        said={["The lines of a file are counted when it is opened."]}
      >
        <Row path="src/search/index.ts" />
        <Row path="README.md" />
        <RestRow text="and more that the commits do not list" />
      </ChangeCard>
    ),
  },
  {
    name: "nothing in it",
    draw: () => (
      <ChangeCard title="Files changed" said={["No file was changed."]} />
    ),
  },
  {
    name: "long text",
    draw: () => (
      <ChangeCard open title={LONG} note={LONG} said={[LONG]}>
        <Row
          path={`src/${UNBROKEN}/${UNBROKEN}.ts`}
          kind="changed"
          lines={{ added: 104_566, removed: 98_211 }}
          under={<FileSaid>{LONG}</FileSaid>}
        />
        <RestRow text={LONG} />
      </ChangeCard>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "commits", title: "Changed files", order: 403, states: STATES },
];
