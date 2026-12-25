import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { FileName, type FileWay } from "./file-name.tsx";
import { UNBROKEN } from "./samples.ts";

const FILE = "src/search/swap.ts:118";

const EDITOR: FileWay = {
  kind: "editor",
  address:
    "/api/task/t-made01/editor/open?file=src%2Fsearch%2Fswap.ts&line=118",
  onOpen: () => undefined,
};

const why = "The task's workspace was removed.";

const editor = () => <FileName text={FILE} way={EDITOR} />;

const STATES: readonly BenchState[] = [
  { name: "opens in the editor", draw: editor },
  { name: "opens in the editor, hover", force: "hover", draw: editor },
  { name: "opens in the editor, focus", force: "focus", draw: editor },
  { name: "opens in the editor, pressed", force: "pressed", draw: editor },
  {
    name: "on its forge",
    draw: () => (
      <FileName
        text={FILE}
        way={{
          kind: "none",
          why,
          forge: "https://github.com/example-org/storefront/pull/132/files",
        }}
      />
    ),
  },
  {
    name: "leads nowhere",
    draw: () => <FileName text={FILE} way={{ kind: "none", why }} />,
  },
  { name: "not known yet", draw: () => <FileName text={FILE} /> },
  {
    name: "long text",
    draw: () => (
      <FileName text={`src/${UNBROKEN}/${UNBROKEN}.ts`} way={EDITOR} />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "file-name", title: "File name", states: STATES },
];
