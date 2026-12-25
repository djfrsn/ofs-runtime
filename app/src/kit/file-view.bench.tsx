/** The files of a factory: the chips over them, the tree beside the text of one, what is found. */
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  CodeView,
  FileAction,
  FileBox,
  FileChecks,
  FileChip,
  FileFacts,
  FileFindings,
  FileFresh,
  FileHead,
  FileNote,
  FilePane,
  FileSaid,
  Files,
  FileTree,
} from "./file-view.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const NAMES = [
  "factory.yaml",
  "workers/implementer/worker.md",
  "workers/reviewer/worker.md",
  "prompts/implement.md",
  "prompts/review.md",
  "benchmarks/checkout/suite.yaml",
];

const YAML = `# A made-up factory
name: storefront
stages:
  implement:
    worker: implementer # who does it
    prompt: "prompts/implement.md"
    to:
      - to: review
`;

const MARKDOWN = `---
description: Makes the change
x-role: implementer
---

# Implementer

Run the tests. <script>alert("text, not markup")</script>
`;

const nothing = () => {};

/** `told` tells one drawing from another: what a landmark is named must be said once on a page. */
const tree = (
  told: string,
  current: string,
  closed: readonly string[] = [],
) => (
  <FileTree
    label={`Repository files, ${told}`}
    names={NAMES}
    current={current}
    onPick={nothing}
    closed={closed}
  />
);

const files = (
  told: string,
  current: string,
  text: string,
  closed?: readonly string[],
) => (
  <Files>
    {tree(told, current, closed)}
    <FilePane>
      <FileHead
        name={current}
        lines={text.trimEnd().split("\n").length}
        action={<FileAction text="Copy path" onClick={nothing} said="" />}
      />
      <CodeView
        label={`${current}, ${told}`}
        text={text}
        kind={current.endsWith(".md") ? "markdown" : "yaml"}
      />
    </FilePane>
  </Files>
);

const STATES: readonly BenchState[] = [
  {
    name: "Chips: where from, valid, when read",
    draw: () => (
      <FileFacts>
        <FileChip icon="folder" text="storefront" about="Factory" />
        <FileChip icon="branch" text="main" about="Branch" />
        <FileChip icon="check" tone="ok" text="Valid · ofs 0.0.0" />
        <FileChip icon="warning" tone="warn" text="1 warning" />
        <FileFresh off="Watching for changes" text="read 2m ago" />
      </FileFacts>
    ),
  },
  {
    name: "Chips: errors, long names",
    draw: () => (
      <FileFacts>
        <FileChip icon="folder" text={UNBROKEN} about="Factory" />
        <FileChip icon="warning" tone="fail" text="2 errors" />
        <FileFresh off="Watching for changes" text="read just now" />
      </FileFacts>
    ),
  },
  {
    name: "A YAML file open",
    draw: (surface) => files(`open, on the ${surface}`, "factory.yaml", YAML),
  },
  {
    name: "A Markdown file open, folders closed",
    draw: (surface) =>
      files(`on the ${surface}`, "workers/implementer/worker.md", MARKDOWN, [
        "prompts",
        "benchmarks",
      ]),
  },
  {
    name: "A file under the pointer",
    force: "hover",
    draw: (surface) =>
      files(`under the pointer, on the ${surface}`, "factory.yaml", YAML),
  },
  {
    name: "A long line and a marked line",
    draw: (surface) => (
      <FileBox>
        <FileHead name={`prompts/${UNBROKEN}.md`} lines={2} />
        <CodeView
          label={`A long file, on the ${surface}`}
          text={`key: "${LONG} ${LONG}"\nother: ${UNBROKEN}`}
          kind="yaml"
          marked={[2]}
        />
      </FileBox>
    ),
  },
  {
    name: "Long lines that wrap",
    draw: (surface) => (
      <FileBox>
        <CodeView
          label={`A file that wraps, on the ${surface}`}
          text={`a:\n  key: "${LONG} ${LONG}"\n  other: ${UNBROKEN}`}
          kind="yaml"
          wrap
        />
      </FileBox>
    ),
  },
  {
    name: "A file that is not shown",
    draw: (surface) => (
      <Files>
        {tree(`not shown, on the ${surface}`, "factory.yaml")}
        <FilePane>
          <FileHead name="factory.yaml" />
          <FileSaid>
            The server does not show this file: the file is not text.
          </FileSaid>
        </FilePane>
      </Files>
    ),
  },
  {
    name: "The note under the files",
    draw: () => <FileNote text="The repository is the source of truth." />,
  },
  {
    name: "Findings and what was found",
    draw: () => (
      <>
        <FileFindings
          findings={[
            {
              id: "1",
              grave: false,
              where: "workers/reviewer/worker.md /x-role",
              message: "the role reviewer is not mapped on this machine",
              code: "role-unmapped",
            },
            {
              id: "2",
              grave: true,
              where: `${UNBROKEN} /stages/review`,
              message: LONG,
              code: "stage-worker-unknown",
            },
          ]}
        />
        <FileChecks
          checks={["5 workers resolved", "3 stage prompts found", LONG]}
        />
      </>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "file-view", title: "Files and code", states: STATES },
];
