import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { RequestLine } from "./request-line.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const closed = () => (
  <RequestLine label="Request" text={LONG}>
    {LONG}
  </RequestLine>
);

const STATES: readonly BenchState[] = [
  { name: "closed", draw: closed },
  { name: "closed, hover", force: "hover", draw: closed },
  { name: "closed, focus", force: "focus", draw: closed },
  { name: "closed, pressed", force: "pressed", draw: closed },
  {
    name: "long text",
    draw: () => (
      <RequestLine label="Request" text={UNBROKEN}>
        {UNBROKEN}
      </RequestLine>
    ),
  },
  {
    name: "open",
    // Its whole text is a named region, which a page has once.
    only: "window",
    draw: () => (
      <div className="bench-stage">
        <RequestLine
          label="Request from the automation"
          text={LONG}
          from={{ name: "nightly-issues", about: "issue 214" }}
          open
        >
          <p>{LONG}</p>
          <p>
            It names <code>src/search/night.ts</code>.
          </p>
        </RequestLine>
      </div>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "request-line", title: "RequestLine", states: STATES },
];
