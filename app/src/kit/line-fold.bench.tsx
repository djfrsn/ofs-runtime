import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { FoldEnd, FoldFail, LineFold } from "./line-fold.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const LOOKS = ["card", "row", "line"] as const;

const each = (open: boolean) =>
  LOOKS.map((look) => (
    <LineFold
      key={look}
      look={look}
      title="Checks"
      open={open}
      says={
        <>
          <span>2 of 4</span>
          <FoldFail>1 blocker</FoldFail>
          <FoldEnd>read 4s ago</FoldEnd>
        </>
      }
    >
      What is in it, as {look}.
    </LineFold>
  ));

/** So many lines that it closes from its end too. */
const LINES = Array.from({ length: 24 }, (_, at) => `Line ${at + 1}`);

const LINE_FOLD_STATES: readonly BenchState[] = [
  { name: "Closed", draw: () => each(false) },
  { name: "Hover", force: "hover", draw: () => each(false) },
  { name: "Focus", force: "focus", draw: () => each(false) },
  { name: "Open", draw: () => each(true) },
  {
    name: "Open, and long",
    draw: () => (
      <LineFold look="card" title="Notes" open>
        <ul>
          {LINES.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </LineFold>
    ),
  },
  {
    name: "Not known yet",
    draw: () => (
      <LineFold look="line" title="Description" waits>
        {null}
      </LineFold>
    ),
  },
  {
    name: "Long text",
    draw: () =>
      [false, true].map((open) => (
        <LineFold
          key={String(open)}
          look="card"
          title={LONG}
          cut
          open={open}
          says={<code>{UNBROKEN}</code>}
        >
          {LONG}
        </LineFold>
      )),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "line-fold",
    title: "A list in one line",
    order: 402,
    states: LINE_FOLD_STATES,
  },
];
