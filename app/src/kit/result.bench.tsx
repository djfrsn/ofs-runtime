/** What came back from a call of an agent, each kind in its own form. */
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import {
  ResultChange,
  ResultCode,
  ResultFound,
  ResultOutput,
} from "./result-lines.tsx";
import {
  ResultLabel,
  ResultNote,
  ResultPairs,
  ResultPicture,
  ResultTable,
  ResultText,
  ResultTodos,
} from "./result.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import picture from "./worker-icons/implementer.svg";

const SOURCE = [
  'import { flags } from "../flags";',
  "",
  "// Off until the person turns it on.",
  "export const shown = () => flags.pushOptIn;",
];

const said = (from: number, texts: readonly string[], wrong = false) =>
  texts.map((text, at) => ({ n: from + at, text, wrong }));

const many = (count: number, word: string) =>
  Array.from({ length: count }, (_, at) => `${word} ${at + 1}`);

const STATES: readonly BenchState[] = [
  {
    name: "a change",
    draw: () => (
      <ResultChange
        name="src/flags.ts"
        named
        hunks={[
          {
            header: "",
            id: "first",
            lines: [
              { kind: "same", before: 1, after: 1, text: "const flags = {" },
              { kind: "removed", before: 2, text: "  pushOptIn: true," },
              { kind: "added", after: 2, text: "  pushOptIn: false," },
              { kind: "same", before: 3, after: 3, text: "};" },
            ],
          },
        ]}
      />
    ),
  },
  {
    name: "a file",
    draw: () => (
      <ResultCode label="File" name="src/a.ts" start={11} lines={SOURCE} />
    ),
  },
  {
    name: "a long file",
    draw: () => (
      <ResultCode
        label="File"
        name="notes.txt"
        start={1}
        lines={many(400, "line")}
      />
    ),
  },
  {
    name: "a picture",
    draw: (surface) => (
      <>
        <ResultLabel text="Came back" />
        <ResultPicture src={picture} name={`the page, on ${surface}`} />
      </>
    ),
  },
  {
    name: "an output with an error",
    draw: () => (
      <ResultOutput
        label="Output"
        parts={[
          { shown: true, lines: said(1, many(3, "✓ part")) },
          { shown: false, lines: said(4, many(18, "✓ more")) },
          { shown: true, lines: said(22, ["FAIL src/a.test.ts"], true) },
          { shown: true, lines: said(23, ["", "Tests  1 failed (214)"]) },
        ]}
      />
    ),
  },
  {
    name: "matches",
    draw: () => (
      <ResultFound
        label="Matches"
        files={[
          {
            path: "src/flags.ts",
            hits: [{ id: 0, line: 2, text: "pushOptIn: false," }],
          },
          { path: "src/index.ts", hits: [] },
        ]}
        pieces={(text) => [
          { from: 0, text: text.slice(0, 9), hit: true },
          { from: 9, text: text.slice(9), hit: false },
        ]}
      />
    ),
  },
  {
    name: "records",
    draw: () => (
      <ResultTable
        label="Records"
        columns={["number", "title"]}
        rows={[
          ["132", "Settings: push opt-in"],
          ["129", LONG],
        ]}
      />
    ),
  },
  {
    name: "one record",
    draw: () => (
      <>
        <ResultLabel text="Came back" />
        <ResultPairs
          pairs={[
            { label: "state", value: "In progress" },
            { label: "path", value: UNBROKEN, mono: true },
          ]}
        />
      </>
    ),
  },
  {
    name: "a text",
    draw: () => (
      <ResultText label="Result" text={`<b>as it came</b>\n${LONG}`} />
    ),
  },
  {
    name: "a to-do list",
    draw: () => (
      <ResultTodos
        items={[
          { text: "Read the spec", stand: "done" },
          { text: "Add the toggle", stand: "now" },
          { text: "Test the choice", stand: "open" },
        ]}
      />
    ),
  },
  { name: "nothing to show", draw: () => <ResultNote text="Loading…" /> },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "result", title: "Result of a call", states: STATES },
];
