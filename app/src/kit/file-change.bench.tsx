import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import type { ChangeHunk } from "./change.tsx";
import { LoadingWord } from "./data-state.tsx";
import { FileLines, FileSaid, type RestOfLines } from "./file-change.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const nothing = () => undefined;

const HUNK: ChangeHunk = {
  id: "first",
  header: "openIndex(name)",
  lines: [
    {
      kind: "same",
      before: 38,
      after: 38,
      text: "export function openIndex(name: string) {",
    },
    { kind: "removed", before: 39, text: "  const at = indexes.get(name);" },
    { kind: "added", after: 39, text: "  // The whole one is read." },
    {
      kind: "added",
      after: 40,
      text: "  const at = newest(indexes.get(name), 'whole');",
    },
    { kind: "same", before: 40, after: 41, text: "  return at;" },
  ],
};

const rest = (other: Partial<RestOfLines> = {}): RestOfLines => ({
  text: "Load 192 more",
  note: "6 more places",
  loading: false,
  onLoad: nothing,
  ...other,
});

const lines = (more?: RestOfLines, path = "src/search/index.ts") => (
  <FileLines path={path} hunks={[HUNK]} rest={more} onClose={nothing} />
);

const STATES: readonly BenchState[] = [
  { name: "a short change", draw: () => lines() },
  { name: "a part of a long change", draw: () => lines(rest()) },
  { name: "the rest, hover", force: "hover", draw: () => lines(rest()) },
  { name: "the rest, focus", force: "focus", draw: () => lines(rest()) },
  {
    name: "the rest is loading",
    draw: () => lines(rest({ loading: true })),
  },
  {
    name: "a language that is not known",
    draw: () => lines(undefined, "notes.unknown"),
  },
  {
    name: "a sentence, and what can be done",
    draw: () => (
      <FileSaid act={{ text: "Show them", onAct: nothing }}>
        File removed · 16 lines
      </FileSaid>
    ),
  },
  {
    name: "it is being read",
    draw: () => (
      <FileSaid>
        <LoadingWord label="Reading the change" />
      </FileSaid>
    ),
  },
  {
    name: "long text",
    draw: () => (
      <>
        <FileSaid act={{ text: LONG, onAct: nothing }}>{LONG}</FileSaid>
        <FileLines
          path={`${UNBROKEN}.ts`}
          hunks={[
            {
              header: LONG,
              lines: [
                { kind: "added", after: 104_566, text: LONG, more: 98_211 },
              ],
            },
          ]}
          rest={rest({ text: LONG, note: LONG })}
          onClose={nothing}
        />
      </>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "file-change", title: "The change of a file", states: STATES },
];
