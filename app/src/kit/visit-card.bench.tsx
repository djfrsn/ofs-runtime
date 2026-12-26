import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { RanOn } from "./agent-mark.tsx";
import { LineCounts } from "./commits.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import {
  AllowedLine,
  CardLink,
  CheckRun,
  CommitLine,
  DeniedCard,
  LoadedText,
  MiniFold,
  VisitCard,
  VisitFact,
  VisitFold,
  VisitMark,
  VisitNote,
  VisitWay,
} from "./visit-card.tsx";

/** A text that would be markup if it were drawn as that. */
const OUTPUT =
  "1 failing\n<script>window.reached = true</script>\n  at Notifications.test.tsx:41";

const checks = (surface: string, open: boolean) => (
  <VisitCard
    title={`Checks${open ? ", open" : ""}, on ${surface}`}
    says="1 of 2 passed"
  >
    <VisitFold
      title="npm test"
      mono
      lead={<VisitMark good says="Passed" />}
      beside="Passed on attempt 2 · 1m 25s"
      open={open}
    >
      <CheckRun
        label="attempt 1"
        passed={false}
        words="failed · exit 1"
        detail="41s"
      >
        <LoadedText
          label={`Output of attempt 1, on ${surface}`}
          text={OUTPUT}
        />
      </CheckRun>
      <CheckRun label="attempt 2" passed words="passed" detail="44s">
        <LoadedText
          label={`Output of attempt 2, on ${surface}`}
          text={undefined}
          note="Reading the output"
        />
      </CheckRun>
    </VisitFold>
    <VisitFold
      title="npm audit"
      mono
      lead={<VisitMark good={false} says="Failed" />}
      beside="Failed · 2s"
      fail
    >
      <VisitNote text="This output is not kept by this server." />
    </VisitFold>
  </VisitCard>
);

const last = (surface: string, open: boolean) => (
  <VisitCard label={`What the visit did${open ? ", open" : ""}, on ${surface}`}>
    <VisitFold
      title="Permissions"
      count={24}
      beside="1 denied"
      fail
      open={open}
    >
      <DeniedCard
        what="bash: npm install @example/push-notifications"
        command="npm install @example/push-notifications"
        at="09:49:30"
        note="Why it was denied is not kept."
      />
      <MiniFold title="23 allowed requests">
        <AllowedLine count="12×" what="read" />
        <AllowedLine what="bash: npm test" command="npm test" at="09:46:50" />
      </MiniFold>
      <CardLink text="Permission rules for this factory" to="#blueprint" />
    </VisitFold>
    <VisitFold
      title="Commits"
      count={1}
      beside={<LineCounts added={114} removed={4} />}
      open={open}
      close
    >
      <CommitLine
        commit="5d0b8f1"
        text="Settings: a toggle for push notifications"
        beside={<LineCounts added={114} removed={4} />}
      />
    </VisitFold>
  </VisitCard>
);

const STATES: readonly BenchState[] = [
  { name: "checks, closed", draw: (surface) => checks(surface, false) },
  { name: "checks, open", draw: (surface) => checks(surface, true) },
  { name: "rows, closed", draw: (surface) => last(surface, false) },
  { name: "rows, open", draw: (surface) => last(surface, true) },
  {
    name: "facts and a way",
    draw: (surface) => (
      <VisitCard label={`Facts, on ${surface}`}>
        <VisitFact label="Branch">
          <code>ofs/push-opt-in</code>
        </VisitFact>
        <VisitFact label="AC1" mark={<VisitMark good says="Met" />}>
          The toggle is off until a person turns it on.
        </VisitFact>
        <VisitWay icon="eye" to="#review" end="Approved">
          Reviewed at <code>review</code> by{" "}
          <RanOn adapter="codex" model="gpt-5.6-luna" />
        </VisitWay>
      </VisitCard>
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <VisitCard label={`Long, on ${surface}`}>
        <VisitFold title={UNBROKEN} mono count={123456} beside={LONG} open>
          <CheckRun
            label="attempt 12"
            passed={false}
            words={LONG}
            detail={UNBROKEN}
          />
          <DeniedCard what={UNBROKEN} at="09:49:30" note={LONG} />
          <CommitLine commit="5d0b8f1" text={UNBROKEN} beside={LONG} />
        </VisitFold>
        <VisitFact label={LONG}>{UNBROKEN}</VisitFact>
        <VisitWay icon="eye" to="#review" end="Changes requested">
          Reviewed at <code>{UNBROKEN}</code> by <code>{UNBROKEN}</code>
        </VisitWay>
      </VisitCard>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "visit-card", title: "VisitCard", states: STATES },
];
